use crate::app_config;
use crate::config::parse_hotkey;
use crate::json_config;
use crate::window::{hotkey_config, hotkey_search_wrapper};
use crate::APP;
use log::{info, warn};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::AppHandle;
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Shortcut, ShortcutState};

static RETURN_TAB_REQUESTED: AtomicBool = AtomicBool::new(false);
static RETURN_TAB_REGISTERED: AtomicBool = AtomicBool::new(false);

/// Tab belongs to the webview while search is focused. Never replace a shortcut
/// the user already registered, or unregister one that superseded ours.
pub(crate) fn request_search_return_tab(enabled: bool) {
    if RETURN_TAB_REQUESTED.swap(enabled, Ordering::AcqRel) == enabled {
        return;
    }

    // The shortcut plugin holds its handlers lock during dispatch. Reconcile on
    // a later main-loop turn, using the latest focus state for rapid transitions.
    tauri::async_runtime::spawn(async {
        let Some(app) = APP.get() else { return };
        let _ = app.run_on_main_thread(move || {
            let manager = app.global_shortcut();
            let tab = Shortcut::new(None, Code::Tab);
            if !RETURN_TAB_REQUESTED.load(Ordering::Acquire) {
                if RETURN_TAB_REGISTERED.swap(false, Ordering::AcqRel) {
                    if let Err(error) = manager.unregister(tab) {
                        RETURN_TAB_REGISTERED.store(true, Ordering::Release);
                        warn!("释放搜索返回键失败: {error}");
                    }
                }
            } else if !manager.is_registered(tab) {
                match manager.on_shortcut(tab, |_, _, event| {
                    if event.state == ShortcutState::Pressed
                        && RETURN_TAB_REQUESTED.load(Ordering::Acquire)
                    {
                        tauri::async_runtime::spawn(async {
                            crate::window::return_to_search();
                        });
                    }
                }) {
                    Ok(()) => RETURN_TAB_REGISTERED.store(true, Ordering::Release),
                    Err(error) => warn!("无法临时注册搜索返回键: {error}"),
                }
            }
        });
    });
}

struct HotkeySpec {
    name: &'static str,
    handler: fn(),
}

const HOTKEY_SPECS: &[HotkeySpec] = &[
    HotkeySpec {
        name: "search",
        handler: hotkey_search_wrapper,
    },
    HotkeySpec {
        name: "config",
        handler: hotkey_config,
    },
];

type ShortcutList = (
    String,
    String,
    String,
    String,
    String,
    String,
    String,
    String,
);

fn hotkey_spec(name: &str) -> Option<&'static HotkeySpec> {
    HOTKEY_SPECS.iter().find(|spec| spec.name == name)
}

fn configured_hotkey(app_handle: &AppHandle, name: &str, key: &str) -> String {
    if key.is_empty() {
        let field_name = format!("{}_hotkey", name);
        json_config::get_app_config_value::<String>(app_handle, &field_name).unwrap_or_default()
    } else {
        key.to_string()
    }
}

// 注册单个快捷键的核心函数（使用 app.json 存储）
fn register<F>(_app_handle: &AppHandle, name: &str, handler: F, key: &str) -> Result<(), String>
where
    F: Fn() + Send + Sync + 'static,
{
    let hotkey = configured_hotkey(_app_handle, name, key);

    // 获取应用句柄
    let app = match APP.get() {
        Some(app) => app,
        None => return Err("应用未初始化".to_string()),
    };

    if !hotkey.is_empty() {
        // info!("{}：窗口尝试注册快捷键：{}", name, hotkey);

        // 解析快捷键字符串
        let (modifiers, code) = parse_hotkey(&hotkey)?;

        // 创建快捷键（modifiers 已经是 Option<Modifiers>）
        let shortcut = Shortcut::new(modifiers, code);

        // 获取快捷键管理器
        let manager = app.global_shortcut();

        if manager.is_registered(shortcut) {
            info!(
                "[Hotkey] {} shortcut {} already registered, rebind to current handler",
                name, hotkey
            );
            manager
                .unregister(shortcut)
                .map_err(|e| format!("快捷键 '{}' 重新注册前取消失败: {}", hotkey, e))?;
        }

        if shortcut == Shortcut::new(None, Code::Tab) {
            RETURN_TAB_REGISTERED.store(false, Ordering::Release);
        }

        // 注册新的快捷键
        // on_shortcut 会自动检测冲突（包括本应用内和系统级冲突）
        let name_for_handler = name.to_string();
        match manager.on_shortcut(shortcut, move |_app_handle, _hotkey, event| {
            if event.state == ShortcutState::Pressed {
                info!("[Hotkey] {} triggered", name_for_handler);
                handler();
            }
        }) {
            Ok(_) => {
                info!("[Hotkey] {} shortcut {} registered", name, hotkey);
            }
            Err(e) => {
                warn!("快捷键 {} 注册失败: {}", hotkey, e);
                return Err(format!(
                    "快捷键 '{}' 注册失败，可能与本应用、系统或其他应用冲突: {}",
                    hotkey, e
                ));
            }
        }
    }
    Ok(())
}

fn register_plugin_hotkey(app_handle: &AppHandle, name: &str, key: &str) -> Result<(), String> {
    let Some(plugin_id) =
        app_config::enabled_plugin_for_capability_item(app_handle, "hotkeys", name)
    else {
        info!(
            "[Hotkey] skip register {} because no enabled plugin declares it",
            name
        );
        return Ok(());
    };

    // Only the translation plugin's physical shortcut can write into another
    // application. Do not expose this action via show_hide_window_command.
    use crate::plugins::translation::replace;
    if let Some(direction) = replace::Direction::from_action(name) {
        if plugin_id != "translation" {
            return Err("划词替换仅限翻译插件使用".into());
        }
        return register(app_handle, name, move || replace::start(direction), key);
    }

    let action_label = name.to_string();
    register(
        app_handle,
        name,
        move || {
            let label = action_label.clone();
            tauri::async_runtime::spawn(async move {
                if let Err(error) = crate::window::show_hide_window_command(&label, None).await {
                    warn!("[Hotkey] plugin action {} failed: {}", label, error);
                }
            });
        },
        key,
    )?;
    info!("[Hotkey] {} registered for plugin '{}'", name, plugin_id);
    Ok(())
}

fn unregister_configured_shortcut(app_handle: &AppHandle, name: &str) -> Result<(), String> {
    let hotkey = configured_hotkey(app_handle, name, "");
    if hotkey.is_empty() {
        return Ok(());
    }

    let (modifiers, code) = parse_hotkey(&hotkey)?;
    let shortcut = Shortcut::new(modifiers, code);
    let manager = app_handle.global_shortcut();
    if !manager.is_registered(shortcut) {
        info!("[Hotkey] {} shortcut {} already unregistered", name, hotkey);
        return Ok(());
    }

    manager
        .unregister(shortcut)
        .map_err(|e| format!("快捷键 '{}' 取消注册失败: {}", hotkey, e))?;
    info!("[Hotkey] {} shortcut {} unregistered", name, hotkey);
    Ok(())
}

pub fn refresh_plugin_shortcuts(
    app_handle: &AppHandle,
    plugin_id: &str,
    enabled: bool,
) -> Result<(), String> {
    for action in app_config::installed_plugin_capability_actions(app_handle, "hotkeys", false)
        .into_iter()
        .filter(|action| action.plugin_id == plugin_id)
    {
        if enabled {
            register_plugin_hotkey(app_handle, &action.item_id, "")?;
        } else {
            unregister_configured_shortcut(app_handle, &action.item_id)?;
        }
    }
    Ok(())
}

pub fn register_shortcut(shortcut: &str) -> Result<(), String> {
    let app_handle = match APP.get() {
        Some(app) => app,
        None => return Err("应用未初始化".to_string()),
    };

    if shortcut == "all" {
        for spec in HOTKEY_SPECS {
            register(app_handle, spec.name, spec.handler, "")?;
        }
        for action in app_config::installed_plugin_capability_actions(app_handle, "hotkeys", true) {
            register_plugin_hotkey(app_handle, &action.item_id, "")?;
        }
    } else if let Some(spec) = hotkey_spec(shortcut) {
        register(app_handle, spec.name, spec.handler, "")?;
    } else {
        register_plugin_hotkey(app_handle, shortcut, "")?;
    }

    Ok(())
}

/// 重新注册同步导入后的快捷键。
///
/// 同步配置可能同时变更多个动作；逐个覆盖会让旧组合键继续注册。
/// 因此先清理当前应用持有的全局快捷键，再逐项注册，并将不兼容项
/// 作为警告返回，避免单个系统冲突阻断其余配置导入。
pub fn refresh_imported_shortcuts(
    app_handle: &AppHandle,
    _changed_actions: &[String],
) -> Vec<String> {
    let mut warnings = Vec::new();
    if let Err(error) = app_handle.global_shortcut().unregister_all() {
        warnings.push(format!("清理旧快捷键失败: {}", error));
    }

    RETURN_TAB_REGISTERED.store(false, Ordering::Release);
    for spec in HOTKEY_SPECS {
        if let Err(error) = register(app_handle, spec.name, spec.handler, "") {
            warnings.push(format!(
                "快捷键 '{}' 在当前设备不可用: {}",
                spec.name, error
            ));
        }
    }
    for action in app_config::installed_plugin_capability_actions(app_handle, "hotkeys", true) {
        if let Err(error) = register_plugin_hotkey(app_handle, &action.item_id, "") {
            warnings.push(format!(
                "插件快捷键 '{}' 在当前设备不可用: {}",
                action.item_id, error
            ));
        }
    }

    warnings
}

#[tauri::command]
pub fn register_shortcut_by_frontend(
    app_handle: AppHandle,
    name: &str,
    shortcut: &str,
) -> Result<(), String> {
    if !shortcut.is_empty()
        && hotkey_spec(name).is_none()
        && app_config::enabled_plugin_for_capability_item(&app_handle, "hotkeys", name).is_none()
    {
        return Err(format!("没有已启用插件声明快捷键 '{}'", name));
    }

    // 保存快捷键到 app.json
    let field_name = format!("{}_hotkey", name);
    log::info!("🔑 注册快捷键: {} = {} (保存到 app.json)", name, shortcut);
    json_config::set_app_config_value(&app_handle, &field_name, shortcut)?;

    if let Some(spec) = hotkey_spec(name) {
        register(&app_handle, spec.name, spec.handler, shortcut)?;
    } else {
        register_plugin_hotkey(&app_handle, name, shortcut)?;
    }

    crate::sync_data::materialize_local_config_change_best_effort(&app_handle, "快捷键设置");

    Ok(())
}

#[tauri::command]
pub fn get_shortcuts(app_handle: AppHandle) -> Result<ShortcutList, String> {
    // 从 app.json 读取所有快捷键配置（静默读取，不输出日志）
    let search_hotkey = json_config::get_app_config_value::<String>(&app_handle, "search_hotkey")
        .unwrap_or_default();
    let config_hotkey = json_config::get_app_config_value::<String>(&app_handle, "config_hotkey")
        .unwrap_or_default();
    let translate_hotkey =
        json_config::get_app_config_value::<String>(&app_handle, "translate_hotkey")
            .unwrap_or_default();
    let selection_translate_hotkey =
        json_config::get_app_config_value::<String>(&app_handle, "selection_translate_hotkey")
            .unwrap_or_default();
    let screenshot_hotkey =
        json_config::get_app_config_value::<String>(&app_handle, "screenshot_hotkey")
            .unwrap_or_default();
    let screen_recorder_hotkey =
        json_config::get_app_config_value::<String>(&app_handle, "screen_recorder_hotkey")
            .unwrap_or_default();
    let dark_mode_hotkey =
        json_config::get_app_config_value::<String>(&app_handle, "dark_mode_hotkey")
            .unwrap_or_default();
    let wallpaper_switcher_hotkey =
        json_config::get_app_config_value::<String>(&app_handle, "wallpaper_switcher_hotkey")
            .unwrap_or_default();

    Ok((
        search_hotkey,
        config_hotkey,
        translate_hotkey,
        selection_translate_hotkey,
        screenshot_hotkey,
        screen_recorder_hotkey,
        dark_mode_hotkey,
        wallpaper_switcher_hotkey,
    ))
}

#[tauri::command]
pub fn get_hotkey_config_map(app_handle: AppHandle) -> Result<HashMap<String, String>, String> {
    let mut values = HashMap::new();
    for spec in HOTKEY_SPECS {
        values.insert(
            spec.name.to_string(),
            json_config::get_app_config_value::<String>(
                &app_handle,
                &format!("{}_hotkey", spec.name),
            )
            .unwrap_or_default(),
        );
    }

    for action in app_config::installed_plugin_capability_actions(&app_handle, "hotkeys", false) {
        values.entry(action.item_id.clone()).or_insert_with(|| {
            json_config::get_app_config_value::<String>(
                &app_handle,
                &format!("{}_hotkey", action.item_id),
            )
            .unwrap_or_default()
        });
    }

    Ok(values)
}
