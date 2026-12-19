use crate::APP;
use log::{error, info, warn};
use tauri::utils::config::WindowConfig;
use tauri::{
    Emitter, Listener, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Window,
    WindowEvent,
};

// 窗口准备回调类型别名，用于简化复杂类型
pub type WindowReadyCallback = Box<dyn FnOnce(&WebviewWindow) + Send + 'static>;
use base64::{engine::general_purpose, Engine as _};
use image::GenericImageView;
use std::collections::HashMap;
use std::os::windows::process::CommandExt;
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::sync::LazyLock;
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};
use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;

mod screenshot_keyboard;
use screenshot_keyboard::ScreenshotKeyboard;

// 用于跟踪 config 窗口是否已添加关闭清理监听器
static CONFIG_CLEANUP_REGISTERED: LazyLock<Mutex<bool>> = LazyLock::new(|| Mutex::new(false));

#[derive(Default)]
struct WindowReadyState {
    ready: bool,
    reveal_requested: bool,
    callbacks: Vec<WindowReadyCallback>,
    listener_id: Option<u32>,
    reveal_position: Option<tauri::PhysicalPosition<i32>>,
    generation: u64,
}

impl WindowReadyState {
    fn defer_show(&mut self, callback: &mut Option<WindowReadyCallback>) -> Option<bool> {
        if self.ready {
            return None;
        }
        let needs_preload = !self.reveal_requested;
        self.reveal_requested = true;
        if let Some(callback) = callback.take() {
            self.callbacks.push(callback);
        }
        Some(needs_preload)
    }

    fn mark_ready(&mut self) -> (bool, Vec<WindowReadyCallback>) {
        self.ready = true;
        self.listener_id = None;
        (
            std::mem::take(&mut self.reveal_requested),
            std::mem::take(&mut self.callbacks),
        )
    }
}

static WINDOW_READY_STATES: LazyLock<Mutex<HashMap<String, WindowReadyState>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));
static WINDOW_READY_GENERATION: AtomicU64 = AtomicU64::new(0);

enum StartupTransition {
    Pending,
    Active(Instant),
    Finished,
}

impl StartupTransition {
    fn finish(&mut self) -> Option<Instant> {
        match std::mem::replace(self, Self::Finished) {
            Self::Active(started_at) => Some(started_at),
            Self::Pending | Self::Finished => None,
        }
    }
}

static STARTUP_TRANSITION: Mutex<StartupTransition> = Mutex::new(StartupTransition::Pending);
static CONFIG_STARTUP_FAILED: AtomicBool = AtomicBool::new(false);

fn take_timed_out_window(
    states: &mut HashMap<String, WindowReadyState>,
    label: &str,
    generation: u64,
) -> Option<WindowReadyState> {
    if states
        .get(label)
        .is_some_and(|state| state.generation == generation && !state.ready)
    {
        states.remove(label)
    } else {
        None
    }
}

fn report_config_startup_failure(app: &AppHandle) {
    let Some(loading) = app.get_webview_window("loading") else {
        return;
    };
    {
        let Ok(transition) = STARTUP_TRANSITION.lock() else {
            return;
        };
        if !matches!(*transition, StartupTransition::Active(_)) {
            return;
        }
        CONFIG_STARTUP_FAILED.store(true, Ordering::Release);
    }
    let _ = loading.emit("config-startup-failed", ());
}

#[tauri::command]
pub fn get_config_startup_failed() -> bool {
    CONFIG_STARTUP_FAILED.load(Ordering::Acquire)
}

#[tauri::command]
pub async fn retry_config_startup(window: WebviewWindow) -> Result<(), String> {
    if window.label() != "loading" {
        return Err("Startup recovery is only available in the loading window".into());
    }
    if !CONFIG_STARTUP_FAILED.swap(false, Ordering::AcqRel) {
        return Ok(());
    }
    open_config_with_loading_transition().await;
    Ok(())
}

// 快速搜索和配置页运行在不同 WebView 中。首次创建配置窗口时，导航事件
// 可能早于前端监听器注册，因此在进程内保留一份一次性提示词作为可靠兜底。
static PENDING_LOCAL_AI_PROMPT: LazyLock<Mutex<Option<String>>> =
    LazyLock::new(|| Mutex::new(None));
static PENDING_LOCAL_AI_NEW_CHAT: LazyLock<Mutex<bool>> = LazyLock::new(|| Mutex::new(false));

const SEARCH_WINDOW_IDLE_DESTROY_DELAY_SECS: u64 = 60;

// 搜索窗口隐藏后延迟销毁；每次重新显示都会递增 token，取消旧的销毁任务。
static SEARCH_WINDOW_DESTROY_TOKEN: LazyLock<Mutex<u64>> = LazyLock::new(|| Mutex::new(0));

#[derive(Default)]
struct SearchFocusRestoreState {
    active_token: Option<u64>,
    next_token: u64,
    from_hotkey: bool,
}

impl SearchFocusRestoreState {
    fn return_token(&self) -> Option<u64> {
        self.active_token.filter(|_| self.from_hotkey)
    }

    fn arm(&mut self, from_hotkey: bool) {
        self.next_token = self.next_token.saturating_add(1);
        self.active_token = Some(self.next_token);
        self.from_hotkey = from_hotkey;
    }
}

#[cfg(test)]
mod search_return_tests {
    use super::SearchFocusRestoreState;

    #[test]
    fn tab_only_returns_to_the_active_keyboard_session() {
        let mut state = SearchFocusRestoreState::default();
        state.arm(false);
        assert!(state.return_token().is_none());
        state.arm(true);
        let first = state.return_token().unwrap();
        state.arm(true);
        assert_ne!(state.return_token(), Some(first));
        state.active_token = None;
        assert!(state.return_token().is_none());
    }
}

static SEARCH_FOCUS_RESTORE_STATE: LazyLock<Mutex<SearchFocusRestoreState>> =
    LazyLock::new(|| Mutex::new(SearchFocusRestoreState::default()));

fn next_search_window_destroy_token() -> u64 {
    match SEARCH_WINDOW_DESTROY_TOKEN.lock() {
        Ok(mut token) => {
            *token = token.saturating_add(1);
            *token
        }
        Err(e) => {
            error!("next_search_window_destroy_token: 锁定失败: {}", e);
            0
        }
    }
}

fn cancel_search_window_destroy() {
    let _ = next_search_window_destroy_token();
}

fn arm_search_focus_restore(from_hotkey: bool) {
    match SEARCH_FOCUS_RESTORE_STATE.lock() {
        Ok(mut state) => state.arm(from_hotkey),
        Err(e) => error!("arm_search_focus_restore: 锁定失败: {}", e),
    }
}

fn search_return_token() -> Option<u64> {
    SEARCH_FOCUS_RESTORE_STATE
        .lock()
        .ok()
        .and_then(|state| state.return_token())
}

fn disarm_search_focus_restore() {
    crate::hotkey::request_search_return_tab(false);
    match SEARCH_FOCUS_RESTORE_STATE.lock() {
        Ok(mut state) => {
            state.active_token = None;
        }
        Err(e) => {
            error!("disarm_search_focus_restore: 锁定失败: {}", e);
        }
    }
}

fn current_search_focus_restore_token() -> Option<u64> {
    SEARCH_FOCUS_RESTORE_STATE
        .lock()
        .ok()
        .and_then(|state| state.active_token)
}

fn is_search_focus_restore_token_current(token: u64) -> bool {
    SEARCH_FOCUS_RESTORE_STATE
        .lock()
        .map(|state| state.active_token == Some(token))
        .unwrap_or(false)
}

fn is_cursor_over_window(window: &Window) -> bool {
    use windows::Win32::Foundation::POINT;
    use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;

    let mut point = POINT { x: 0, y: 0 };
    if unsafe { GetCursorPos(&mut point) }.is_err() {
        return false;
    }
    let Ok(position) = window.outer_position() else {
        return false;
    };
    let Ok(size) = window.outer_size() else {
        return false;
    };
    let left = position.x;
    let top = position.y;
    let right = left + size.width as i32;
    let bottom = top + size.height as i32;
    point.x >= left && point.x <= right && point.y >= top && point.y <= bottom
}

pub(crate) fn return_to_search() {
    let Some(app) = APP.get() else { return };
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    if search_return_token().is_none() || window.is_focused().unwrap_or(false) {
        return;
    }
    restore_search_window(&window);
}

fn restore_search_window(window: &WebviewWindow) {
    *LAST_FOCUS_LOST_TIME.lock().unwrap() = None;
    if let Err(error) = WindowManager::restore_and_focus(window) {
        warn!("恢复快速搜索失败: {error}");
        return;
    }
    cancel_search_window_destroy();
    arm_search_focus_restore(true);
    // Focusing the native top-level window alone can leave WebView2 without keyboard input.
    let _ = window.as_ref().set_focus();
    let _ = window.emit("windowFocused", ());
}

// Auto-hide still hides immediately. Keep the query for a short Tab return,
// then release the temporary shortcut and clear the hidden search as usual.
fn auto_hide_search(window: &Window) {
    let token = search_return_token();
    if window.hide().is_err() {
        return;
    }
    schedule_search_window_destroy();
    let Some(token) = token else {
        disarm_search_focus_restore();
        let _ = window.emit("reset-search-state", ());
        return;
    };
    let window = window.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(5)).await;
        if is_search_focus_restore_token_current(token) && !window.is_visible().unwrap_or(true) {
            disarm_search_focus_restore();
            let _ = window.emit("reset-search-state", ());
        }
    });
}

fn schedule_search_focus_restore(window: Window) {
    let Some(token) = current_search_focus_restore_token() else {
        return;
    };

    if search_return_token() == Some(token) {
        crate::hotkey::request_search_return_tab(true);
    }
    tauri::async_runtime::spawn(async move {
        for attempt in 0..6 {
            let delay_ms = match attempt {
                0 => 40,
                1 => 80,
                2 => 120,
                _ => 180,
            };
            tokio::time::sleep(tokio::time::Duration::from_millis(delay_ms)).await;

            if !is_search_focus_restore_token_current(token) {
                return;
            }

            if !window.is_visible().unwrap_or(false) {
                return;
            }

            if window.is_focused().unwrap_or(false) {
                let _ = window.emit("windowFocused", ());
                return;
            }

            if !is_cursor_over_window(&window) {
                return;
            }

            let _ = window.unminimize();
            let _ = window.show();
            let _ = window.set_always_on_top(true);
            let _ = window.set_focus();
            let _ = window.emit("windowFocused", ());
        }
    });
}

fn schedule_search_window_destroy() {
    let token = next_search_window_destroy_token();
    if token == 0 {
        return;
    }

    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(tokio::time::Duration::from_secs(
            SEARCH_WINDOW_IDLE_DESTROY_DELAY_SECS,
        ))
        .await;

        let is_current = match SEARCH_WINDOW_DESTROY_TOKEN.lock() {
            Ok(current) => *current == token,
            Err(e) => {
                error!("schedule_search_window_destroy: 锁定失败: {}", e);
                false
            }
        };
        if !is_current {
            return;
        }

        let Some(app) = APP.get() else {
            return;
        };
        let Some(window) = app.get_webview_window("main") else {
            return;
        };

        let is_visible = window.is_visible().unwrap_or(false);
        let is_focused = window.is_focused().unwrap_or(false);
        if is_visible || is_focused {
            return;
        }

        if let Some(preview_window) = app.get_webview_window("preview") {
            let _ = preview_window.close();
        }

        match window.destroy() {
            Ok(_) => info!(
                "[SearchWindow] destroyed after {}s idle",
                SEARCH_WINDOW_IDLE_DESTROY_DELAY_SECS
            ),
            Err(e) => warn!("[SearchWindow] idle destroy failed: {}", e),
        }
    });
}

fn hide_search_window_after_ipc_response(window: WebviewWindow) {
    disarm_search_focus_restore();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(tokio::time::Duration::from_millis(50)).await;
        let _ = window.hide();
        schedule_search_window_destroy();
    });
}

fn get_app_handle_or_log(context: &str) -> Option<&'static AppHandle> {
    match APP.get() {
        Some(app) => Some(app),
        None => {
            error!("{}: 无法获取应用句柄", context);
            None
        }
    }
}

fn position_search_window_near_top(window: &WebviewWindow) {
    let monitor = window.current_monitor().ok().flatten().or_else(|| {
        APP.get()
            .and_then(|app| app.primary_monitor().ok().flatten())
    });

    let Some(monitor) = monitor else {
        warn!("position_search_window_near_top: 无法获取显示器信息");
        return;
    };

    let scale_factor = monitor.scale_factor();
    let monitor_size = monitor.size();
    let monitor_position = monitor.position();
    let logical_monitor_width = monitor_size.width as f64 / scale_factor;
    let logical_monitor_height = monitor_size.height as f64 / scale_factor;
    let logical_monitor_x = monitor_position.x as f64 / scale_factor;
    let logical_monitor_y = monitor_position.y as f64 / scale_factor;

    let (window_width, window_height) = window
        .outer_size()
        .map(|size| {
            (
                size.width as f64 / scale_factor,
                size.height as f64 / scale_factor,
            )
        })
        .unwrap_or((700.0, 58.0));

    let margin = 16.0;
    let max_x = (logical_monitor_width - window_width - margin).max(margin);
    let target_x = ((logical_monitor_width - window_width) / 2.0).clamp(margin, max_x);

    let preferred_y = (logical_monitor_height * 0.18).clamp(96.0, 220.0);
    let max_y = (logical_monitor_height - window_height - margin).max(margin);
    let target_y = preferred_y.clamp(margin, max_y);

    if let Err(e) = window.set_position(tauri::Position::Logical(tauri::LogicalPosition {
        x: logical_monitor_x + target_x,
        y: logical_monitor_y + target_y,
    })) {
        warn!(
            "position_search_window_near_top: 设置搜索窗口位置失败: {}",
            e
        );
    }
}

use tauri::image::Image;
use tauri_plugin_clipboard_manager::ClipboardExt;
use windows::core::BOOL;
use windows::Win32::Foundation::{HWND, LPARAM, RECT};
use windows::Win32::System::Threading::{AttachThreadInput, GetCurrentThreadId};
use windows::Win32::UI::WindowsAndMessaging::{
    BringWindowToTop, EnumWindows, GetClassNameW, GetForegroundWindow, GetParent, GetTopWindow,
    GetWindow, GetWindowLongW, GetWindowRect, GetWindowTextW, GetWindowThreadProcessId, IsIconic,
    IsWindow, IsWindowVisible, SetForegroundWindow, ShowWindow, SwitchToThisWindow, GWL_EXSTYLE,
    GW_HWNDNEXT, GW_OWNER, SW_RESTORE, WS_EX_APPWINDOW, WS_EX_TOOLWINDOW,
};

// 定义窗口信息结构体
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct WindowInfo {
    x: i32,
    y: i32,
    width: i32,
    height: i32,
    title: String,
    #[serde(default)]
    handle: isize,
    z_order: i32,        // 原始窗口层级
    is_fullscreen: bool, // 是否为全屏窗口
    display_order: i32,  // 实际显示层级（考虑全屏优先后），值越小层级越高
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct UiElementInfo {
    x: i32,
    y: i32,
    width: i32,
    height: i32,
    name: String,
    control_type: i32,
    #[serde(default)]
    ancestors: Vec<UiElementInfo>,
}

// 窗口拖拽状态跟踪
static WINDOW_DRAGGING: Mutex<bool> = Mutex::new(false);
// 最后一次移动时间
static LAST_MOVE_TIME: LazyLock<Mutex<std::time::Instant>> =
    LazyLock::new(|| Mutex::new(std::time::Instant::now()));
// 跟踪失焦时间
static LAST_FOCUS_LOST_TIME: LazyLock<Mutex<Option<std::time::Instant>>> =
    LazyLock::new(|| Mutex::new(None));
// 存储上次活动窗口句柄。HWND 内部是裸指针，静态 Mutex 中保存整数值更稳妥。
static LAST_ACTIVE_WINDOW_HWND: Mutex<Option<isize>> = Mutex::new(None);

// 存储贴图窗口的图片数据 (窗口标签 -> 图片数据)
#[derive(Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PinWindowData {
    mode: String,
    image_data: String,
}

static PIN_IMAGE_DATA: LazyLock<Mutex<HashMap<String, PinWindowData>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

// One frozen frame per capture. The binary form starts with width/height (u32 LE)
// followed by tightly packed, top-down RGBA pixels.
static SCREENSHOT_FRAME: LazyLock<Mutex<Option<Arc<Vec<u8>>>>> = LazyLock::new(|| Mutex::new(None));

// 缓存窗口列表（用于快速截图初始化）
static CACHED_WINDOW_LIST: LazyLock<Mutex<Option<Vec<WindowInfo>>>> =
    LazyLock::new(|| Mutex::new(None));

// 缓存本次捕获的显示器信息
static CACHED_MONITOR_INFO: LazyLock<Mutex<Option<MonitorInfo>>> =
    LazyLock::new(|| Mutex::new(None));

// 显示器物理坐标和缩放
#[derive(Clone, serde::Serialize, serde::Deserialize)]
pub struct MonitorInfo {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub scale: f64,
}

// 截图窗口的创建必须串行化；generation 用于让旧捕获、旧 ready 和旧超时任务自动失效。
static SCREENSHOT_OPEN_LOCK: LazyLock<tokio::sync::Mutex<()>> =
    LazyLock::new(|| tokio::sync::Mutex::new(()));
static SCREENSHOT_GENERATION: AtomicU64 = AtomicU64::new(0);

struct ScreenshotSession {
    _open_guard: tokio::sync::MutexGuard<'static, ()>,
}

impl Drop for ScreenshotSession {
    fn drop(&mut self) {
        SCREENSHOT_GENERATION.fetch_add(1, Ordering::AcqRel);
        clear_screenshot_resource_caches();
    }
}

// A cold production WebView still needs to initialize the plugin store and
// parse the screenshot runtime. Keep the timeout bounded, but do not destroy
// a healthy window during startup or immediately after an application update.
const SCREENSHOT_READY_TIMEOUT_SECS: u64 = 12;

// ==================== 窗口管理器框架 ====================

// 窗口规格配置
#[derive(Debug, Clone)]
pub struct WindowSpec {
    // 窗口标签（唯一标识）
    pub label: &'static str,
    // URL路径
    pub url: &'static str,
    // 窗口标题
    pub title: &'static str,
    // 窗口宽度
    pub width: f64,
    // 窗口高度
    pub height: f64,
    // 是否可调整大小
    pub resizable: bool,
    // 是否透明
    pub transparent: bool,
    // 是否显示阴影
    pub shadow: bool,
    // 是否总是在顶层
    pub always_on_top: bool,
    // 前端准备完成的事件名称
    pub ready_event: Option<&'static str>,
}

impl WindowSpec {
    // 转换为 WindowConfig
    pub(crate) fn to_window_config(&self) -> WindowConfig {
        WindowConfig {
            title: self.title.to_string(),
            width: self.width,
            height: self.height,
            resizable: self.resizable,
            transparent: self.transparent,
            shadow: self.shadow,
            always_on_top: self.always_on_top,
            ..Default::default()
        }
    }
}

// 窗口显示行为
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum WindowShowBehavior {
    // 简单切换：可见则隐藏，不可见则显示
    SimpleToggle,
    // 智能切换：可见且有焦点则隐藏，可见无焦点则聚焦，不可见则显示
    SmartToggle,
    // 总是显示并聚焦
    AlwaysShow,
}

// 窗口管理器 - 提供统一的窗口创建和管理功能
pub struct WindowManager;

impl WindowManager {
    pub fn is_ready(window: &WebviewWindow) -> bool {
        window_is_ready(window.label())
    }
    /// 恢复一个可能被隐藏或最小化的可复用窗口，并将其置于前台。
    ///
    /// Windows 上仅调用 `show` 不会解除最小化。所有复用窗口统一走这里，
    /// 避免托盘、快捷键和页面跳转入口各自遗漏恢复步骤。
    pub fn restore_and_focus(window: &WebviewWindow) -> Result<(), String> {
        if defer_window_show(window, &mut None)? {
            return Ok(());
        }
        if window.is_minimized().unwrap_or(false) {
            window.unminimize().map_err(|e| e.to_string())?;
        }
        window.show().map_err(|e| e.to_string())?;
        window.set_focus().map_err(|e| e.to_string())?;
        Ok(())
    }

    fn raise_temporarily(window: &WebviewWindow) -> Result<(), String> {
        window.set_always_on_top(true).map_err(|e| e.to_string())?;
        let window_clone = window.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(tokio::time::Duration::from_millis(500)).await;
            let _ = window_clone.set_always_on_top(false);
        });
        Ok(())
    }

    // 获取或创建窗口，并根据显示行为处理窗口状态
    pub fn get_or_create_with_behavior(
        spec: &WindowSpec,
        behavior: WindowShowBehavior,
        mut on_ready: Option<WindowReadyCallback>,
    ) -> Result<WebviewWindow, String> {
        let _app = APP.get().ok_or("无法获取应用句柄")?;

        // 获取或创建窗口
        let window = build_window(spec.label, spec.url, spec.to_window_config())?;

        // 首次绘制前，屏幕外可见只用于解除 WebView2 的后台节流。
        // 重复打开请求也必须等待，不能把预加载窗口当作已就绪窗口切换。
        if defer_window_show(&window, &mut on_ready)? {
            return Ok(window);
        }

        // 根据行为处理窗口显示逻辑
        match behavior {
            WindowShowBehavior::SimpleToggle => {
                Self::handle_simple_toggle(&window)?;
            }
            WindowShowBehavior::SmartToggle => {
                Self::handle_smart_toggle(&window, spec.ready_event, on_ready)?;
            }
            WindowShowBehavior::AlwaysShow => {
                Self::handle_always_show(&window, spec.ready_event, on_ready)?;
            }
        }

        Ok(window)
    }

    // 简单切换：可见则隐藏，不可见则显示
    fn handle_simple_toggle(window: &WebviewWindow) -> Result<(), String> {
        if window.is_minimized().unwrap_or(false) {
            Self::restore_and_focus(window)?;
        } else if window.is_visible().unwrap_or(false) {
            window.hide().map_err(|e| e.to_string())?;
        } else {
            Self::restore_and_focus(window)?;
        }
        Ok(())
    }

    // 智能切换：可见且有焦点则隐藏，可见无焦点则聚焦，不可见则显示
    fn handle_smart_toggle(
        window: &WebviewWindow,
        ready_event: Option<&'static str>,
        on_ready: Option<WindowReadyCallback>,
    ) -> Result<(), String> {
        if window.is_minimized().unwrap_or(false) {
            Self::restore_and_focus(window)?;
            Self::raise_temporarily(window)?;
        } else if window.is_visible().unwrap_or(false) {
            if window.is_focused().unwrap_or(false) {
                // 有焦点则隐藏
                window.hide().map_err(|e| e.to_string())?;
            } else {
                // 没有焦点则重新聚焦并临时置顶
                Self::restore_and_focus(window)?;
                Self::raise_temporarily(window)?;
            }
        } else {
            // 窗口不可见，需要显示
            Self::handle_always_show(window, ready_event, on_ready)?;
        }
        Ok(())
    }

    // 总是显示并聚焦
    fn handle_always_show(
        window: &WebviewWindow,
        ready_event: Option<&'static str>,
        on_ready: Option<WindowReadyCallback>,
    ) -> Result<(), String> {
        match Self::restore_and_focus(window) {
            Ok(_) => {
                if let Some(callback) = on_ready {
                    callback(window);
                }
            }
            Err(_) => {
                // 显示失败，可能是新窗口尚未 ready
                if let Some(event) = ready_event {
                    // 有 ready 事件：按事件重试
                    let window_clone = window.clone();
                    window.once(event, move |_| {
                        let _ = Self::restore_and_focus(&window_clone);
                    });
                }

                // 无论是否有 ready 事件，都做多次短重试，避免首次 show 丢失
                let window_clone = window.clone();
                tauri::async_runtime::spawn(async move {
                    for _ in 0..8 {
                        tokio::time::sleep(tokio::time::Duration::from_millis(120)).await;
                        if Self::restore_and_focus(&window_clone).is_ok() {
                            break;
                        }
                    }
                });

                if let Some(callback) = on_ready {
                    let window_clone = window.clone();
                    tauri::async_runtime::spawn(async move {
                        for _ in 0..8 {
                            tokio::time::sleep(tokio::time::Duration::from_millis(120)).await;
                            if window_clone.is_visible().unwrap_or(false) {
                                callback(&window_clone);
                                break;
                            }
                        }
                    });
                }
            }
        }
        Ok(())
    }

    // 关闭搜索窗口的辅助方法（很多窗口打开时需要关闭搜索窗口）
    pub fn close_search_window_if_visible() {
        if let Some(app) = APP.get() {
            if let Some(search_window) = app.get_webview_window("main") {
                if search_window.is_visible().unwrap_or(false) {
                    // 发送事件到前端，让前端清除搜索状态
                    let _ = search_window.emit("reset-search-state", ());

                    // 隐藏搜索窗口
                    hide_search_window_after_ipc_response(search_window);
                }
            }
        }
    }

    // 截图可以把搜索窗口一并捕获，但必须先关闭搜索窗口的失焦恢复逻辑。
    // 否则截图窗口获得焦点后，搜索窗口可能再次抢回焦点，触发截图窗口的 blur 自动关闭。
    pub fn prepare_search_window_for_capture() {
        disarm_search_focus_restore();
    }
}

pub fn build_window(label: &str, url: &str, option: WindowConfig) -> Result<WebviewWindow, String> {
    let Some(app_handle) = get_app_handle_or_log("build_window") else {
        return Err("无法获取应用句柄".to_string());
    };
    match app_handle.get_webview_window(label) {
        Some(window) => {
            info!("Window exists: {}", label);
            Ok(window)
        }
        None => {
            // info!("Create new window: {}", label);

            register_window_ready_listener(app_handle, label)?;

            // 允许进入 Windows 贴靠布局的窄分屏区域，前端会自动折叠侧边栏。
            let (min_w, min_h) = if label == "config" {
                (480.0, 360.0)
            } else {
                (option.width, option.height)
            };

            let mut builder =
                WebviewWindowBuilder::new(app_handle, label, WebviewUrl::App(url.into()))
                    .title(option.title)
                    .inner_size(option.width, option.height)
                    .min_inner_size(min_w, min_h)
                    .resizable(option.resizable)
                    .shadow(option.shadow)
                    .transparent(option.transparent)
                    .always_on_top(option.always_on_top)
                    .focused(false)
                    .center()
                    .visible(false);

            // Windows WebView2 的原生文件拖放处理器会拦截前端 HTML5 drag/drop。
            // config 页需要让 ContentItem 可拖到 CategoryItem，因此关闭该原生处理器。
            // 项目中的编辑器图片拖入仍由前端 drop 事件处理。
            if label == "config" {
                builder = builder.disable_drag_drop_handler();
            }

            builder = builder.decorations(false);

            if label == "main" {
                builder = builder.skip_taskbar(true);
            }

            builder.build().map_err(|e| {
                reset_window_ready_state(app_handle, label);
                let msg = format!("build_window: 创建窗口失败 label={}, err={}", label, e);
                error!("{}", msg);
                msg
            })
        }
    }
}

fn hwnd_from_value(value: isize) -> HWND {
    HWND(value as *mut std::ffi::c_void)
}

fn hwnd_value(hwnd: HWND) -> isize {
    hwnd.0 as isize
}

fn null_hwnd() -> HWND {
    HWND(std::ptr::null_mut())
}

fn stored_last_active_hwnd() -> Option<HWND> {
    let value = match LAST_ACTIVE_WINDOW_HWND.lock() {
        Ok(hwnd) => *hwnd,
        Err(e) => {
            error!("stored_last_active_hwnd: 锁定失败: {}", e);
            None
        }
    }?;

    let hwnd = hwnd_from_value(value);
    if hwnd == null_hwnd() || !unsafe { IsWindow(Some(hwnd)).as_bool() } {
        return None;
    }

    Some(hwnd)
}

fn search_window_hwnd(app_handle: &AppHandle) -> Option<HWND> {
    app_handle
        .get_webview_window("main")
        .and_then(|window| window.hwnd().ok().map(|hwnd| HWND(hwnd.0 as _)))
}

fn is_search_window_hwnd(hwnd: HWND) -> bool {
    APP.get()
        .and_then(search_window_hwnd)
        .map(|search_hwnd| search_hwnd == hwnd)
        .unwrap_or(false)
}

fn record_last_active_hwnd(excluded_hwnd: Option<HWND>) {
    let foreground_window = unsafe { GetForegroundWindow() };
    if foreground_window == null_hwnd() {
        warn!("record_last_active_hwnd: 无法获取当前前台窗口");
        return;
    }

    if excluded_hwnd == Some(foreground_window) || is_search_window_hwnd(foreground_window) {
        warn!("record_last_active_hwnd: 当前前台窗口是快速搜索窗口，跳过记录");
        return;
    }

    match LAST_ACTIVE_WINDOW_HWND.lock() {
        Ok(mut hwnd) => {
            *hwnd = Some(hwnd_value(foreground_window));
        }
        Err(e) => error!("record_last_active_hwnd: 锁定失败: {}", e),
    }
}

fn clear_last_active_hwnd() {
    match LAST_ACTIVE_WINDOW_HWND.lock() {
        Ok(mut hwnd) => {
            *hwnd = None;
        }
        Err(e) => error!("clear_last_active_hwnd: 锁定失败: {}", e),
    }
}

fn hide_search_window_for_paste(app_handle: &AppHandle, source_window: &Window) {
    disarm_search_focus_restore();
    let _ = source_window.emit("reset-search-state", ());
    let _ = source_window.hide();

    if let Some(search_window) = app_handle.get_webview_window("main") {
        let _ = search_window.hide();
        schedule_search_window_destroy();
    }
}

fn wait_until_search_window_not_foreground(search_hwnd: Option<HWND>) {
    let Some(search_hwnd) = search_hwnd else {
        return;
    };

    for _ in 0..10 {
        if unsafe { GetForegroundWindow() } != search_hwnd {
            return;
        }
        thread::sleep(Duration::from_millis(30));
    }
}

fn focus_window_for_paste(hwnd: HWND) -> bool {
    if hwnd == null_hwnd() || !unsafe { IsWindow(Some(hwnd)).as_bool() } {
        return false;
    }

    unsafe {
        if IsIconic(hwnd).as_bool() {
            let _ = ShowWindow(hwnd, SW_RESTORE);
        }

        let current_thread = GetCurrentThreadId();
        let target_thread = GetWindowThreadProcessId(hwnd, None);
        let foreground_thread = GetWindowThreadProcessId(GetForegroundWindow(), None);

        if target_thread != 0 && current_thread != target_thread {
            let _ = AttachThreadInput(current_thread, target_thread, true);
        }
        if foreground_thread != 0
            && foreground_thread != current_thread
            && foreground_thread != target_thread
        {
            let _ = AttachThreadInput(current_thread, foreground_thread, true);
        }

        let _ = BringWindowToTop(hwnd);
        let _ = SetForegroundWindow(hwnd);
        SwitchToThisWindow(hwnd, true);

        if foreground_thread != 0
            && foreground_thread != current_thread
            && foreground_thread != target_thread
        {
            let _ = AttachThreadInput(current_thread, foreground_thread, false);
        }
        if target_thread != 0 && current_thread != target_thread {
            let _ = AttachThreadInput(current_thread, target_thread, false);
        }
    }

    for _ in 0..12 {
        if unsafe { GetForegroundWindow() } == hwnd {
            return true;
        }
        thread::sleep(Duration::from_millis(35));
    }

    false
}

pub(crate) fn send_ctrl_v() -> bool {
    send_ctrl_key(windows::Win32::UI::Input::KeyboardAndMouse::VK_V)
}

pub(crate) fn send_ctrl_key(key: windows::Win32::UI::Input::KeyboardAndMouse::VIRTUAL_KEY) -> bool {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_KEYBOARD, KEYEVENTF_KEYUP, VK_CONTROL,
    };

    let mut inputs: [INPUT; 4] = unsafe { std::mem::zeroed() };

    inputs[0].r#type = INPUT_KEYBOARD;
    inputs[0].Anonymous.ki.wVk = VK_CONTROL;

    inputs[1].r#type = INPUT_KEYBOARD;
    inputs[1].Anonymous.ki.wVk = key;

    inputs[2].r#type = INPUT_KEYBOARD;
    inputs[2].Anonymous.ki.wVk = key;
    inputs[2].Anonymous.ki.dwFlags = KEYEVENTF_KEYUP;

    inputs[3].r#type = INPUT_KEYBOARD;
    inputs[3].Anonymous.ki.wVk = VK_CONTROL;
    inputs[3].Anonymous.ki.dwFlags = KEYEVENTF_KEYUP;

    let result = unsafe { SendInput(&inputs, std::mem::size_of::<INPUT>() as i32) };
    result == inputs.len() as u32
}

// 将文本插入到上次活动窗口
#[tauri::command]
pub fn insert_text_to_last_window(window: Window, text: String) -> Result<(), String> {
    let app_handle = APP.get().ok_or_else(|| {
        let msg = "insert_text_to_last_window: 无法获取应用句柄".to_string();
        error!("{}", msg);
        msg
    })?;

    app_handle.clipboard().write_text(text).map_err(|e| {
        let msg = format!("复制文本到剪贴板失败: {}", e);
        error!("insert_text_to_last_window: {}", msg);
        msg
    })?;
    info!("成功使用插件复制文本到剪贴板");

    let Some(target_hwnd) = stored_last_active_hwnd() else {
        hide_search_window_for_paste(app_handle, &window);
        info!("未检测到有效的上次活动窗口，已复制到剪贴板，请手动按Ctrl+V粘贴");
        return Ok(());
    };

    info!("检测到上次活动窗口，准备隐藏搜索窗口并恢复焦点后粘贴");
    let search_hwnd = search_window_hwnd(app_handle);
    hide_search_window_for_paste(app_handle, &window);
    wait_until_search_window_not_foreground(search_hwnd);
    thread::sleep(Duration::from_millis(80));

    if !focus_window_for_paste(target_hwnd) {
        warn!("恢复上次活动窗口焦点失败，已复制到剪贴板，请手动粘贴");
        return Ok(());
    }

    thread::sleep(Duration::from_millis(60));
    if send_ctrl_v() {
        info!("成功恢复上次活动窗口焦点并模拟Ctrl+V粘贴操作");
    } else {
        warn!("模拟Ctrl+V键盘输入失败，已复制到剪贴板，请手动粘贴");
    }

    Ok(())
}

fn search_window_spec() -> WindowSpec {
    WindowSpec {
        label: "main",
        url: "/",
        title: "搜索",
        width: 700.0,
        height: 58.0,
        resizable: false,
        transparent: true,
        shadow: false,
        always_on_top: true,
        ready_event: None,
    }
}

pub fn hotkey_search(context: Option<String>) {
    // 显示隐藏搜索窗口
    let Some(app_handle) = get_app_handle_or_log("hotkey_search") else {
        return;
    };

    let existing_window = app_handle.get_webview_window("main");
    let existing_search_hwnd = existing_window
        .as_ref()
        .and_then(|window| window.hwnd().ok());
    let existing_search_hwnd = existing_search_hwnd.map(|hwnd| HWND(hwnd.0 as _));
    let was_visible = existing_window
        .as_ref()
        .and_then(|window| window.is_visible().ok())
        .unwrap_or(false);

    if !was_visible {
        // Check cheap source fingerprints in the background. Search can render
        // the existing index immediately; an actual change emits
        // `local-launcher-index-updated` and the frontend reruns the query.
        crate::icon::refresh_app_and_bookmark_index_if_changed(app_handle.clone());

        // 必须在创建/显示快速搜索窗口之前记录，否则生产包里窗口构建可能先抢走焦点。
        record_last_active_hwnd(existing_search_hwnd);
    }

    let window = match existing_window {
        Some(window) => window,
        None => {
            let spec = search_window_spec();
            match build_window(spec.label, spec.url, spec.to_window_config()) {
                Ok(window) => window,
                Err(e) => {
                    error!("hotkey_search: 创建 main 窗口失败: {}", e);
                    return;
                }
            }
        }
    };
    cancel_search_window_destroy();
    if !window_is_ready("main")
        && WINDOW_READY_STATES.lock().ok().is_some_and(|states| {
            states
                .get("main")
                .is_some_and(|state| state.reveal_requested)
        })
    {
        return;
    }
    let is_visible = match window.is_visible() {
        Ok(v) => v,
        Err(e) => {
            error!("hotkey_search: 获取窗口可见状态失败: {}", e);
            return;
        }
    };
    if is_visible && context.as_deref() == Some("hotkey") && !window.is_focused().unwrap_or(false) {
        restore_search_window(&window);
        return;
    }
    if is_visible {
        let _ = window.emit("reset-search-state", ());

        // 只有当不是从 selectItem 上下文调用，或者 context 为 None 时才清除
        let should_clear_last_active_id = match context.as_deref() {
            Some("selectItem") => false, // 如果是 selectItem，则不清除
            _ => true,                   // 其他情况（包括 None 或其他字符串）都清除
        };

        if should_clear_last_active_id {
            // 取消记录当前活动窗口
            clear_last_active_hwnd();
        }

        hide_search_window_after_ipc_response(window);
    } else {
        position_search_window_near_top(&window);
        let from_hotkey = context.as_deref() == Some("hotkey");
        let mut on_ready: Option<WindowReadyCallback> = Some(Box::new(move |window| {
            arm_search_focus_restore(from_hotkey);
            let _ = window.as_ref().set_focus();
            let _ = window.emit("windowFocused", ());
        }));
        match defer_window_show(&window, &mut on_ready) {
            Ok(true) => {}
            Ok(false) => {
                let _ = WindowManager::restore_and_focus(&window);
                if let Some(callback) = on_ready {
                    callback(&window);
                }
            }
            Err(error) => error!("hotkey_search: 等待首屏失败: {}", error),
        }
    }
}

// 新增的包装函数，用于快捷键注册
pub fn hotkey_search_wrapper() {
    hotkey_search(Some("hotkey".into()));
}

// 创建config窗口并跳转到设置页面
pub fn open_config_settings() {
    open_config_settings_tab(None);
}

pub fn open_plugin_settings() {
    open_config_settings_tab(Some("plugins"));
}

pub fn open_local_launcher_settings() {
    open_config_settings_tab(Some("local"));
}

pub fn open_data_manager_settings() {
    open_config_settings_tab(Some("data"));
}

pub fn open_local_ai_chat(prompt: Option<String>) {
    open_local_ai_chat_with_new_chat(prompt, true);
}

pub fn open_local_ai_chat_with_new_chat(prompt: Option<String>, new_chat: bool) {
    let prompt = prompt
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty());
    let should_start_new_chat = new_chat || prompt.is_some();
    match PENDING_LOCAL_AI_PROMPT.lock() {
        Ok(mut pending_prompt) => {
            *pending_prompt = prompt.clone();
        }
        Err(error) => {
            warn!("open_local_ai_chat: 保存待发送提示词失败: {}", error);
        }
    }
    match PENDING_LOCAL_AI_NEW_CHAT.lock() {
        Ok(mut pending_new_chat) => {
            *pending_new_chat = should_start_new_chat;
        }
        Err(error) => {
            warn!("open_local_ai_chat: 保存新对话请求失败: {}", error);
        }
    }

    WindowManager::close_search_window_if_visible();
    cancel_startup_transition_for_user_action("open_local_ai_chat");

    let spec = WindowSpec {
        label: "config",
        url: "/#/config/local-ai/chat",
        title: "配置",
        width: 1180.0,
        height: 696.0,
        resizable: true,
        transparent: true,
        shadow: true,
        always_on_top: false,
        ready_event: None,
    };

    if let Ok(window) = WindowManager::get_or_create_with_behavior(
        &spec,
        WindowShowBehavior::AlwaysShow,
        Some(Box::new(move |window| {
            let _ = window.emit(
                "navigate-to-local-ai-chat",
                serde_json::json!({ "prompt": prompt, "newChat": should_start_new_chat }),
            );
        })),
    ) {
        ensure_config_cleanup_listener(&window);
    }
}

#[tauri::command]
pub fn take_pending_local_ai_prompt() -> Result<Option<String>, String> {
    let prompt = PENDING_LOCAL_AI_PROMPT
        .lock()
        .map(|mut pending_prompt| pending_prompt.take())
        .map_err(|error| format!("读取待发送提示词失败: {}", error))?;
    Ok(prompt)
}

#[tauri::command]
pub fn take_pending_local_ai_new_chat() -> Result<bool, String> {
    let requested = PENDING_LOCAL_AI_NEW_CHAT
        .lock()
        .map(|mut pending_new_chat| {
            let requested = *pending_new_chat;
            *pending_new_chat = false;
            requested
        })
        .map_err(|error| format!("读取待新建 AI 对话请求失败: {}", error))?;
    Ok(requested)
}

fn open_config_settings_tab(tab: Option<&'static str>) {
    // 先关闭搜索窗口
    WindowManager::close_search_window_if_visible();
    cancel_startup_transition_for_user_action("open_config_settings");

    // 定义窗口规格（与 hotkey_config 共享）
    let spec = WindowSpec {
        label: "config",
        url: match tab {
            Some("plugins") => "/#/config/category/settings?tab=plugins",
            Some("local") => "/#/config/category/settings?tab=local",
            Some("data") => "/#/config/category/settings?tab=data",
            _ => "/#/config/category/settings",
        },
        title: "配置",
        width: 1180.0,
        height: 696.0,
        resizable: true,
        transparent: true,
        shadow: true,
        always_on_top: false,
        ready_event: Some("config_ready"),
    };

    // 使用总是显示行为，并在准备完成后导航到设置页面
    if let Ok(window) = WindowManager::get_or_create_with_behavior(
        &spec,
        WindowShowBehavior::AlwaysShow,
        Some(Box::new(move |window| {
            if let Some(tab) = tab {
                let _ = window.emit("navigate-to-settings-tab", tab);
            } else {
                let _ = window.emit("navigate-to-settings", ());
            }
        })),
    ) {
        ensure_config_cleanup_listener(&window);
    }
}

fn ensure_config_cleanup_listener(window: &WebviewWindow) {
    // 只在首次创建窗口时注册清理监听器
    let mut registered = match CONFIG_CLEANUP_REGISTERED.lock() {
        Ok(registered) => registered,
        Err(e) => {
            error!(
                "ensure_config_cleanup_listener: 清理监听状态锁定失败: {}",
                e
            );
            return;
        }
    };
    if !*registered {
        *registered = true;
        drop(registered); // 释放锁

        // 监听 config 窗口关闭事件，清理软删除附件
        let Some(app_for_cleanup) = get_app_handle_or_log("ensure_config_cleanup_listener") else {
            return;
        };
        let app_for_thread = app_for_cleanup.clone();
        window.on_window_event(move |event| {
            if let WindowEvent::Destroyed = event {
                if let Ok(mut registered) = CONFIG_CLEANUP_REGISTERED.lock() {
                    *registered = false;
                }

                // 在窗口关闭后清理软删除附件
                let app = app_for_thread.clone();
                std::thread::spawn(move || {
                    if let Ok(Some(workspace_root)) = crate::json_config::get_workspace_root(&app) {
                        if let Ok(trash_dir) = crate::attachment::get_trash_dir(&workspace_root) {
                            if trash_dir.exists() {
                                if let Err(e) = std::fs::remove_dir_all(&trash_dir) {
                                    log::warn!("[Config] 清理软删除目录失败: {}", e);
                                } else {
                                    log::info!("[Config] 已清理软删除目录");
                                }
                            }
                        }
                    }
                });
            }
        });
    }
}

// 把预加载窗口放到所有显示器可视区域右侧。在 Windows 上，刚 show 就 hide 的
// WebView2 可能在首帧前被后台节流，从而一直无法发出 config_ready。
fn position_window_outside_visible_desktop(window: &WebviewWindow) -> Result<(), String> {
    let monitors = window
        .available_monitors()
        .map_err(|error| format!("读取显示器布局失败: {}", error))?;
    let right_edge = monitors
        .iter()
        .map(|monitor| i64::from(monitor.position().x) + i64::from(monitor.size().width))
        .max()
        .ok_or_else(|| "未找到可用显示器".to_string())?;
    let top_edge = monitors
        .iter()
        .map(|monitor| i64::from(monitor.position().y))
        .min()
        .unwrap_or(0);
    let x = right_edge
        .saturating_add(64)
        .clamp(i64::from(i32::MIN), i64::from(i32::MAX)) as i32;
    let y = top_edge.clamp(i64::from(i32::MIN), i64::from(i32::MAX)) as i32;

    window
        .set_position(tauri::Position::Physical(tauri::PhysicalPosition { x, y }))
        .map_err(|error| format!("设置预加载窗口位置失败: {}", error))
}

fn reset_window_ready_state(app: &AppHandle, label: &str) {
    let removed = WINDOW_READY_STATES
        .lock()
        .ok()
        .and_then(|mut states| states.remove(label));
    if let Some(listener_id) = removed.and_then(|state| state.listener_id) {
        app.unlisten(listener_id);
    }
}

fn window_is_ready(label: &str) -> bool {
    WINDOW_READY_STATES
        .lock()
        .map(|states| states.get(label).is_none_or(|state| state.ready))
        .unwrap_or(false)
}

fn register_window_ready_listener(app: &AppHandle, label: &str) -> Result<(), String> {
    if label == "config" {
        CONFIG_STARTUP_FAILED.store(false, Ordering::Release);
    }
    reset_window_ready_state(app, label);
    let generation = WINDOW_READY_GENERATION.fetch_add(1, Ordering::Relaxed) + 1;
    let mut states = WINDOW_READY_STATES.lock().map_err(|e| e.to_string())?;
    states.insert(
        label.to_string(),
        WindowReadyState {
            generation,
            ..Default::default()
        },
    );
    let app_for_ready = app.clone();
    let label_for_ready = label.to_string();
    let ready_event = if label == "config" {
        "config_ready"
    } else {
        "window-first-paint"
    };
    // 按 label 隔离信号，监听早于 build；多个贴图/通知不会相互提前唤醒。
    let listener_id = app.listen(ready_event, move |event| {
        if label_for_ready != "config"
            && serde_json::from_str::<serde_json::Value>(event.payload())
                .ok()
                .and_then(|payload| {
                    payload
                        .get("label")
                        .and_then(|label| label.as_str())
                        .map(str::to_owned)
                })
                .as_deref()
                != Some(label_for_ready.as_str())
        {
            return;
        }
        let (reveal, callbacks, position, listener_id) = {
            let Ok(mut states) = WINDOW_READY_STATES.lock() else {
                return;
            };
            let Some(state) = states.get_mut(&label_for_ready) else {
                return;
            };
            if state.generation != generation || state.ready {
                return;
            }
            let listener_id = state.listener_id.take();
            let (reveal, callbacks) = state.mark_ready();
            (reveal, callbacks, state.reveal_position, listener_id)
        };
        if let Some(listener_id) = listener_id {
            app_for_ready.unlisten(listener_id);
        }
        if let Some(window) = app_for_ready.get_webview_window(&label_for_ready) {
            if reveal {
                restore_preloaded_position(&window, position);
                if let Err(error) = WindowManager::restore_and_focus(&window) {
                    error!(
                        "[Window] 首屏就绪后显示失败 label={}: {}",
                        label_for_ready, error
                    );
                }
                if label_for_ready == "config" {
                    close_and_destroy_loading_window();
                }
            }
            for callback in callbacks {
                callback(&window);
            }
        }
    });
    states
        .get_mut(label)
        .expect("ready state inserted")
        .listener_id = Some(listener_id);
    drop(states);

    let app_for_timeout = app.clone();
    let label_for_timeout = label.to_string();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(30)).await;
        let timed_out = WINDOW_READY_STATES.lock().ok().and_then(|mut states| {
            take_timed_out_window(&mut states, &label_for_timeout, generation)
        });
        if let Some(state) = timed_out {
            // Retire this generation before destroying its window, so late ready
            // events cannot reveal it or remove the next attempt's listener.
            if let Some(listener_id) = state.listener_id {
                app_for_timeout.unlisten(listener_id);
            }
            warn!(
                "[Window] 首屏初始化超时，取消打开 label={}",
                label_for_timeout
            );
            if let Some(window) = app_for_timeout.get_webview_window(&label_for_timeout) {
                let _ = window.hide();
                let _ = window.destroy();
            }
            if label_for_timeout == "config" {
                report_config_startup_failure(&app_for_timeout);
            }
        }
    });
    Ok(())
}

fn restore_preloaded_position(
    window: &WebviewWindow,
    position: Option<tauri::PhysicalPosition<i32>>,
) {
    if let Some(position) = position {
        let _ = window.set_position(tauri::Position::Physical(position));
    } else {
        let _ = window.center();
    }
}

fn defer_window_show(
    window: &WebviewWindow,
    callback: &mut Option<WindowReadyCallback>,
) -> Result<bool, String> {
    if window_is_ready(window.label()) {
        return Ok(false);
    }
    // 原生窗口查询不能持有就绪状态锁，避免 UI 线程回调反向等待锁。
    let position = if window.label() == "config" {
        None
    } else {
        window.outer_position().ok()
    };
    let needs_preload = {
        let mut states = WINDOW_READY_STATES.lock().map_err(|e| e.to_string())?;
        let Some(state) = states.get_mut(window.label()) else {
            return Ok(false);
        };
        let needs_preload = state.defer_show(callback);
        if needs_preload == Some(true) {
            state.reveal_position = position;
        }
        needs_preload
    };
    let Some(needs_preload) = needs_preload else {
        return Ok(false);
    };
    if needs_preload {
        position_window_outside_visible_desktop(window)?;
        window.show().map_err(|e| e.to_string())?;
        // ready 可能在移动过程中到达。检查后恢复位置，避免已就绪窗口留在屏幕外。
        if window_is_ready(window.label()) {
            let position = WINDOW_READY_STATES
                .lock()
                .map_err(|e| e.to_string())?
                .get(window.label())
                .and_then(|state| state.reveal_position);
            restore_preloaded_position(window, position);
            WindowManager::restore_and_focus(window)?;
            if window.label() == "config" {
                close_and_destroy_loading_window();
            }
        }
    }
    Ok(true)
}

// 启动阶段：先显示 loading，在屏幕外预加载 config，待 config_ready 再切换
pub async fn open_config_with_loading_transition() {
    {
        let mut transition = match STARTUP_TRANSITION.lock() {
            Ok(transition) => transition,
            Err(e) => {
                error!(
                    "open_config_with_loading_transition: 启动计时状态锁定失败: {}",
                    e
                );
                return;
            }
        };
        if matches!(*transition, StartupTransition::Finished) {
            return;
        }
        *transition = StartupTransition::Active(Instant::now());
        CONFIG_STARTUP_FAILED.store(false, Ordering::Release);
    }
    WindowManager::close_search_window_if_visible();
    show_loading_window();
    if !startup_transition_is_active() {
        close_and_destroy_loading_window();
        return;
    }
    info!("[StartupTransition] loading shown");
    // 更新安装器自动拉起时 WebView2 仍可能处于上一进程的收尾阶段。
    // 先让 loading WebView 完成创建和首帧渲染，再预加载 config WebView。
    tokio::time::sleep(tokio::time::Duration::from_millis(250)).await;
    if !startup_transition_is_active() {
        return;
    }

    let spec = WindowSpec {
        label: "config",
        url: "/#/config/workbench",
        title: "配置",
        width: 1180.0,
        height: 696.0,
        resizable: true,
        transparent: true,
        shadow: true,
        always_on_top: false,
        ready_event: Some("config_ready"),
    };

    // 所有首次显示统一等待首屏，启动路径只补充过渡耗时统计。
    let window = match WindowManager::get_or_create_with_behavior(
        &spec,
        WindowShowBehavior::AlwaysShow,
        Some(Box::new(|_| {
            if let Some(started_at) = STARTUP_TRANSITION
                .lock()
                .ok()
                .and_then(|mut transition| transition.finish())
            {
                info!(
                    "[StartupTransition] config ready -> switch to config (loading_to_ready={}ms)",
                    started_at.elapsed().as_millis()
                );
            }
        })),
    ) {
        Ok(window) => window,
        Err(error) => {
            error!(
                "open_config_with_loading_transition: 创建 config 窗口失败: {}",
                error
            );
            if let Some(app) = APP.get() {
                report_config_startup_failure(app);
            }
            return;
        }
    };
    ensure_config_cleanup_listener(&window);
    if !window_is_ready("config") && startup_transition_is_active() {
        if let Some(loading) = APP.get().and_then(|app| app.get_webview_window("loading")) {
            let _ = loading.set_focus();
        }
    }
    info!("[StartupTransition] config created; waiting for first paint");
}
// 创建config窗口
pub fn hotkey_config() {
    // 先关闭搜索窗口（与 open_config_settings 保持一致）
    WindowManager::close_search_window_if_visible();
    cancel_startup_transition_for_user_action("hotkey_config");

    // 首次显示由统一首屏就绪门禁处理。
    let spec = WindowSpec {
        label: "config",
        url: "/#/config/workbench",
        title: "配置",
        width: 1180.0,
        height: 696.0,
        resizable: true,
        transparent: true,
        shadow: true,
        always_on_top: false,
        ready_event: None,
    };

    // 使用智能切换行为
    let window = match WindowManager::get_or_create_with_behavior(
        &spec,
        WindowShowBehavior::SmartToggle,
        None,
    ) {
        Ok(w) => w,
        Err(_) => return,
    };

    ensure_config_cleanup_listener(&window);
}

// 单实例再次启动时只激活 config，不执行“已聚焦则隐藏”的快捷键切换语义。
pub fn activate_config_window() {
    WindowManager::close_search_window_if_visible();
    cancel_startup_transition_for_user_action("single_instance_activation");

    if let Some(app) = APP.get() {
        if let Some(window) = app.get_webview_window("config") {
            let _ = WindowManager::restore_and_focus(&window);
            ensure_config_cleanup_listener(&window);
            return;
        }
    }

    hotkey_config();
}

// Search keeps its query until config acknowledges the requested action.
pub fn activate_config_for_search_navigation() -> Result<(), String> {
    disarm_search_focus_restore();
    cancel_startup_transition_for_user_action("product_search_navigation");
    let spec = WindowSpec {
        label: "config",
        url: "/#/config/workbench",
        title: "配置",
        width: 1180.0,
        height: 696.0,
        resizable: true,
        transparent: true,
        shadow: true,
        always_on_top: false,
        ready_event: None,
    };
    let window = WindowManager::get_or_create_with_behavior(
        &spec,
        WindowShowBehavior::AlwaysShow,
        Some(Box::new(|window| {
            let _ = window.emit("product-search-navigation", ());
        })),
    )
    .map_err(|error| error.to_string())?;
    ensure_config_cleanup_listener(&window);
    Ok(())
}

// 划词翻译快捷键处理
pub fn hotkey_selection_translate() {
    crate::plugins::translation::hotkey_selection_translate();
}

// 翻译窗口快捷键处理
pub fn hotkey_translate() {
    crate::plugins::translation::hotkey_translate();
}

// 创建update窗口
pub fn create_update_window() {
    let spec = WindowSpec {
        label: "update",
        url: "/#/update",
        title: "系统更新",
        width: 560.0,
        height: 550.0,
        resizable: false,
        transparent: true,
        shadow: false,
        always_on_top: true,
        ready_event: Some("update-ready"),
    };

    let _ = WindowManager::get_or_create_with_behavior(&spec, WindowShowBehavior::AlwaysShow, None);
}

pub fn open_wallpaper_switcher_window() {
    let Some(app) = get_app_handle_or_log("open_wallpaper_switcher_window") else {
        return;
    };
    if let Err(error) = crate::app_config::require_plugin_enabled(app, "wallpaper-switcher") {
        warn!("open_wallpaper_switcher_window: {}", error);
        return;
    }

    let spec = WindowSpec {
        label: "wallpaper_switcher",
        url: "/#/wallpaper-switcher",
        title: "壁纸切换",
        width: 880.0,
        height: 600.0,
        resizable: false,
        transparent: true,
        shadow: false,
        always_on_top: false,
        ready_event: None,
    };

    let _ =
        WindowManager::get_or_create_with_behavior(&spec, WindowShowBehavior::SmartToggle, None);
}

pub fn open_wallpaper_wallhaven_window() {
    open_wallpaper_switcher_window();
}

fn open_dynamic_plugin_window(label: &str) -> Result<(), String> {
    if !label
        .chars()
        .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '_' | '-' | '.'))
    {
        return Err(format!("插件窗口 label 无效: {}", label));
    }

    let Some(app) = get_app_handle_or_log("open_dynamic_plugin_window") else {
        return Err("应用未初始化".to_string());
    };
    let (_plugin_id, route_path) = crate::app_config::plugin_window_route_path(app, label)?;
    let url = format!("/#{}", route_path);
    let option = WindowConfig {
        title: "Plugin".to_string(),
        width: 980.0,
        height: 680.0,
        resizable: true,
        transparent: false,
        shadow: true,
        always_on_top: false,
        ..Default::default()
    };

    let window = build_window(label, &url, option)?;
    if defer_window_show(&window, &mut None)? {
        return Ok(());
    }
    WindowManager::handle_smart_toggle(&window, None, None)
}

// 按需创建启动 loading 窗口
fn show_loading_window() {
    let spec = WindowSpec {
        label: "loading",
        url: "/#/loading",
        title: "启动",
        width: 340.0,
        height: 280.0,
        resizable: false,
        transparent: true,
        shadow: false,
        always_on_top: true,
        ready_event: None,
    };

    let _ = WindowManager::get_or_create_with_behavior(&spec, WindowShowBehavior::AlwaysShow, None);
}

fn startup_transition_is_active() -> bool {
    STARTUP_TRANSITION
        .lock()
        .is_ok_and(|transition| matches!(*transition, StartupTransition::Active(_)))
}

fn cancel_startup_transition_for_user_action(reason: &str) {
    let was_active = STARTUP_TRANSITION
        .lock()
        .map(|mut transition| {
            CONFIG_STARTUP_FAILED.store(false, Ordering::Release);
            transition.finish().is_some()
        })
        .unwrap_or(false);
    if was_active && window_is_ready("config") {
        if let Some(config_window) = APP.get().and_then(|app| app.get_webview_window("config")) {
            // 先隐藏再恢复位置，避免未绘制的预加载窗口进入屏幕。
            let _ = config_window.hide();
            let _ = config_window.center();
        }
    }
    close_and_destroy_loading_window();
    if was_active {
        info!("[StartupTransition] cancelled by user action: {}", reason);
    }
}

// 关闭并销毁 loading 窗口
fn close_and_destroy_loading_window() {
    if let Some(app) = APP.get() {
        if let Some(window) = app.get_webview_window("loading") {
            let _ = window.hide();
            if let Err(error) = window.destroy() {
                warn!("[StartupTransition] destroy loading failed: {}", error);
            }
        }
    }
}

// 关闭并销毁截图窗口，避免仅隐藏不释放导致残留窗口
pub fn close_and_destroy_screenshot_window() -> Result<(), String> {
    let app = APP.get().ok_or("无法获取应用句柄")?;
    if let Some(window) = app.get_webview_window("screenshot") {
        destroy_screenshot_overlay(&window)?;
    }
    Ok(())
}

fn destroy_screenshot_overlay(window: &WebviewWindow) -> Result<(), String> {
    let _ = window.hide();
    window
        .destroy()
        .map_err(|error| format!("销毁截图窗口失败: {error}"))
}

// 显示隐藏窗口
#[tauri::command]
pub async fn show_hide_window_command(label: &str, context: Option<String>) -> Result<(), String> {
    match label {
        "search" => {
            hotkey_search(context);
        }
        "config" => {
            hotkey_config();
        }
        "config_settings" => {
            open_config_settings();
        }
        "local_ai_chat" => {
            let Some(app) = get_app_handle_or_log("show_hide_window_command:local_ai_chat") else {
                return Err("应用未初始化".to_string());
            };
            crate::app_config::require_plugin_enabled(app, "local-ai")?;
            open_local_ai_chat(context);
        }
        "translate" => {
            let Some(app) = get_app_handle_or_log("show_hide_window_command:translate") else {
                return Err("应用未初始化".to_string());
            };
            crate::app_config::require_plugin_enabled(app, "translation")?;
            hotkey_translate();
        }
        "selection_translate" => {
            let Some(app) = get_app_handle_or_log("show_hide_window_command:selection_translate")
            else {
                return Err("应用未初始化".to_string());
            };
            crate::app_config::require_plugin_enabled(app, "translation")?;
            hotkey_selection_translate();
        }
        "screenshot" => {
            hotkey_screenshot().await?;
        }
        "screen_recorder" => {
            crate::plugins::screen_recorder::open_screen_recorder_window();
        }
        "update" => {
            create_update_window();
        }
        "dark_mode" => {
            hotkey_dark_mode();
        }
        "wallpaper_switcher" => {
            open_wallpaper_switcher_window();
        }
        "wallpaper_wallhaven" => {
            open_wallpaper_wallhaven_window();
        }
        _ => {
            open_dynamic_plugin_window(label)?;
        }
    }

    Ok(())
}

// 通知类型
pub enum NotificationType {
    // 代办提醒
    Reminder {
        body: String,
        reminder_time: Option<i64>,
        alarm_id: Option<String>,
    },
}

// 统一的通知窗口创建函数
pub fn create_notification_window_unified(ntype: NotificationType) -> Option<WebviewWindow> {
    let app_handle = APP.get()?;

    let label = format!("notification_{}", uuid::Uuid::new_v4());

    // 获取主显示器
    let monitor = app_handle.primary_monitor().ok()??;
    let monitor_size = monitor.size();
    let scale_factor = monitor.scale_factor();

    // 窗口大小和边距 (逻辑像素)
    let (window_width, window_height) = (320.0, 144.0);
    let taskbar_height = 40.0;
    let margin = 16.0;

    // 转换为逻辑像素计算位置
    let logical_monitor_width = monitor_size.width as f64 / scale_factor;
    let logical_monitor_height = monitor_size.height as f64 / scale_factor;

    // 目标位置 (逻辑像素) - 右下角
    let target_x = logical_monitor_width - window_width - margin;
    let target_y = logical_monitor_height - window_height - taskbar_height - margin;

    // 构建URL
    let url = match &ntype {
        NotificationType::Reminder {
            body,
            reminder_time,
            alarm_id,
        } => {
            let mut params = vec![
                format!("label={}", urlencoding::encode(&label)),
                format!("body={}", urlencoding::encode(body)),
            ];
            if let Some(time) = reminder_time {
                params.push(format!("reminder_time={}", time));
            }
            if let Some(id) = alarm_id {
                params.push(format!("alarm_id={}", urlencoding::encode(id)));
            }
            format!("/#/notification?{}", params.join("&"))
        }
    };

    // 所有通知类型都有滑入动画
    let with_animation = true;

    // 初始位置
    let (start_x, start_y) = if with_animation {
        // 从屏幕右侧滑入
        (logical_monitor_width, target_y)
    } else {
        // 直接在目标位置
        (target_x, target_y)
    };

    info!(
        "创建通知窗口: label={}, 位置({}, {})",
        label, start_x, start_y
    );

    // 创建窗口
    register_window_ready_listener(app_handle, &label).ok()?;
    let window = match WebviewWindowBuilder::new(app_handle, &label, WebviewUrl::App(url.into()))
        .title("提醒")
        .inner_size(window_width, window_height)
        .position(start_x, start_y)
        .decorations(false)
        // Windows native shadows add a white border to undecorated windows.
        // The notification draws a theme-aware border/shadow inside its canvas.
        .shadow(false)
        .always_on_top(true)
        .resizable(false)
        .skip_taskbar(true)
        .transparent(true)
        .focused(false)
        .visible(false)
        .build()
    {
        Ok(window) => window,
        Err(_) => {
            reset_window_ready_state(app_handle, &label);
            return None;
        }
    };

    // 监听页面准备事件
    let target_x_anim = target_x;
    let target_y_anim = target_y;
    let start_x_anim = start_x;

    let mut on_ready: Option<WindowReadyCallback> = Some(Box::new(move |window| {
        // This callback is consumed once when the reminder window is ready.
        crate::plugins::todo::play_reminder_sound(window.app_handle());
        let window_handle = window.clone();
        std::thread::spawn(move || {
            if with_animation {
                // 滑入动画
                let animation_duration = 300.0f64;
                let frame_duration = 16.0f64;
                let total_frames = (animation_duration / frame_duration).ceil() as i32;
                let distance = start_x_anim - target_x_anim;
                let step = distance / total_frames as f64;

                let mut current_x = start_x_anim;
                for _ in 0..total_frames {
                    current_x -= step;
                    let _ = window_handle.set_position(tauri::Position::Logical(
                        tauri::LogicalPosition {
                            x: current_x,
                            y: target_y_anim,
                        },
                    ));
                    thread::sleep(Duration::from_millis(frame_duration as u64));
                }

                // 确保最终位置正确
                let _ =
                    window_handle.set_position(tauri::Position::Logical(tauri::LogicalPosition {
                        x: target_x_anim,
                        y: target_y_anim,
                    }));
            }
        });
    }));
    if !defer_window_show(&window, &mut on_ready).ok()? {
        WindowManager::restore_and_focus(&window).ok()?;
        if let Some(callback) = on_ready {
            callback(&window);
        }
    }

    Some(window)
}

// 处理窗口事件的函数
pub fn handle_window_event(window: &Window, event: &WindowEvent) {
    // 前端卸载阶段的 invoke 在窗口被强制销毁时未必来得及送达；后端按窗口归属取消流式 AI 请求兜底。
    if matches!(event, WindowEvent::Destroyed) {
        if window.label() == "main" {
            disarm_search_focus_restore();
        }
        if window.label().starts_with("pin_") {
            PIN_IMAGE_DATA
                .lock()
                .unwrap_or_else(|error| error.into_inner())
                .remove(window.label());
        }
        crate::ocr::cancel_for_window(window.label());
        crate::plugins::local_ai::cancel_streams_for_window(window.label());
        if let Some(app) = APP.get() {
            reset_window_ready_state(app, window.label());
        }
    }

    if window.label() == "main" {
        // 屏幕外首屏预加载期间，不触发失焦隐藏或输入聚焦事件。
        if !window_is_ready("main") {
            return;
        }
        match event {
            WindowEvent::Focused(true) => {
                crate::hotkey::request_search_return_tab(false);
                // 重置失焦时间
                *LAST_FOCUS_LOST_TIME.lock().unwrap() = None;
                // 发送窗口聚焦事件
                let _ = window.emit("windowFocused", ());
            }
            // 失焦
            WindowEvent::Focused(false) => {
                // 记录失焦时间
                *LAST_FOCUS_LOST_TIME.lock().unwrap() = Some(std::time::Instant::now());
                schedule_search_focus_restore(window.clone());

                // 创建一个窗口引用的克隆用于后续处理
                let window_clone = window.clone();
                // 延迟一段时间后再判断是否隐藏窗口
                tauri::async_runtime::spawn(async move {
                    // 等待200毫秒，这段时间足够判断是否是拖拽引起的失焦
                    tokio::time::sleep(tokio::time::Duration::from_millis(200)).await;

                    // 检查是否需要自动隐藏窗口（从 app.json 读取）
                    let auto_hide_on_blur = crate::db::get_auto_hide_on_blur();

                    // 如果不需要自动隐藏窗口，直接返回
                    if !auto_hide_on_blur {
                        return;
                    }

                    let dragging = *WINDOW_DRAGGING.lock().unwrap();
                    let last_move = LAST_MOVE_TIME.lock().unwrap().elapsed();

                    // 获取上次失焦时间
                    let should_hide =
                        if let Some(focus_lost_time) = *LAST_FOCUS_LOST_TIME.lock().unwrap() {
                            // 如果失焦后200ms内没有移动操作，或者失焦时间与最后移动时间间隔大于200ms
                            focus_lost_time.elapsed() > std::time::Duration::from_millis(200)
                                && (!dragging || last_move > std::time::Duration::from_millis(200))
                        } else {
                            false // 如果没有失焦时间记录，不隐藏
                        };

                    if should_hide {
                        // 检查窗口当前是否仍然没有焦点
                        if let Ok(has_focus) = window_clone.is_focused() {
                            if !has_focus {
                                // println!("延迟判断后确认窗口失焦，隐藏窗口");
                                auto_hide_search(&window_clone);
                                // 同时关闭预览窗口（直接调用而不是通过 command）
                                if let Some(app) = APP.get() {
                                    if let Some(preview_window) = app.get_webview_window("preview")
                                    {
                                        let _ = preview_window.close();
                                    }
                                }
                            }
                        }
                    } else {
                        // println!("窗口处于拖拽状态，忽略失焦事件");
                    }
                });
            }
            // 窗口被移动时，记录拖拽状态
            WindowEvent::Moved(_) => {
                // 标记为正在拖拽
                *WINDOW_DRAGGING.lock().unwrap() = true;
                // 更新最后移动时间
                *LAST_MOVE_TIME.lock().unwrap() = std::time::Instant::now();

                // 创建一个窗口引用的克隆用于后续处理
                let window_clone = window.clone();
                // 延迟一段时间后重置拖拽状态
                tauri::async_runtime::spawn(async move {
                    // 等待500毫秒
                    tokio::time::sleep(tokio::time::Duration::from_millis(500)).await;
                    // 重置拖拽状态
                    *WINDOW_DRAGGING.lock().unwrap() = false;

                    // 检查是否需要自动隐藏窗口（从 app.json 读取）
                    let auto_hide_on_blur = crate::db::get_auto_hide_on_blur();

                    // 如果不需要自动隐藏窗口，直接返回
                    if !auto_hide_on_blur {
                        return;
                    }

                    // 检查窗口当前是否有焦点
                    if let Ok(has_focus) = window_clone.is_focused() {
                        if !has_focus {
                            // 再次检查最后一次失焦时间
                            if let Some(focus_lost_time) = *LAST_FOCUS_LOST_TIME.lock().unwrap() {
                                // 如果失焦发生在拖拽重置后
                                if focus_lost_time.elapsed() < std::time::Duration::from_millis(500)
                                {
                                    // println!("拖拽结束后检测窗口无焦点，隐藏窗口");
                                    auto_hide_search(&window_clone);
                                }
                            }
                        }
                    }
                });
            }
            _ => {}
        }
    }
}

// 创建Auto Dark Mode窗口
pub fn hotkey_dark_mode() {
    let spec = WindowSpec {
        label: "dark_mode",
        url: "/#/dark-mode",
        title: "Auto Dark Mode",
        width: 430.0,
        height: 540.0,
        resizable: false,
        transparent: true,
        shadow: false,
        always_on_top: false,
        ready_event: Some("dark_mode_ready"),
    };

    let _ =
        WindowManager::get_or_create_with_behavior(&spec, WindowShowBehavior::SimpleToggle, None);
}

// 扫描进度状态
#[derive(Debug, Clone, serde::Serialize, Default)]
pub struct ScanProgressState {
    pub owner: String,
    pub task: String,
    pub stage: String,
    pub current: usize,
    pub total: usize,
    pub current_item: String,
    pub completed: bool,
    pub apps_count: usize,
    pub bookmarks_count: usize,
    pub desktop_files_count: usize,
    #[serde(skip)]
    revision: u64,
}

impl ScanProgressState {
    fn finish(&mut self, task: &str, status: &str, stage: &str, counts: (usize, usize, usize)) {
        self.task = task.to_string();
        self.completed = true;
        self.apps_count = counts.0;
        self.bookmarks_count = counts.1;
        self.desktop_files_count = counts.2;
        if status == "success" {
            self.current = self.total;
        }
        self.stage = stage.to_string();
        self.revision = next_progress_revision();
    }
}

static PROGRESS_STATES: LazyLock<Mutex<HashMap<String, ScanProgressState>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));
static PROGRESS_REVISION: AtomicU64 = AtomicU64::new(0);

fn next_progress_revision() -> u64 {
    PROGRESS_REVISION.fetch_add(1, Ordering::AcqRel) + 1
}

pub fn get_active_scan_progress_states() -> Vec<ScanProgressState> {
    let mut states = PROGRESS_STATES
        .lock()
        .map(|states| {
            states
                .values()
                .filter(|state| !state.completed && !state.stage.is_empty())
                .cloned()
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    states.sort_by(|left, right| left.owner.cmp(&right.owner));
    states
}

pub fn has_active_scan_task(task: &str) -> bool {
    PROGRESS_STATES
        .lock()
        .map(|states| {
            states
                .values()
                .any(|state| !state.completed && state.task == task)
        })
        .unwrap_or(false)
}

// 获取扫描进度状态的命令
#[tauri::command]
pub fn get_scan_progress_state() -> ScanProgressState {
    PROGRESS_STATES
        .lock()
        .ok()
        .and_then(|states| {
            states
                .values()
                .max_by_key(|state| (!state.completed, state.revision))
                .cloned()
        })
        .unwrap_or_default()
}

// 获取全部活动扫描任务，供设置页和托盘同时展示并行插件进度。
#[tauri::command]
pub fn get_scan_progress_states() -> Vec<ScanProgressState> {
    get_active_scan_progress_states()
}

// 发送扫描进度事件（使用全局 emit_all 确保所有窗口都能收到）
pub fn emit_scan_progress_for(
    owner: &str,
    task: &str,
    stage: &str,
    current: usize,
    total: usize,
    current_item: &str,
) {
    let emit_started = std::time::Instant::now();

    // 更新状态
    let (should_emit, should_update_tray) = {
        let mut states = PROGRESS_STATES.lock().unwrap();
        let state = states.entry(owner.to_string()).or_default();
        let previous_emit_bucket = state
            .current
            .saturating_mul(50)
            .checked_div(state.total)
            .unwrap_or(0);
        let next_emit_bucket = current.saturating_mul(50).checked_div(total).unwrap_or(0);
        let previous_tray_bucket = state
            .current
            .saturating_mul(10)
            .checked_div(state.total)
            .unwrap_or(0);
        let next_tray_bucket = current.saturating_mul(10).checked_div(total).unwrap_or(0);
        let context_changed = state.completed
            || state.owner != owner
            || state.task != task
            || state.stage != stage
            || state.total != total;
        state.owner = owner.to_string();
        state.task = task.to_string();
        state.stage = stage.to_string();
        state.current = current;
        state.total = total;
        state.current_item = current_item.to_string();
        state.completed = false;
        state.revision = next_progress_revision();
        (
            context_changed || previous_emit_bucket != next_emit_bucket || current == total,
            context_changed || previous_tray_bucket != next_tray_bucket || current == total,
        )
    };

    if should_emit {
        let Some(app) = APP.get() else {
            return;
        };
        let emit_result = app.emit(
            "scan-progress",
            serde_json::json!({
                "owner": owner,
                "task": task,
                "stage": stage,
                "current": current,
                "total": total,
                "currentItem": current_item
            }),
        );

        if let Err(e) = emit_result {
            log::error!(
                "[ProgressDiag] emit_scan_progress failed: stage={}, {}/{}, err={}",
                stage,
                current,
                total,
                e
            );
        } else {
            let elapsed_ms = emit_started.elapsed().as_millis();
            if elapsed_ms > 50 {
                log::error!(
                    "[ProgressDiag] emit_scan_progress slow: stage={}, {}/{}, elapsed={}ms, item={}",
                    stage,
                    current,
                    total,
                    elapsed_ms,
                    current_item
                );
            }
        }
    }

    if should_update_tray {
        if let Some(app) = APP.get() {
            crate::tray::update_plugin_install_status(app);
        }
    }
}

// 发送扫描完成事件
pub fn emit_scan_complete_for(
    owner: &str,
    apps_count: usize,
    bookmarks_count: usize,
    desktop_files_count: usize,
) {
    let task = PROGRESS_STATES
        .lock()
        .ok()
        .and_then(|states| states.get(owner).map(|state| state.task.clone()))
        .unwrap_or_default();
    emit_scan_complete_with_status_for(
        owner,
        &task,
        "success",
        &format!(
            "扫描完成 (应用: {}, 书签: {}, 桌面文件: {})",
            apps_count, bookmarks_count, desktop_files_count
        ),
        apps_count,
        bookmarks_count,
        desktop_files_count,
    );
}

pub fn emit_scan_complete_with_status_for(
    owner: &str,
    task: &str,
    status: &str,
    stage: &str,
    apps_count: usize,
    bookmarks_count: usize,
    desktop_files_count: usize,
) {
    // 更新状态
    {
        let mut states = PROGRESS_STATES.lock().unwrap();
        let state = states.entry(owner.to_string()).or_default();
        state.owner = owner.to_string();
        state.finish(
            task,
            status,
            stage,
            (apps_count, bookmarks_count, desktop_files_count),
        );
    }

    if let Some(app) = APP.get() {
        info!(
            "发送完成事件: apps={}, bookmarks={}, desktop_files={}",
            apps_count, bookmarks_count, desktop_files_count
        );
        let _ = app.emit(
            "scan-complete",
            serde_json::json!({
                "owner": owner,
                "task": task,
                "status": status,
                "appsCount": apps_count,
                "bookmarksCount": bookmarks_count,
                "desktopFilesCount": desktop_files_count
            }),
        );
        crate::tray::update_plugin_install_status(app);
    }
}

pub fn clear_scan_progress_for(owner: &str) {
    let cleared = {
        let mut states = PROGRESS_STATES.lock().unwrap();
        let Some(state) = states.get_mut(owner) else {
            return;
        };
        if state.completed {
            false
        } else {
            state.completed = true;
            state.stage.clear();
            state.current_item.clear();
            state.revision = next_progress_revision();
            true
        }
    };
    if !cleared {
        return;
    }
    if let Some(app) = APP.get() {
        let _ = app.emit(
            "scan-cancelled",
            serde_json::json!({
                "owner": owner
            }),
        );
        crate::tray::update_plugin_install_status(app);
    }
}

// 优化后的 GDI 截图函数
fn capture_screen_gdi_optimized(monitor: &MonitorInfo) -> Result<Vec<u8>, String> {
    use windows::Win32::Graphics::Gdi::{
        BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC,
        GetDIBits, ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, DIB_RGB_COLORS, HGDIOBJ,
        RGBQUAD, SRCCOPY,
    };
    let screen_width = i32::try_from(monitor.width).map_err(|_| "Invalid monitor width")?;
    let screen_height = i32::try_from(monitor.height).map_err(|_| "Invalid monitor height")?;
    let buffer_size = (monitor.width as usize)
        .checked_mul(monitor.height as usize)
        .and_then(|pixels| pixels.checked_mul(4))
        .filter(|len| *len > 0)
        .ok_or("Invalid monitor dimensions")?;

    unsafe {
        let desktop_dc = GetDC(None);
        if desktop_dc.is_invalid() {
            return Err("Failed to get desktop DC".to_string());
        }

        let mem_dc = CreateCompatibleDC(Some(desktop_dc));
        if mem_dc.is_invalid() {
            ReleaseDC(None, desktop_dc);
            return Err("Failed to create compatible DC".to_string());
        }

        let bitmap = CreateCompatibleBitmap(desktop_dc, screen_width, screen_height);
        if bitmap.is_invalid() {
            let _ = DeleteDC(mem_dc);
            ReleaseDC(None, desktop_dc);
            return Err("Failed to create bitmap".to_string());
        }

        let old_bitmap = SelectObject(mem_dc, HGDIOBJ(bitmap.0));

        // 直接 BitBlt 复制全屏（最高效的方式）
        let result = BitBlt(
            mem_dc,
            0,
            0,
            screen_width,
            screen_height,
            Some(desktop_dc),
            monitor.x,
            monitor.y,
            SRCCOPY,
        );

        SelectObject(mem_dc, old_bitmap);

        if result.is_err() {
            let _ = DeleteObject(HGDIOBJ(bitmap.0));
            let _ = DeleteDC(mem_dc);
            ReleaseDC(None, desktop_dc);
            return Err("BitBlt failed".to_string());
        }

        // 使用 BITMAPINFOHEADER 快速读取
        let mut buffer = vec![0u8; 8 + buffer_size];
        buffer[..4].copy_from_slice(&monitor.width.to_le_bytes());
        buffer[4..8].copy_from_slice(&monitor.height.to_le_bytes());

        let mut bitmap_info = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: screen_width,
                biHeight: -screen_height,
                biPlanes: 1,
                biBitCount: 32,
                biCompression: 0,
                biSizeImage: 0,
                biXPelsPerMeter: 0,
                biYPelsPerMeter: 0,
                biClrUsed: 0,
                biClrImportant: 0,
            },
            bmiColors: [RGBQUAD::default()],
        };

        let get_result = GetDIBits(
            mem_dc,
            bitmap,
            0,
            screen_height as u32,
            Some(buffer[8..].as_mut_ptr().cast()),
            &mut bitmap_info,
            DIB_RGB_COLORS,
        );

        let _ = DeleteObject(HGDIOBJ(bitmap.0));
        let _ = DeleteDC(mem_dc);
        ReleaseDC(None, desktop_dc);

        if get_result != screen_height {
            return Err("GetDIBits failed".to_string());
        }

        // GDI supplies BGRX with an undefined alpha byte.
        let (pixels, _) = buffer[8..].as_chunks_mut::<4>();
        for pixel in pixels {
            pixel.swap(0, 2);
            pixel[3] = 255;
        }
        Ok(buffer)
    }
}

fn encode_rgb_as_jpeg(
    rgb_data: &[u8],
    width: u32,
    height: u32,
    quality: u8,
) -> Result<Vec<u8>, String> {
    use image::codecs::jpeg::JpegEncoder;

    let expected_len = width as usize * height as usize * 3;
    if rgb_data.len() != expected_len {
        return Err(format!(
            "Invalid RGB buffer length: expected {}, got {}",
            expected_len,
            rgb_data.len()
        ));
    }

    let mut jpeg_data = Vec::new();
    {
        let mut encoder = JpegEncoder::new_with_quality(&mut jpeg_data, quality);
        encoder
            .encode(rgb_data, width, height, image::ColorType::Rgb8.into())
            .map_err(|e| format!("Failed to encode JPEG: {}", e))?;
    }

    Ok(jpeg_data)
}

fn get_screenshot_frame() -> Result<Arc<Vec<u8>>, String> {
    SCREENSHOT_FRAME
        .lock()
        .map_err(|error| error.to_string())?
        .clone()
        .ok_or_else(|| "No screenshot background available".to_string())
}

pub fn read_screenshot_frame() -> Result<tauri::ipc::Response, String> {
    Ok(tauri::ipc::Response::new(
        get_screenshot_frame()?.as_ref().clone(),
    ))
}

fn clear_screenshot_resource_caches() {
    clear_screenshot_background();
    if let Ok(mut cached) = CACHED_WINDOW_LIST.lock() {
        *cached = None;
    }
    if let Ok(mut cached) = CACHED_MONITOR_INFO.lock() {
        *cached = None;
    }
}

fn notify_screenshot_start_failed(app_handle: &AppHandle, message: &str) {
    use tauri_plugin_notification::NotificationExt;

    if let Err(error) = app_handle
        .notification()
        .builder()
        .title("截图启动失败")
        .body(message)
        .show()
    {
        warn!("[Plugin:screenshot] 显示失败通知时出错: {}", error);
    }
}

// 创建截图窗口。串行等待旧窗口彻底销毁，并且只在前端完成初始化后显示。
pub async fn hotkey_screenshot() -> Result<(), String> {
    let app_handle = APP.get().ok_or("无法获取应用句柄")?.clone();

    crate::app_config::require_plugin_enabled(&app_handle, "screenshot")?;
    // Key repeats while a capture is being opened must not queue extra captures.
    let Ok(open_guard) = SCREENSHOT_OPEN_LOCK.try_lock() else {
        return Ok(());
    };
    if app_handle.get_webview_window("screenshot").is_some() {
        return Ok(());
    }

    let monitor = app_handle
        .cursor_position()
        .ok()
        .and_then(|cursor| {
            app_handle
                .monitor_from_point(cursor.x, cursor.y)
                .ok()
                .flatten()
        })
        .or_else(|| app_handle.primary_monitor().ok().flatten())
        .ok_or("未找到可捕获的显示器")?;
    let monitor_size = monitor.size();
    let monitor_pos = monitor.position();
    let cached_monitor = MonitorInfo {
        x: monitor_pos.x,
        y: monitor_pos.y,
        width: monitor_size.width,
        height: monitor_size.height,
        scale: monitor.scale_factor(),
    };

    let session = ScreenshotSession {
        _open_guard: open_guard,
    };
    let (keyboard, mut escape) = ScreenshotKeyboard::start().await.map_err(|error| {
        notify_screenshot_start_failed(&app_handle, "截图键盘保护启动失败，请稍后重试。");
        format!("截图键盘保护启动失败: {error}")
    })?;

    WindowManager::prepare_search_window_for_capture();
    let generation = SCREENSHOT_GENERATION.fetch_add(1, Ordering::AcqRel) + 1;
    clear_screenshot_resource_caches();

    // Capture the desktop before creating the overlay. Window enumeration
    // runs independently and only affects intelligent snapping.
    let window_list_task = tokio::task::spawn_blocking(get_all_windows);
    let capture_monitor = cached_monitor.clone();
    let capture_task =
        tokio::task::spawn_blocking(move || capture_screen_gdi_optimized(&capture_monitor));
    let capture_result = tokio::select! {
        biased;
        _ = &mut escape => return Ok(()),
        result = tokio::time::timeout(Duration::from_secs(5), capture_task) => result,
    };

    tokio::spawn(async move {
        match window_list_task.await {
            Ok(Ok(windows)) => {
                if let Ok(mut cached) = CACHED_WINDOW_LIST.lock() {
                    if SCREENSHOT_GENERATION.load(Ordering::Acquire) == generation {
                        *cached = Some(windows);
                    }
                }
            }
            Ok(Err(error)) => warn!("预加载窗口列表失败: {}", error),
            Err(error) => warn!("窗口列表预加载任务失败: {}", error),
        }
    });

    let frame = match capture_result {
        Ok(Ok(Ok(result))) => result,
        Ok(Ok(Err(error))) => {
            notify_screenshot_start_failed(&app_handle, "无法读取屏幕画面，请稍后重试。");
            return Err(format!("屏幕捕获失败: {}", error));
        }
        Ok(Err(error)) => {
            notify_screenshot_start_failed(&app_handle, "屏幕捕获任务异常，请稍后重试。");
            return Err(format!("屏幕捕获任务失败: {}", error));
        }
        Err(_) => {
            notify_screenshot_start_failed(&app_handle, "屏幕捕获超时，已自动取消，请稍后重试。");
            return Err("截图资源准备超时".to_string());
        }
    };
    if let Ok(mut cached) = CACHED_MONITOR_INFO.lock() {
        *cached = Some(cached_monitor.clone());
    }
    if let Ok(mut cached) = SCREENSHOT_FRAME.lock() {
        *cached = Some(Arc::new(frame));
    }
    info!(
        "截图资源准备完成: {}x{} @({},{}) scale:{}",
        cached_monitor.width,
        cached_monitor.height,
        cached_monitor.x,
        cached_monitor.y,
        cached_monitor.scale
    );

    // Register before loading the WebView, but only show after the physical
    // bounds and the Windows animation setting are in place.
    let (ready_tx, ready_rx) = tokio::sync::oneshot::channel();
    let ready_listener_id = app_handle.once("screenshot_ready", move |_| {
        let _ = ready_tx.send(());
    });

    let builder = WebviewWindowBuilder::new(
        &app_handle,
        "screenshot",
        WebviewUrl::App("/#/screenshot".into()),
    )
    .title("截图")
    .position(
        monitor_pos.x as f64 / cached_monitor.scale,
        monitor_pos.y as f64 / cached_monitor.scale,
    )
    .inner_size(
        monitor_size.width as f64 / cached_monitor.scale,
        monitor_size.height as f64 / cached_monitor.scale,
    )
    .resizable(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .transparent(true)
    .shadow(false)
    .decorations(false)
    .focused(false)
    .visible(false);

    let window = match builder.build() {
        Ok(window) => window,
        Err(error) => {
            app_handle.unlisten(ready_listener_id);
            notify_screenshot_start_failed(&app_handle, "截图窗口创建失败，请稍后重试。");
            return Err(format!("创建截图窗口失败: {}", error));
        }
    };

    // Builder bounds are logical. Place the undecorated overlay with exact desktop pixels
    // after Windows has applied the destination monitor's DPI.
    if let Err(error) = window
        .set_position(*monitor_pos)
        .and_then(|_| window.set_size(*monitor_size))
    {
        app_handle.unlisten(ready_listener_id);
        let _ = window.destroy();
        return Err(format!("定位截图窗口失败: {}", error));
    }

    if let Ok(hwnd) = window.hwnd() {
        use windows::Win32::Graphics::Dwm::{
            DwmSetWindowAttribute, DWMWA_TRANSITIONS_FORCEDISABLED,
        };
        let disabled = BOOL(1);
        if let Err(error) = unsafe {
            DwmSetWindowAttribute(
                HWND(hwnd.0),
                DWMWA_TRANSITIONS_FORCEDISABLED,
                (&disabled as *const BOOL).cast(),
                std::mem::size_of::<BOOL>() as u32,
            )
        } {
            warn!("[Plugin:screenshot] could not disable window transitions: {error}");
        }
    }

    let destroyed = Arc::new(tokio::sync::Notify::new());
    let on_destroy = Arc::clone(&destroyed);
    window.on_window_event(move |event| {
        if matches!(event, WindowEvent::Destroyed) {
            on_destroy.notify_one();
        }
    });

    tauri::async_runtime::spawn(async move {
        let _session = session;
        let startup_failure = async {
            match tokio::time::timeout(Duration::from_secs(SCREENSHOT_READY_TIMEOUT_SECS), ready_rx)
                .await
            {
                Ok(Ok(())) => {}
                _ => return "截图窗口未能完成初始化".to_string(),
            }
            if let Err(error) = window.show().and_then(|()| window.set_focus()) {
                return format!("截图窗口显示失败: {error}");
            }
            // Following a successful reveal, only cancellation or destruction ends the session.
            std::future::pending().await
        };
        let (should_close, failure) = tokio::select! {
            biased;
            _ = destroyed.notified() => (false, None),
            _ = &mut escape => (true, None),
            failure = startup_failure => (true, Some(failure)),
        };
        drop(keyboard);
        app_handle.unlisten(ready_listener_id);
        if should_close {
            if let Err(error) = destroy_screenshot_overlay(&window) {
                warn!("[Plugin:screenshot] {error}");
            }
        }
        if let Some(error) = failure {
            warn!("[Plugin:screenshot] {error}");
            notify_screenshot_start_failed(&app_handle, "截图界面启动失败，请稍后重试。");
        }
    });

    Ok(())
}

// 获取窗口信息
#[tauri::command]
pub fn get_window_info() -> Result<serde_json::Value, String> {
    let app_handle = APP.get().ok_or_else(|| {
        let msg = "get_window_info: 无法获取应用句柄".to_string();
        error!("{}", msg);
        msg
    })?;
    if let Some(window) = app_handle.get_webview_window("screenshot") {
        let position = window.outer_position().unwrap_or_default();
        let scale_factor = window.scale_factor().unwrap_or(1.0);
        let is_fullscreen = window.is_fullscreen().unwrap_or(false);
        // info!(
        //     "get_window_info: x: {}, y: {}, scale: {}, fullscreen: {}",
        //     position.x, position.y, scale_factor, is_fullscreen
        // );
        Ok(serde_json::json!({
            "x": position.x,
            "y": position.y,
            "scale": scale_factor,
            "isFullscreen": is_fullscreen
        }))
    } else {
        Err("Screenshot window not found".to_string())
    }
}

// Keep the text commands for older screenshot/recorder runtimes. Encoding is
// performed on demand instead of delaying every capture's first frame.
pub fn get_screenshot_background() -> Result<String, String> {
    use image::codecs::png::{CompressionType, FilterType, PngEncoder};
    use image::ImageEncoder;
    let frame = get_screenshot_frame()?;
    let width = u32::from_le_bytes(frame[..4].try_into().unwrap());
    let height = u32::from_le_bytes(frame[4..8].try_into().unwrap());
    let mut png = Vec::new();
    PngEncoder::new_with_quality(&mut png, CompressionType::Fast, FilterType::Sub)
        .write_image(&frame[8..], width, height, image::ExtendedColorType::Rgba8)
        .map_err(|error| format!("Failed to encode screenshot PNG: {error}"))?;
    Ok(general_purpose::STANDARD.encode(png))
}

pub fn get_screenshot_preview() -> Result<String, String> {
    let frame = get_screenshot_frame()?;
    let width = u32::from_le_bytes(frame[..4].try_into().unwrap());
    let height = u32::from_le_bytes(frame[4..8].try_into().unwrap());
    let longest = width.max(height);
    let dimension = |side: u32| (u64::from(side) * 1280 / u64::from(longest)).max(1) as u32;
    let rgb = image::RgbImage::from_fn(
        width.min(dimension(width)),
        height.min(dimension(height)),
        |x, y| {
            let source_x = u64::from(x) * u64::from(longest.max(1280)) / 1280;
            let source_y = u64::from(y) * u64::from(longest.max(1280)) / 1280;
            let offset = 8 + ((source_y * u64::from(width) + source_x) as usize) * 4;
            image::Rgb(frame[offset..offset + 3].try_into().unwrap())
        },
    );
    let jpeg = encode_rgb_as_jpeg(&rgb, rgb.width(), rgb.height(), 70)?;
    Ok(general_purpose::STANDARD.encode(jpeg))
}

// 获取预缓存的窗口列表（用于快速截图初始化）
pub fn get_cached_window_list() -> Result<Vec<WindowInfo>, String> {
    let cached = CACHED_WINDOW_LIST.lock().unwrap();
    match cached.as_ref() {
        Some(windows) => Ok(windows.clone()),
        None => Err("No cached window list available".to_string()),
    }
}

// 获取预缓存的显示器信息（用于快速截图初始化）
pub fn get_cached_monitor_info() -> Result<MonitorInfo, String> {
    let cached = CACHED_MONITOR_INFO.lock().unwrap();
    match cached.as_ref() {
        Some(info) => Ok(info.clone()),
        None => Err("No cached monitor info available".to_string()),
    }
}

// 清理截图背景缓存（窗口关闭时调用）
pub fn clear_screenshot_background() {
    if let Ok(mut frame) = SCREENSHOT_FRAME.lock() {
        *frame = None;
    }
}

// 清理所有截图相关的缓存和状态（可选的深度清理）
pub fn cleanup_screenshot_resources() {
    clear_screenshot_resource_caches();
    info!("所有截图资源已清理");
}

// 复制图像到剪贴板
pub fn copy_to_clipboard(app_handle: AppHandle, image: String) -> Result<(), String> {
    let base64_data = image.split(',').nth(1).unwrap_or(&image);

    let image_bytes = general_purpose::STANDARD
        .decode(base64_data)
        .map_err(|e| format!("Failed to decode base64 image: {}", e))?;

    let img = image::load_from_memory(&image_bytes)
        .map_err(|e| format!("Failed to load image from memory: {}", e))?;

    let (width, height) = img.dimensions();
    let rgba_bytes = img.to_rgba8().into_raw();

    let clipboard = app_handle.clipboard();
    let clipboard_image = Image::new(&rgba_bytes, width, height);

    clipboard
        .write_image(&clipboard_image)
        .map_err(|e| format!("Failed to write image to clipboard: {}", e))
}

// 获取指定位置的像素颜色
pub fn get_pixel_color(x: i32, y: i32) -> Result<serde_json::Value, String> {
    info!("get_pixel_color: x: {}, y: {}", x, y);

    {
        use windows::Win32::Graphics::Gdi::{
            BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC,
            GetDIBits, ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, DIB_RGB_COLORS,
            HGDIOBJ, RGBQUAD, SRCCOPY,
        };
        use windows::Win32::UI::WindowsAndMessaging::GetDesktopWindow;

        unsafe {
            // 获取桌面窗口的DC
            let desktop_dc = GetDC(Some(GetDesktopWindow()));
            if desktop_dc.is_invalid() {
                return Err("Failed to get desktop DC".to_string());
            }

            // 创建兼容的DC
            let mem_dc = CreateCompatibleDC(Some(desktop_dc));
            if mem_dc.is_invalid() {
                ReleaseDC(Some(GetDesktopWindow()), desktop_dc);
                return Err("Failed to create compatible DC".to_string());
            }

            // 创建兼容的位图，只需要1x1像素
            let bitmap = CreateCompatibleBitmap(desktop_dc, 1, 1);
            if bitmap.is_invalid() {
                let _ = DeleteDC(mem_dc);
                ReleaseDC(Some(GetDesktopWindow()), desktop_dc);
                return Err("Failed to create compatible bitmap".to_string());
            }

            // 选择位图到DC
            let old_bitmap = SelectObject(mem_dc, HGDIOBJ(bitmap.0));

            // 复制指定像素到位图
            let result = BitBlt(mem_dc, 0, 0, 1, 1, Some(desktop_dc), x, y, SRCCOPY);

            if result.is_err() {
                SelectObject(mem_dc, old_bitmap);
                let _ = DeleteObject(HGDIOBJ(bitmap.0));
                let _ = DeleteDC(mem_dc);
                ReleaseDC(Some(GetDesktopWindow()), desktop_dc);
                return Err("Failed to copy pixel".to_string());
            }

            // 准备位图信息
            let mut bitmap_info = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: 1,
                    biHeight: -1, // 负值表示自上而下的DIB
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: 0, // BI_RGB is 0
                    biSizeImage: 0,
                    biXPelsPerMeter: 0,
                    biYPelsPerMeter: 0,
                    biClrUsed: 0,
                    biClrImportant: 0,
                },
                bmiColors: [RGBQUAD::default()],
            };

            // 分配内存存储像素数据 (BGRA 格式)
            let mut buffer = [0u8; 4];

            // 获取位图数据
            let result = GetDIBits(
                mem_dc,
                bitmap,
                0,
                1,
                Some(buffer.as_mut_ptr() as *mut core::ffi::c_void),
                &mut bitmap_info,
                DIB_RGB_COLORS,
            );

            // 清理资源
            SelectObject(mem_dc, old_bitmap);
            let _ = DeleteObject(HGDIOBJ(bitmap.0));
            let _ = DeleteDC(mem_dc);
            ReleaseDC(Some(GetDesktopWindow()), desktop_dc);

            if result == 0 {
                return Err("Failed to get pixel data".to_string());
            }

            // BGRA -> RGB
            let r = buffer[2];
            let g = buffer[1];
            let b = buffer[0];

            // 返回RGB值
            Ok(serde_json::json!({
                "r": r,
                "g": g,
                "b": b
            }))
        }
    }
}

// 获取屏幕预览图像
pub fn get_screen_preview(
    x: i32,
    y: i32,
    width: i32,
    height: i32,
) -> Result<serde_json::Value, String> {
    // 此函数逻辑与 capture_screen_area 非常相似，但不隐藏窗口
    {
        use windows::Win32::Graphics::Gdi::{
            BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC,
            GetDIBits, ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, DIB_RGB_COLORS,
            HGDIOBJ, SRCCOPY,
        };
        use windows::Win32::UI::WindowsAndMessaging::GetDesktopWindow;

        unsafe {
            let desktop_dc = GetDC(Some(GetDesktopWindow()));
            if desktop_dc.is_invalid() {
                return Err("Failed to get desktop DC".to_string());
            }

            let mem_dc = CreateCompatibleDC(Some(desktop_dc));
            if mem_dc.is_invalid() {
                ReleaseDC(Some(GetDesktopWindow()), desktop_dc);
                return Err("Failed to create compatible DC".to_string());
            }

            let bitmap = CreateCompatibleBitmap(desktop_dc, width, height);
            if bitmap.is_invalid() {
                let _ = DeleteDC(mem_dc);
                ReleaseDC(Some(GetDesktopWindow()), desktop_dc);
                return Err("Failed to create compatible bitmap".to_string());
            }

            let old_bitmap = SelectObject(mem_dc, HGDIOBJ(bitmap.0));

            BitBlt(mem_dc, 0, 0, width, height, Some(desktop_dc), x, y, SRCCOPY)
                .map_err(|_| "Failed to copy screen content".to_string())?;

            let mut bitmap_info = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: width,
                    biHeight: -height,
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: 0,
                    ..Default::default()
                },
                ..Default::default()
            };

            let buffer_size = (width * height * 4) as usize;
            let mut buffer = vec![0u8; buffer_size];

            GetDIBits(
                mem_dc,
                bitmap,
                0,
                height as u32,
                Some(buffer.as_mut_ptr() as *mut core::ffi::c_void),
                &mut bitmap_info,
                DIB_RGB_COLORS,
            );

            SelectObject(mem_dc, old_bitmap);
            let _ = DeleteObject(HGDIOBJ(bitmap.0));
            let _ = DeleteDC(mem_dc);
            ReleaseDC(Some(GetDesktopWindow()), desktop_dc);

            let mut rgba_buffer = vec![0u8; buffer_size];
            for i in 0..(width * height) as usize {
                rgba_buffer[i * 4] = buffer[i * 4 + 2]; // R
                rgba_buffer[i * 4 + 1] = buffer[i * 4 + 1]; // G
                rgba_buffer[i * 4 + 2] = buffer[i * 4]; // B
                rgba_buffer[i * 4 + 3] = 255; // A
            }

            let img = image::RgbaImage::from_raw(width as u32, height as u32, rgba_buffer)
                .ok_or("Failed to create image from raw data")?;

            let mut png_data = Vec::new();
            img.write_to(
                &mut std::io::Cursor::new(&mut png_data),
                image::ImageFormat::Png,
            )
            .map_err(|e| format!("Failed to encode PNG: {}", e))?;

            let base64_data = general_purpose::STANDARD.encode(&png_data);

            Ok(serde_json::json!({ "image": base64_data }))
        }
    }
}

// 保存截图到文件
pub async fn save_screenshot_to_file(
    app_handle: AppHandle,
    image: String,
) -> Result<String, String> {
    use std::sync::Arc;
    use tokio::task;

    let generation = SCREENSHOT_GENERATION.load(Ordering::Acquire);

    // 提取base64数据
    let base64_data = image.split(',').nth(1).unwrap_or(&image);

    let image_bytes = general_purpose::STANDARD
        .decode(base64_data)
        .map_err(|e| format!("Failed to decode base64 image: {}", e))?;

    // 使用image crate加载图像
    let img = image::load_from_memory(&image_bytes)
        .map_err(|e| format!("Failed to load image from memory: {}", e))?;

    // 获取桌面目录
    let desktop = dirs::desktop_dir().ok_or("Cannot find desktop directory")?;

    // 生成默认文件名（使用当前时间戳）
    let timestamp = chrono::Utc::now().format("%Y%m%d_%H%M%S");
    let default_filename = format!("screenshot_{}.png", timestamp);

    // 将app_handle包装为Arc以便在异步任务中使用
    let app_handle = Arc::new(app_handle);

    // 在单独的任务中显示保存文件对话框，避免阻塞主线程
    let selected_path = task::spawn_blocking({
        let app_handle = Arc::clone(&app_handle);
        let default_filename = default_filename.clone();
        let desktop = desktop.clone();
        move || {
            if SCREENSHOT_GENERATION.load(Ordering::Acquire) != generation {
                return None;
            }
            let mut dialog = app_handle
                .dialog()
                .file()
                .add_filter("PNG Image", &["png"])
                .add_filter("JPEG Image", &["jpg", "jpeg"])
                .add_filter("All Files", &["*"])
                .set_file_name(&default_filename)
                .set_directory(desktop);
            if let Some(window) = app_handle.get_webview_window("screenshot") {
                dialog = dialog.set_parent(&window);
            }
            dialog.blocking_save_file()
        }
    })
    .await
    .map_err(|e| format!("Dialog task failed: {}", e))?;

    if let Some(selected_path) =
        selected_path.filter(|_| SCREENSHOT_GENERATION.load(Ordering::Acquire) == generation)
    {
        let path = selected_path.as_path().ok_or_else(|| {
            let msg = "保存截图失败: 选择的文件路径无效".to_string();
            error!("save_screenshot_to_file: {}", msg);
            msg
        })?;

        // 根据文件扩展名确定格式
        let format = match path.extension().and_then(|s| s.to_str()) {
            Some("jpg") | Some("jpeg") => image::ImageFormat::Jpeg,
            Some("png") => image::ImageFormat::Png,
            _ => image::ImageFormat::Png, // 默认使用PNG
        };

        // 在单独的任务中保存图像，避免阻塞主线程
        let path_clone = path.to_path_buf();
        task::spawn_blocking(move || {
            if matches!(format, image::ImageFormat::Jpeg) {
                img.to_rgb8().save_with_format(&path_clone, format)
            } else {
                img.save_with_format(&path_clone, format)
            }
        })
        .await
        .map_err(|e| format!("Save task failed: {}", e))?
        .map_err(|e| format!("Failed to save image: {}", e))?;

        Ok(format!("截图已保存到: {}", path.display()))
    } else {
        // 用户取消保存，返回特殊错误码让前端区分
        Err("SAVE_CANCELLED".to_string())
    }
}

// 创建贴图窗口命令
pub async fn create_pin_window(
    app_handle: AppHandle,
    mode: Option<String>,
    image_data: String,
    x: i32,
    y: i32,
    width: i32,
    height: i32,
) -> Result<String, String> {
    let mode = match mode.as_deref() {
        Some("ocr") => "ocr".to_string(),
        _ => "pin".to_string(),
    };

    // 生成唯一的窗口标签
    let window_label = format!("pin_{}", uuid::Uuid::new_v4());

    if width <= 0 || height <= 0 {
        return Err("贴图窗口尺寸无效".into());
    }
    register_window_ready_listener(&app_handle, &window_label)?;
    // 存储图片数据到全局静态变量
    {
        let mut data_map = PIN_IMAGE_DATA
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        data_map.insert(
            window_label.clone(),
            PinWindowData {
                mode: mode.clone(),
                image_data,
            },
        );
        info!("图片数据已存储，窗口标签: {}", window_label);
    }

    // The capture client has already expanded and clamped OCR and image bounds.
    let monitor = app_handle
        .monitor_from_point(
            f64::from(x) + f64::from(width) / 2.0,
            f64::from(y) + f64::from(height) / 2.0,
        )
        .ok()
        .flatten();
    let scale = monitor.as_ref().map(|m| m.scale_factor()).unwrap_or(1.0);
    let position = tauri::PhysicalPosition::new(x, y);
    let size = tauri::PhysicalSize::new(width as u32, height as u32);

    let label_clone = window_label.clone();
    let app_handle_clone = app_handle.clone();

    let mode_clone = mode.clone();
    // 在单独的任务中创建窗口，避免阻塞
    let result = tokio::task::spawn_blocking(move || {
        let is_ocr = mode_clone == "ocr";
        let builder = WebviewWindowBuilder::new(
            &app_handle_clone,
            &label_clone,
            WebviewUrl::App("/#/pin".into()),
        )
        .title("贴图")
        .inner_size(size.width as f64 / scale, size.height as f64 / scale)
        .position(position.x as f64 / scale, position.y as f64 / scale)
        .decorations(false)
        .always_on_top(true)
        .resizable(is_ocr)
        .skip_taskbar(!is_ocr)
        .transparent(true)
        .shadow(is_ocr)
        .focused(false)
        .visible(false);
        builder.build()
    })
    .await;

    let clear_pending_data = || {
        reset_window_ready_state(&app_handle, &window_label);
        PIN_IMAGE_DATA
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .remove(&window_label);
    };
    let window = match result {
        Ok(Ok(window)) => window,
        Ok(Err(error)) => {
            clear_pending_data();
            return Err(format!("创建贴图窗口失败: {}", error));
        }
        Err(error) => {
            clear_pending_data();
            return Err(format!("贴图窗口创建任务失败: {}", error));
        }
    };
    if let Err(error) = window
        .set_position(position)
        .and_then(|_| window.set_size(size))
        .map_err(|e| e.to_string())
        .and_then(|_| WindowManager::restore_and_focus(&window))
    {
        clear_pending_data();
        let _ = window.destroy();
        return Err(error);
    }

    // New and older pin clients also pull get_pin_window_data on mount.
    // Look up the compatibility event payload only while its owner is alive.
    let label_for_emit = window_label.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(800)).await;
        if let Ok(Some(data)) = get_pin_window_data(label_for_emit.clone()) {
            let _ = app_handle.emit_to(&label_for_emit, "pin-window-data", data);
        }
    });

    info!("返回窗口标签: {}", window_label);
    Ok(window_label)
}

pub fn get_pin_window_data(label: String) -> Result<Option<PinWindowData>, String> {
    PIN_IMAGE_DATA
        .lock()
        .map(|data_map| data_map.get(&label).cloned())
        .map_err(|e| format!("get_pin_window_data: 图片数据缓存锁定失败: {}", e))
}

// 复制图片到剪贴板（用于贴图窗口）
pub fn copy_image_to_clipboard(app_handle: AppHandle, image_data: String) -> Result<(), String> {
    copy_to_clipboard(app_handle, image_data)
}

// 保存贴图图片
pub async fn save_pin_image(app_handle: AppHandle, image_data: String) -> Result<String, String> {
    save_screenshot_to_file(app_handle, image_data).await
}

// 前端日志转发到后台
#[tauri::command]
pub fn frontend_log(level: String, message: String, data: Option<String>) {
    let log_msg = if let Some(d) = data {
        format!("[Frontend] {} - {}", message, d)
    } else {
        format!("[Frontend] {}", message)
    };

    match level.as_str() {
        "error" => log::error!("{}", log_msg),
        "warn" => log::warn!("{}", log_msg),
        "debug" => log::debug!("{}", log_msg),
        _ => log::info!("{}", log_msg),
    }
}

// 获取所有窗口信息
pub fn get_all_windows() -> Result<Vec<WindowInfo>, String> {
    let mut windows = Vec::new();

    {
        // Windows平台实现
        unsafe {
            // 定义回调函数
            unsafe extern "system" fn enum_windows_callback(hwnd: HWND, lparam: LPARAM) -> BOOL {
                let windows = &mut *(lparam.0 as *mut Vec<WindowInfo>);

                // 多重检查窗口是否应该包含在列表中
                if should_include_window(hwnd) {
                    // 使用 DwmGetWindowAttribute 获取窗口的实际内容区域（排除阴影）
                    let mut rect = RECT::default();
                    let dwm_result = windows::Win32::Graphics::Dwm::DwmGetWindowAttribute(
                        hwnd,
                        windows::Win32::Graphics::Dwm::DWMWINDOWATTRIBUTE(9), // DWMWA_EXTENDED_FRAME_BOUNDS = 9
                        &mut rect as *mut _ as *mut _,
                        std::mem::size_of::<RECT>() as u32,
                    );

                    // 如果 DWM API 失败，回退到 GetWindowRect
                    if dwm_result.is_err() && GetWindowRect(hwnd, &mut rect).is_err() {
                        return BOOL(1); // 继续枚举
                    }

                    // 获取窗口标题
                    let mut title_buffer = [0u16; 256];
                    let title_len = GetWindowTextW(hwnd, &mut title_buffer);
                    let title = String::from_utf16_lossy(&title_buffer[..title_len as usize]);

                    let width = rect.right - rect.left;
                    let height = rect.bottom - rect.top;

                    if !title.is_empty()
                        && rect.right > rect.left
                        && rect.bottom > rect.top
                        && width >= 100
                        && height >= 100
                        && is_valid_window_title(&title)
                    {
                        let z_order = get_window_z_order(hwnd);
                        let is_fullscreen = is_fullscreen_window(hwnd, &rect);

                        windows.push(WindowInfo {
                            x: rect.left,
                            y: rect.top,
                            width,
                            height,
                            title,
                            handle: hwnd.0 as isize,
                            z_order,
                            is_fullscreen,
                            display_order: 0,
                        });
                    }
                }

                BOOL(1) // 继续枚举
            }

            // 辅助函数：获取窗口的Z-order（层级）
            unsafe fn get_window_z_order(hwnd: HWND) -> i32 {
                let mut z_order = 0;
                let mut current_hwnd_result = GetTopWindow(None);

                while let Ok(current_hwnd) = current_hwnd_result {
                    if current_hwnd.0.is_null() {
                        break;
                    }

                    if current_hwnd == hwnd {
                        return z_order;
                    }

                    z_order += 1;
                    current_hwnd_result = GetWindow(current_hwnd, GW_HWNDNEXT);
                }

                // 如果没有找到，返回一个很大的值，表示层级很低
                999999
            }

            unsafe fn should_include_window(hwnd: HWND) -> bool {
                if !IsWindowVisible(hwnd).as_bool() {
                    return false;
                }

                if IsIconic(hwnd).as_bool() {
                    return false;
                }

                let ex_style = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;

                if (ex_style & WS_EX_TOOLWINDOW.0) != 0 {
                    return false;
                }

                if let Ok(parent) = GetParent(hwnd) {
                    if !parent.0.is_null() && (ex_style & WS_EX_APPWINDOW.0) == 0 {
                        return false;
                    }
                }

                if let Ok(owner) = GetWindow(hwnd, GW_OWNER) {
                    if !owner.0.is_null() && (ex_style & WS_EX_APPWINDOW.0) == 0 {
                        return false;
                    }
                }

                let mut class_name_buffer = [0u16; 256];
                let class_name_len = GetClassNameW(hwnd, &mut class_name_buffer);
                let class_name =
                    String::from_utf16_lossy(&class_name_buffer[..class_name_len as usize]);

                !is_system_class(&class_name)
            }

            unsafe fn is_fullscreen_window(hwnd: HWND, rect: &RECT) -> bool {
                use windows::Win32::Graphics::Gdi::{
                    GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST,
                };
                let monitor = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
                let mut info = MONITORINFO {
                    cbSize: std::mem::size_of::<MONITORINFO>() as u32,
                    ..Default::default()
                };
                GetMonitorInfoW(monitor, &mut info).as_bool()
                    && rect.left <= info.rcMonitor.left
                    && rect.top <= info.rcMonitor.top
                    && rect.right >= info.rcMonitor.right
                    && rect.bottom >= info.rcMonitor.bottom
            }

            // 辅助函数：检查是否为系统类名
            fn is_system_class(class_name: &str) -> bool {
                matches!(
                    class_name,
                    "Progman"
                        | "WorkerW"
                        | "Shell_TrayWnd"
                        | "DV2ControlHost"
                        | "MsgrIMEWindowClass"
                        | "SysShadow"
                        | "Button"
                        | "Ghost"
                        | "IME"
                        | "Default IME"
                        | "MSCTFIME UI"
                        | "ApplicationFrameWindow"
                        | "Windows.UI.Core.CoreWindow"
                        | "Shell_SecondaryTrayWnd"
                        | "NotifyIconOverflowWindow"
                        | "NativeHWNDHost"
                        | "HwndWrapper"
                )
            }

            // 辅助函数：检查窗口标题是否有效
            fn is_valid_window_title(title: &str) -> bool {
                // 过滤无关的窗口标题
                !matches!(title,
                    "Program Manager" | "Settings" | "Microsoft Text Input Application" |
                    "Windows Input Experience" | "Microsoft Store" | "Calculator" |
                    "Windows Security" | "" | "Desktop" | "TaskManager" | "msrdc" |
                    "dwm" | "winlogon" | "csrss" | "lsass" | "services" | "smss" |
                    "System" | "Registry" | "Windows Shell Experience Host" |
                    "Desktop Window Manager" | "Window Manager" | "explorer" |
                    "Windows PowerShell" | "Command Prompt" | "Cortana" |
                    "Action Center" | "Volume Control" | "Network Connections" |
                    "Task Manager" | "截图"  // 过滤截图窗口本身
                ) &&
                !title.starts_with("Desktop") &&
                !title.starts_with("NVIDIA") &&
                !title.starts_with("Intel") &&
                !title.starts_with("AMD") &&
                !title.contains("Background Task Host") &&
                !title.contains("Runtime Broker") &&
                !title.contains("Service Host") &&
                !title.contains("Windows Modules Installer") &&
                !title.contains("Desktop Window Manager") &&
                !title.contains("screenshot") &&  // 过滤可能的英文截图标题
                !title.contains("Screenshot") &&
                title.len() > 1 // 至少要有实际内容
            }

            // 枚举所有窗口
            let _ = EnumWindows(
                Some(enum_windows_callback),
                LPARAM(&mut windows as *mut Vec<WindowInfo> as isize),
            );

            // 排序：按Z-order排序（z_order值越小表示层级越高，即最顶层的窗口）
            windows.sort_by_key(|window: &WindowInfo| window.z_order);

            // 保留所有顶层窗口。鼠标命中时会按 Z-order 选择包含该点的最上层窗口，
            // 因此完全被遮挡的窗口不会被误选，而部分可见的低层窗口仍可在露出区域命中。
            for (display_order, window) in windows.iter_mut().enumerate() {
                window.display_order = display_order as i32;
            }
        }
    }

    Ok(windows)
}

fn point_in_rect(x: i32, y: i32, rect: &RECT) -> bool {
    x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom
}

// 从指定顶层窗口的 UI Automation 控件树中查找光标下最深、最精确的控件。
// 截图遮罩本身位于最上层，因此不能直接使用 ElementFromPoint；从目标 HWND
// 向下遍历可以稳定避开截图窗口，并覆盖 Win32、WPF、WinUI 和浏览器可访问控件。
pub fn get_ui_element_at_point(
    window_handle: isize,
    x: i32,
    y: i32,
) -> Result<Option<UiElementInfo>, String> {
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER,
        COINIT_MULTITHREADED,
    };
    use windows::Win32::UI::Accessibility::{
        CUIAutomation, IUIAutomation, IUIAutomationElement, IUIAutomationTreeWalker,
    };

    type UiElementCandidate = (
        IUIAutomationElement,
        RECT,
        Vec<(IUIAutomationElement, RECT)>,
    );

    if window_handle == 0 {
        return Ok(None);
    }

    unsafe fn element_rect(element: &IUIAutomationElement) -> Option<RECT> {
        if element.CurrentIsOffscreen().ok()?.as_bool() {
            return None;
        }
        let rect = element.CurrentBoundingRectangle().ok()?;
        (rect.right > rect.left && rect.bottom > rect.top).then_some(rect)
    }

    unsafe fn deepest_element_at_point(
        walker: &IUIAutomationTreeWalker,
        parent: &IUIAutomationElement,
        x: i32,
        y: i32,
        depth: usize,
        visited: &mut usize,
    ) -> Option<UiElementCandidate> {
        if depth >= 24 || *visited >= 512 {
            return None;
        }

        let mut child = walker.GetFirstChildElement(parent).ok();
        let mut best = None;
        let mut best_area = i64::MAX;

        while let Some(element) = child {
            *visited += 1;
            if let Some(rect) = element_rect(&element) {
                if point_in_rect(x, y, &rect) {
                    let candidate = match deepest_element_at_point(
                        walker,
                        &element,
                        x,
                        y,
                        depth + 1,
                        visited,
                    ) {
                        Some((descendant, descendant_rect, mut ancestors)) => {
                            ancestors.push((element.clone(), rect));
                            (descendant, descendant_rect, ancestors)
                        }
                        None => (element.clone(), rect, Vec::new()),
                    };
                    let candidate_rect = candidate.1;
                    let area = i64::from(candidate_rect.right - candidate_rect.left)
                        * i64::from(candidate_rect.bottom - candidate_rect.top);
                    if area < best_area {
                        best_area = area;
                        best = Some(candidate);
                    }
                }
            }

            if *visited >= 512 {
                break;
            }
            child = walker.GetNextSiblingElement(&element).ok();
        }

        best
    }

    let initialized_here = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED).is_ok() };
    let result = (|| unsafe {
        let automation: IUIAutomation =
            CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER)
                .map_err(|error| format!("初始化 UI Automation 失败: {}", error))?;
        let hwnd = HWND(window_handle as *mut std::ffi::c_void);
        if !IsWindow(Some(hwnd)).as_bool() {
            return Ok(None);
        }

        let root = automation
            .ElementFromHandle(hwnd)
            .map_err(|error| format!("读取目标窗口控件树失败: {}", error))?;
        let root_rect = root
            .CurrentBoundingRectangle()
            .map_err(|error| format!("读取目标窗口边界失败: {}", error))?;
        if !point_in_rect(x, y, &root_rect) {
            return Ok(None);
        }

        let walker = automation
            .ControlViewWalker()
            .map_err(|error| format!("创建控件树遍历器失败: {}", error))?;
        let mut visited = 0;
        let Some((element, rect, ancestor_elements)) =
            deepest_element_at_point(&walker, &root, x, y, 0, &mut visited)
        else {
            return Ok(None);
        };

        let width = rect.right - rect.left;
        let height = rect.bottom - rect.top;
        let root_width = root_rect.right - root_rect.left;
        let root_height = root_rect.bottom - root_rect.top;
        if width < 8
            || height < 8
            || (width >= root_width.saturating_sub(4) && height >= root_height.saturating_sub(4))
        {
            return Ok(None);
        }

        unsafe fn to_element_info(element: &IUIAutomationElement, rect: RECT) -> UiElementInfo {
            UiElementInfo {
                x: rect.left,
                y: rect.top,
                width: rect.right - rect.left,
                height: rect.bottom - rect.top,
                name: element
                    .CurrentName()
                    .map(|value| value.to_string())
                    .unwrap_or_default(),
                control_type: element
                    .CurrentControlType()
                    .map(|value| value.0)
                    .unwrap_or_default(),
                ancestors: Vec::new(),
            }
        }

        let ancestors = ancestor_elements
            .into_iter()
            .filter(|(_, ancestor_rect)| {
                let ancestor_width = ancestor_rect.right - ancestor_rect.left;
                let ancestor_height = ancestor_rect.bottom - ancestor_rect.top;
                ancestor_width >= 8
                    && ancestor_height >= 8
                    && !(ancestor_width >= root_width.saturating_sub(4)
                        && ancestor_height >= root_height.saturating_sub(4))
            })
            .map(|(ancestor, ancestor_rect)| to_element_info(&ancestor, ancestor_rect))
            .collect();

        let mut info = to_element_info(&element, rect);
        info.ancestors = ancestors;
        Ok(Some(info))
    })();

    if initialized_here {
        unsafe { CoUninitialize() };
    }
    result
}

// ==================== 设置向导窗口 ====================

// 创建设置向导窗口
pub fn create_setup_window() {
    let spec = WindowSpec {
        label: "setup",
        url: "/#/setup",
        title: "设置向导",
        width: 720.0,
        height: 540.0,
        resizable: false,
        transparent: true,
        shadow: false,
        always_on_top: false,
        ready_event: Some("setup_ready"),
    };

    let _ = WindowManager::get_or_create_with_behavior(&spec, WindowShowBehavior::AlwaysShow, None);
}

fn spawn_delayed_relaunch() -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|error| error.to_string())?;

    Command::new(exe)
        .args(["--setup-restart", "--setup-restart-delay-ms", "1500"])
        .creation_flags(0x08000000)
        .spawn()
        .map_err(|error| error.to_string())?;

    Ok(())
}

// 关闭设置向导窗口并重启应用
#[tauri::command]
pub fn close_setup_window() {
    let app = match APP.get() {
        Some(app) => app,
        None => return,
    };

    info!("设置完成，正在重启应用...");
    let _ = crate::json_config::set_app_config_value(app, "setup_restart_pending", true);

    match spawn_delayed_relaunch() {
        Ok(_) => {
            info!("设置完成重启进程已启动，退出当前 setup 进程");
            std::process::exit(0);
        }
        Err(error) => {
            error!("延迟重启启动失败，回退到内置重启: {}", error);
            app.restart();
        }
    }
}
