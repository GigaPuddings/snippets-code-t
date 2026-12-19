//! Translate an editable selection without activating another window.
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Listener};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_notification::NotificationExt;
use windows::core::w;
use windows::Win32::{
    Foundation::{HGLOBAL, HWND, LPARAM, WPARAM},
    System::{
        Com::{
            CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER,
            COINIT_MULTITHREADED,
        },
        DataExchange::{
            CloseClipboard, GetClipboardData, GetClipboardOwner, GetClipboardSequenceNumber,
            IsClipboardFormatAvailable, OpenClipboard, RegisterClipboardFormatW,
        },
        Memory::{GlobalLock, GlobalSize, GlobalUnlock},
        Ole::CF_UNICODETEXT,
    },
    UI::{
        Accessibility::{
            CUIAutomation, IUIAutomation, IUIAutomationElement, IUIAutomationTextPattern,
            IUIAutomationTextRange, IUIAutomationValuePattern, UIA_IsReadOnlyAttributeId,
            UIA_TextPatternId, UIA_ValuePatternId,
        },
        Input::KeyboardAndMouse::{
            GetAsyncKeyState, VK_C, VK_CONTROL, VK_LWIN, VK_MENU, VK_RWIN, VK_SHIFT,
        },
        WindowsAndMessaging::{
            GetClassNameW, GetForegroundWindow, GetGUIThreadInfo, GetWindowLongW,
            GetWindowThreadProcessId, SendMessageTimeoutW, ES_PASSWORD, ES_READONLY, GUITHREADINFO,
            GWL_STYLE, SMTO_ABORTIFHUNG,
        },
    },
};

static RUNNING: AtomicBool = AtomicBool::new(false);

type Message = (&'static str, &'static str);
const SELECTION: Message = (
    "未读到选中文字，请在编辑器中选中一段文本后重试",
    "Select a single block of text in your editor and try again.",
);
const PROTECTED: Message = (
    "无法在密码框或只读区域中替换文字",
    "Cannot replace text in a password or read-only field.",
);
const COPY: Message = (
    "无法复制选区，请检查编辑器的复制快捷键和应用权限",
    "Cannot copy the selection. Check the editor's copy shortcut and app permissions.",
);
const OFFLINE: Message = (
    "离线模型仅支持英译中，请先更换默认翻译引擎",
    "The offline model only translates English to Chinese. Choose another default engine.",
);
const TRANSLATION: Message = (
    "默认翻译引擎未返回有效译文，已保留原文",
    "The default engine returned no usable translation. The original text was kept.",
);
const CHANGED: Message = (
    "窗口或选区已变化，已取消替换",
    "The window or selection changed. Replacement cancelled.",
);
const PASTE: Message = (
    "无法粘贴译文，请检查输入框和应用权限",
    "Could not paste. Check the field and app permissions.",
);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Direction {
    ChineseToEnglish,
    EnglishToChinese,
}

impl Direction {
    pub(crate) fn from_action(name: &str) -> Option<Self> {
        match name {
            "selection_translate_replace" => Some(Self::ChineseToEnglish),
            "selection_translate_replace_zh" => Some(Self::EnglishToChinese),
            _ => None,
        }
    }

    fn languages(self, source: &str) -> Result<(&'static str, &'static str), Message> {
        if source.trim().is_empty() {
            return Err(SELECTION);
        }
        match self {
            Self::ChineseToEnglish if has_chinese(source) => Ok(("zh", "en")),
            Self::EnglishToChinese if source.contains(|c: char| c.is_ascii_alphabetic()) => {
                Ok(("en", "zh"))
            }
            Self::ChineseToEnglish => {
                Err(("请选中要翻译的中文", "Select Chinese text to translate."))
            }
            Self::EnglishToChinese => {
                Err(("请选中要翻译的英文", "Select English text to translate."))
            }
        }
    }
}

pub(crate) fn start(direction: Direction) {
    let Some(app) = crate::APP.get().cloned() else {
        return;
    };
    if RUNNING.swap(true, Ordering::AcqRel) {
        return;
    }
    let target = Target::current();
    // Keep UI Automation objects on one worker. Do not wait for COM, key release
    // or network I/O in the global shortcut handler.
    tauri::async_runtime::spawn_blocking(move || {
        let initialized = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED).is_ok() };
        let result = replace(&app, target, direction);
        if initialized {
            unsafe { CoUninitialize() };
        }
        RUNNING.store(false, Ordering::Release);
        if let Err((zh, en)) = result {
            log::warn!("[划词翻译并替换] {direction:?} {zh}");
            let english = crate::config::get_language_internal(&app) == "en-US";
            let _ = app
                .notification()
                .builder()
                .title(if english {
                    "Translate and Replace"
                } else {
                    "划词翻译并替换"
                })
                .body(if english { en } else { zh })
                .show();
        }
    });
}

struct Selection {
    element: IUIAutomationElement,
    range: SelectedRange,
    text: String,
}

enum SelectedRange {
    Automation(IUIAutomationTextRange),
    Edit(HWND, usize),
    Clipboard {
        position: Option<String>,
        sequence: u32,
    },
}

impl SelectedRange {
    fn matches(&self, current: &Self) -> bool {
        match (self, current) {
            (Self::Automation(previous), Self::Automation(next)) => {
                unsafe { previous.Compare(next) }.is_ok_and(|v| v.as_bool())
            }
            (Self::Edit(old, a), Self::Edit(new, b)) => old == new && a == b,
            (Self::Clipboard { position: a, .. }, Self::Clipboard { position: b, .. }) => a == b,
            _ => false,
        }
    }
}

// Standard Win32 EDIT controls can expose only ValuePattern. Use their native
// UTF-16 offsets, and never infer a selection from clipboard contents.
fn edit_selection(element: IUIAutomationElement, hwnd: HWND) -> Option<Selection> {
    const EM_GETSEL: u32 = 0x00B0;
    unsafe {
        if GetWindowLongW(hwnd, GWL_STYLE) & (ES_PASSWORD | ES_READONLY) != 0 {
            return None;
        }
        let pattern: IUIAutomationValuePattern =
            element.GetCurrentPatternAs(UIA_ValuePatternId).ok()?;
        if pattern.CurrentIsReadOnly().ok()?.as_bool() {
            return None;
        }
        let mut offsets = 0;
        if SendMessageTimeoutW(
            hwnd,
            EM_GETSEL,
            WPARAM(0),
            LPARAM(0),
            SMTO_ABORTIFHUNG,
            300,
            Some(&mut offsets),
        )
        .0 == 0
        {
            return None;
        }
        // The packed result is -1 if either position exceeds the 16-bit limit.
        let start = offsets & 0xffff;
        let end = (offsets >> 16) & 0xffff;
        if start >= end {
            return None;
        }
        let value = pattern.CurrentValue().ok()?;
        let text = String::from_utf16(value.get(start..end)?).ok()?;
        Some(Selection {
            element,
            range: SelectedRange::Edit(hwnd, offsets),
            text,
        })
    }
}

fn replace_edit_selection(hwnd: HWND, translated: &str) -> Result<(), Message> {
    const EM_REPLACESEL: u32 = 0x00C2;
    let text: Vec<u16> = translated.encode_utf16().chain([0]).collect();
    // TRUE makes the operation undoable. The target is the verified EDIT
    // control, so this path does not need the clipboard or synthetic keys.
    let sent = unsafe {
        SendMessageTimeoutW(
            hwnd,
            EM_REPLACESEL,
            WPARAM(1),
            LPARAM(text.as_ptr() as isize),
            SMTO_ABORTIFHUNG,
            500,
            None,
        )
    };
    if sent.0 == 0 {
        Err(PASTE)
    } else {
        Ok(())
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
struct Target {
    window: isize,
    focus: isize,
}

impl Target {
    fn current() -> Self {
        let mut info = GUITHREADINFO {
            cbSize: std::mem::size_of::<GUITHREADINFO>() as u32,
            ..Default::default()
        };
        unsafe {
            let _ = GetGUIThreadInfo(0, &mut info);
            Self {
                window: GetForegroundWindow().0 as isize,
                focus: info.hwndFocus.0 as isize,
            }
        }
    }

    fn hwnd(self) -> HWND {
        HWND(self.window as _)
    }

    fn check(self) -> Result<(), Message> {
        if self.window == 0 || self != Self::current() || !modifiers_released() {
            return Err(CHANGED);
        }
        Ok(())
    }

    fn wait_for_release(self) -> Result<(), Message> {
        for _ in 0..75 {
            if modifiers_released() {
                break;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        self.check()
    }
}

fn process_id(hwnd: HWND) -> u32 {
    let mut pid = 0;
    unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
    pid
}

// Called only while the clipboard is open. Both Unicode text and Chromium's
// custom MIME data are HGLOBAL blocks. The latter has embedded NULs.
fn clipboard_utf16(format: u32) -> Option<Vec<u16>> {
    unsafe {
        let data = HGLOBAL(GetClipboardData(format).ok()?.0);
        let size = GlobalSize(data);
        if !(2..=4 * 1024 * 1024).contains(&size) {
            return None;
        }
        let ptr = GlobalLock(data).cast::<u16>();
        if ptr.is_null() {
            return None;
        }
        let words = std::slice::from_raw_parts(ptr, size / 2).to_vec();
        let _ = GlobalUnlock(data);
        Some(words)
    }
}

fn validate_copy(text: &str, metadata: &str, line_copy: bool) -> Result<bool, Message> {
    let vscode = metadata.contains("vscode-editor-data");
    // VS Code copies the entire line on Ctrl+C with a collapsed cursor. The
    // explicit flag also distinguishes a genuine selection ending in a newline.
    if line_copy
        || text.trim().is_empty()
        || (vscode
            && (!metadata.contains(r#""isFromEmptySelection":false"#)
                || metadata.contains(r#""multicursorText":["#)
                || metadata.contains(r#""isBlock":true"#)))
        || (!vscode && text.ends_with('\n') && text.lines().count() == 1)
    {
        return Err(SELECTION);
    }
    Ok(vscode)
}

fn read_copy(target: Target) -> Result<(String, bool), Message> {
    unsafe {
        if let Ok(owner) = GetClipboardOwner() {
            if process_id(owner) != process_id(target.hwnd()) {
                return Err(CHANGED);
            }
        }
        let line_copy = [
            w!("MSDEVLineSelect"),
            w!("VisualStudioEditorOperationsLineCutCopyClipboardTag"),
        ]
        .iter()
        .any(|format| IsClipboardFormatAvailable(RegisterClipboardFormatW(*format)).is_ok());
        let words = clipboard_utf16(CF_UNICODETEXT.0.into()).ok_or(SELECTION)?;
        let end = words.iter().position(|&v| v == 0).ok_or(SELECTION)?;
        let text = String::from_utf16(&words[..end]).map_err(|_| SELECTION)?;
        let custom = RegisterClipboardFormatW(w!("Chromium Web Custom MIME Data Format"));
        let metadata = clipboard_utf16(custom)
            .map(|data| String::from_utf16_lossy(&data))
            .unwrap_or_default();
        let vscode = validate_copy(&text, &metadata, line_copy)?;
        Ok((text, vscode))
    }
}

fn copy_selection(target: Target) -> Result<(String, bool, u32), Message> {
    target.check()?;
    // Never send Ctrl+C to a terminal, where it could interrupt a process.
    let mut class = [0u16; 128];
    let len = unsafe { GetClassNameW(target.hwnd(), &mut class) };
    if matches!(
        String::from_utf16_lossy(&class[..len as usize]).as_str(),
        "ConsoleWindowClass" | "CASCADIA_HOSTING_WINDOW_CLASS" | "mintty"
    ) {
        return Err(PROTECTED);
    }
    let before = unsafe { GetClipboardSequenceNumber() };
    if !crate::window::send_ctrl_key(VK_C) {
        return Err(COPY);
    }
    // Ctrl+C is asynchronous. Never treat old clipboard text as a selection.
    for _ in 0..60 {
        std::thread::sleep(Duration::from_millis(10));
        target.check()?;
        unsafe {
            if GetClipboardSequenceNumber() != before && OpenClipboard(None).is_ok() {
                let result = read_copy(target)
                    .map(|(text, vscode)| (text, vscode, GetClipboardSequenceNumber()));
                let _ = CloseClipboard();
                return result;
            }
        }
    }
    Err(COPY)
}

// In VS Code the focused UIA element can be the whole workbench. When
// available, include the editor position in the identity of the selection.
fn editor_position(automation: &IUIAutomation, target: Target) -> Option<String> {
    use windows::Win32::{
        System::Variant::VARIANT,
        UI::Accessibility::{TreeScope_Descendants, UIA_AutomationIdPropertyId},
    };
    unsafe {
        let condition = automation
            .CreatePropertyCondition(
                UIA_AutomationIdPropertyId,
                &VARIANT::from("status.editor.selection"),
            )
            .ok()?;
        let editor = automation.ElementFromHandle(target.hwnd()).ok()?;
        Some(
            editor
                .FindFirst(TreeScope_Descendants, &condition)
                .ok()?
                .CurrentName()
                .ok()?
                .to_string(),
        )
    }
}

fn selection(automation: &IUIAutomation, target: Target) -> Result<Selection, Message> {
    let element = unsafe { automation.GetFocusedElement() }.map_err(|_| SELECTION)?;
    let mut read_only = false;
    unsafe {
        if element.CurrentIsPassword().is_ok_and(|v| v.as_bool())
            || element.CurrentIsEnabled().is_ok_and(|v| !v.as_bool())
        {
            return Err(PROTECTED);
        }
        if element
            .CurrentClassName()
            .is_ok_and(|v| v.to_string().eq_ignore_ascii_case("Edit"))
        {
            if let Ok(hwnd) = element.CurrentNativeWindowHandle() {
                if !hwnd.0.is_null() {
                    return edit_selection(element, hwnd).ok_or(SELECTION);
                }
            }
        }
        let value_read_only = element
            .GetCurrentPatternAs::<IUIAutomationValuePattern>(UIA_ValuePatternId)
            .ok()
            .and_then(|v| v.CurrentIsReadOnly().ok())
            .map(|v| v.as_bool());
        if value_read_only == Some(true) {
            return Err(PROTECTED);
        }
        if let Ok(ranges) = element
            .GetCurrentPatternAs::<IUIAutomationTextPattern>(UIA_TextPatternId)
            .and_then(|pattern| pattern.GetSelection())
        {
            if ranges.Length().unwrap_or(0) > 1 {
                return Err(SELECTION);
            }
            if let Ok(range) = ranges.GetElement(0) {
                let range_read_only = range
                    .GetAttributeValue(UIA_IsReadOnlyAttributeId)
                    .ok()
                    .and_then(|value| bool::try_from(&value).ok())
                    .or(value_read_only);
                read_only = range_read_only == Some(true);
                if range_read_only == Some(false) {
                    if let Ok(text) = range.GetText(-1) {
                        if !text.is_empty() {
                            return Ok(Selection {
                                element,
                                range: SelectedRange::Automation(range),
                                text: text.to_string(),
                            });
                        }
                    }
                }
            }
        }
    }
    let (text, vscode, sequence) = copy_selection(target)?;
    // A read-only outer Chromium document can host a writable Monaco editor.
    if read_only && !vscode {
        return Err(PROTECTED);
    }
    let position = if vscode {
        editor_position(automation, target)
    } else {
        None
    };
    log::info!(
        "[划词翻译并替换] 使用复制读取，编辑器选区标记={vscode}，位置可用={}",
        position.is_some()
    );
    Ok(Selection {
        element,
        range: SelectedRange::Clipboard { position, sequence },
        text,
    })
}

fn has_chinese(text: &str) -> bool {
    text.chars().any(|c| matches!(c, '\u{3400}'..='\u{4dbf}' | '\u{4e00}'..='\u{9fff}' | '\u{20000}'..='\u{2fa1f}'))
}

fn replacement_text(source: &str, translated: &str) -> Option<String> {
    let translated = translated.trim();
    if source.trim().is_empty() || translated.is_empty() || translated == source.trim() {
        return None;
    }
    let leading = &source[..source.len() - source.trim_start().len()];
    let trailing = &source[source.trim_end().len()..];
    Some(format!("{leading}{translated}{trailing}"))
}

fn modifiers_released() -> bool {
    [VK_CONTROL, VK_MENU, VK_SHIFT, VK_LWIN, VK_RWIN]
        .iter()
        .all(|key| unsafe { GetAsyncKeyState(i32::from(key.0)) >= 0 })
}

fn offline_translation(app: &AppHandle, text: &str) -> Result<String, Message> {
    const UNAVAILABLE: Message = (
        "离线翻译不可用，请检查翻译配置中的离线模型",
        "Check the offline model in Translation settings.",
    );
    if !crate::config::get_offline_model_activated(app.clone()) {
        return Err(UNAVAILABLE);
    }
    // The offline model lives in the translation webview. Load it without
    // showing the window, changing the visible query or calling online engines.
    let spec = super::translate_window_spec();
    let (ready_tx, ready_rx) = std::sync::mpsc::channel();
    let ready_listener = app.listen("translate_ready", move |_| {
        let _ = ready_tx.send(());
    });
    let window = crate::window::build_window(spec.label, spec.url, spec.to_window_config());
    let ready = window.as_ref().is_ok_and(|window| {
        crate::window::WindowManager::is_ready(window)
            || ready_rx.recv_timeout(Duration::from_secs(10)).is_ok()
    });
    app.unlisten(ready_listener);
    if !ready || !super::require_translation_plugin(app, "offline-selection-translate") {
        return Err(UNAVAILABLE);
    }
    let id = uuid::Uuid::new_v4().to_string();
    let (tx, rx) = std::sync::mpsc::channel();
    let reply = app.listen(format!("offline-replace-{id}"), move |event| {
        if let Ok(text) = serde_json::from_str::<String>(event.payload()) {
            let _ = tx.send(text);
        }
    });
    let result = app
        .emit_to(
            spec.label,
            "offline-selection-translate",
            serde_json::json!({ "id": id, "text": text }),
        )
        .map_err(|_| UNAVAILABLE)
        .and_then(|_| {
            rx.recv_timeout(Duration::from_secs(60))
                .map_err(|_| UNAVAILABLE)
        });
    app.unlisten(reply);
    result
}

fn replace(app: &AppHandle, target: Target, direction: Direction) -> Result<(), Message> {
    if !super::require_translation_plugin(app, "selection_translate_replace") {
        return Ok(());
    }
    let engine = crate::config::get_translation_engine(app.clone());
    if engine == "offline" && direction == Direction::ChineseToEnglish {
        return Err(OFFLINE);
    }
    target.wait_for_release()?;
    let automation: IUIAutomation =
        unsafe { CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER) }
            .map_err(|_| SELECTION)?;
    let original = selection(&automation, target)?;
    let (from, to) = direction.languages(&original.text)?;
    target.check()?;
    log::info!("[划词翻译并替换] {direction:?} 引擎={engine}");
    let source = original.text.trim();
    let result = if engine == "offline" {
        offline_translation(app, source)?
    } else {
        tauri::async_runtime::block_on(super::translate_text(
            app.clone(),
            source.to_string(),
            from.into(),
            to.into(),
            engine,
        ))
        .map_err(|_| TRANSLATION)?
    };
    let translated = replacement_text(&original.text, &result).ok_or(TRANSLATION)?;

    target.wait_for_release()?;
    if !super::require_translation_plugin(app, "selection_translate_replace") {
        return Err(CHANGED);
    }
    // Avoid a second Ctrl+C if the user has moved the caret, copied something
    // else, or focused another control while the translation was in flight.
    if let SelectedRange::Clipboard { position, sequence } = &original.range {
        let focused = unsafe { automation.GetFocusedElement() }.map_err(|_| CHANGED)?;
        if !unsafe { automation.CompareElements(&original.element, &focused) }
            .is_ok_and(|v| v.as_bool())
            || (position.is_some() && &editor_position(&automation, target) != position)
            || unsafe { GetClipboardSequenceNumber() } != *sequence
        {
            return Err(CHANGED);
        }
    }
    let current = selection(&automation, target).map_err(|_| CHANGED)?;
    if current.text != original.text
        || !unsafe { automation.CompareElements(&original.element, &current.element) }
            .is_ok_and(|v| v.as_bool())
        || !original.range.matches(&current.range)
    {
        return Err(CHANGED);
    }
    target.check()?;
    if let SelectedRange::Edit(hwnd, _) = current.range {
        return replace_edit_selection(hwnd, &translated);
    }
    if let SelectedRange::Clipboard { sequence, .. } = current.range {
        if unsafe { GetClipboardSequenceNumber() } != sequence {
            return Err(CHANGED);
        }
    }
    app.clipboard().write_text(translated).map_err(|_| PASTE)?;
    target.check()?;
    if !crate::window::send_ctrl_v() {
        return Err(PASTE);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn independent_shortcuts_preserve_legacy_direction() {
        let forward = Direction::from_action("selection_translate_replace").unwrap();
        let reverse = Direction::from_action("selection_translate_replace_zh").unwrap();
        assert_eq!(forward.languages("请打开 README.md"), Ok(("zh", "en")));
        assert_eq!(reverse.languages("save file"), Ok(("en", "zh")));
        assert!(Direction::from_action("selection_translate").is_none());
        assert!(forward.languages("English only.").is_err());
        assert!(reverse.languages("保存文件").is_err());
        assert!(reverse.languages("1234").is_err());
        assert_eq!(forward.languages("  \r\n"), Err(SELECTION));
    }

    #[test]
    fn reject_implicit_line_and_multi_cursor_copies() {
        let selected = r#"vscode-editor-data{"isFromEmptySelection":false,"multicursorText":null}"#;
        let empty = r#"vscode-editor-data{"isFromEmptySelection":true}"#;
        let multi =
            r#"vscode-editor-data{"isFromEmptySelection":false,"multicursorText":["a","b"]}"#;
        assert_eq!(validate_copy("保存文件\r\n", selected, false), Ok(true));
        assert_eq!(validate_copy("保存文件", empty, false), Err(SELECTION));
        assert_eq!(validate_copy("a\nb", multi, false), Err(SELECTION));
        assert_eq!(validate_copy("save file", "", true), Err(SELECTION));
        assert_eq!(validate_copy("save file\r\n", "", false), Err(SELECTION));
        assert_eq!(validate_copy("save file", "", false), Ok(false));
    }

    #[test]
    fn same_text_at_another_editor_position_is_not_the_same_selection() {
        let at = |pos: &str| SelectedRange::Clipboard {
            position: Some(pos.into()),
            sequence: 1,
        };
        assert!(at("Ln 1, Col 5").matches(&at("Ln 1, Col 5")));
        assert!(!at("Ln 1, Col 5").matches(&at("Ln 2, Col 5")));
    }

    #[test]
    fn preserve_selection_boundaries_and_reject_empty_or_unchanged_results() {
        assert_eq!(
            replacement_text("  你好！\r\n", " Hello! "),
            Some("  Hello!\r\n".into())
        );
        assert_eq!(replacement_text("你好", " "), None);
        assert_eq!(replacement_text("你好", "你好"), None);
    }
}
