use std::cell::RefCell;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tokio::sync::oneshot;
use windows::Win32::{
    Foundation::{LPARAM, LRESULT, WPARAM},
    System::{LibraryLoader::GetModuleHandleW, Threading::GetCurrentThreadId},
    UI::{
        Input::KeyboardAndMouse::{
            GetAsyncKeyState, VIRTUAL_KEY, VK_CONTROL, VK_ESCAPE, VK_F4, VK_LWIN, VK_RWIN,
            VK_SPACE, VK_TAB,
        },
        WindowsAndMessaging::{
            CallNextHookEx, GetMessageW, PeekMessageW, PostThreadMessageW, SetWindowsHookExW,
            UnhookWindowsHookEx, HC_ACTION, KBDLLHOOKSTRUCT, LLKHF_ALTDOWN, LLKHF_UP, MSG,
            PM_NOREMOVE, WH_KEYBOARD_LL, WM_QUIT,
        },
    },
};

pub(super) struct ScreenshotKeyboard {
    thread_id: u32,
    active: Arc<AtomicBool>,
}

impl ScreenshotKeyboard {
    pub(super) async fn start() -> Result<(Self, oneshot::Receiver<()>), String> {
        let (started_tx, started_rx) = oneshot::channel();
        let (escape_tx, escape_rx) = oneshot::channel();
        std::thread::Builder::new()
            .name("screenshot-keyboard".into())
            .spawn(move || run_hook(started_tx, escape_tx))
            .map_err(|error| error.to_string())?;
        let keyboard = started_rx
            .await
            .map_err(|_| "截图键盘拦截线程已退出".to_string())??;
        Ok((keyboard, escape_rx))
    }
}

impl Drop for ScreenshotKeyboard {
    fn drop(&mut self) {
        // Stop filtering even if the thread has already stopped pumping messages.
        self.active.store(false, Ordering::Release);
        let _ = unsafe { PostThreadMessageW(self.thread_id, WM_QUIT, WPARAM(0), LPARAM(0)) };
    }
}

thread_local! {
    static HOOK: RefCell<Option<HookState>> = const { RefCell::new(None) };
}

struct HookState {
    active: Arc<AtomicBool>,
    escape: Option<oneshot::Sender<()>>,
    keys: CaptureKeys,
}

fn run_hook(
    started: oneshot::Sender<Result<ScreenshotKeyboard, String>>,
    escape: oneshot::Sender<()>,
) {
    let active = Arc::new(AtomicBool::new(true));
    let mut message = MSG::default();
    // Create the queue before publishing the thread ID for the guard's WM_QUIT.
    let _ = unsafe { PeekMessageW(&mut message, None, 0, 0, PM_NOREMOVE) };
    HOOK.with_borrow_mut(|state| {
        *state = Some(HookState {
            active: Arc::clone(&active),
            escape: Some(escape),
            keys: CaptureKeys {
                suppressed: [false; 256],
            },
        });
    });

    let hook = match unsafe {
        GetModuleHandleW(None).and_then(|module| {
            SetWindowsHookExW(WH_KEYBOARD_LL, Some(keyboard_proc), Some(module.into()), 0)
        })
    } {
        Ok(hook) => hook,
        Err(error) => {
            let _ = started.send(Err(error.to_string()));
            return;
        }
    };

    let keyboard = ScreenshotKeyboard {
        thread_id: unsafe { GetCurrentThreadId() },
        active,
    };
    if started.send(Ok(keyboard)).is_ok() {
        // The thread owns no windows. GetMessage dispatches the sent hook calls.
        while unsafe { GetMessageW(&mut message, None, 0, 0) }.0 > 0 {}
    }
    let _ = unsafe { UnhookWindowsHookEx(hook) };
}

fn key_is_down(key: VIRTUAL_KEY) -> bool {
    unsafe { GetAsyncKeyState(i32::from(key.0)) < 0 }
}

unsafe extern "system" fn keyboard_proc(code: i32, message: WPARAM, data: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 {
        let input = unsafe { &*(data.0 as *const KBDLLHOOKSTRUCT) };
        let suppress = HOOK.with_borrow_mut(|slot| {
            let Some(state) = slot
                .as_mut()
                .filter(|state| state.active.load(Ordering::Acquire))
            else {
                return false;
            };
            let action = state.keys.handle(
                input.vkCode as usize,
                input.flags.contains(LLKHF_UP),
                input.flags.contains(LLKHF_ALTDOWN),
                input.vkCode == u32::from(VK_ESCAPE.0) && key_is_down(VK_CONTROL),
                [key_is_down(VK_LWIN), key_is_down(VK_RWIN)],
            );
            if action == KeyAction::Cancel {
                if let Some(escape) = state.escape.take() {
                    let _ = escape.send(());
                }
            }
            action != KeyAction::Pass
        });
        if suppress {
            return LRESULT(1);
        }
    }
    unsafe { CallNextHookEx(None, code, message, data) }
}

struct CaptureKeys {
    suppressed: [bool; 256],
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum KeyAction {
    Pass,
    Suppress,
    Cancel,
}

impl CaptureKeys {
    fn handle(
        &mut self,
        key: usize,
        released: bool,
        alt: bool,
        control: bool,
        system_windows_keys: [bool; 2],
    ) -> KeyAction {
        let Some(blocked) = self.suppressed.get_mut(key) else {
            return KeyAction::Pass;
        };
        if released {
            return if std::mem::take(blocked) {
                KeyAction::Suppress
            } else {
                KeyAction::Pass
            };
        }
        if *blocked {
            return KeyAction::Suppress;
        }

        let left_windows = usize::from(VK_LWIN.0);
        let right_windows = usize::from(VK_RWIN.0);
        if (key == left_windows && system_windows_keys[0])
            || (key == right_windows && system_windows_keys[1])
        {
            // A repeat for a Win press that Windows saw before capture stays paired with its release.
            return KeyAction::Pass;
        }
        let action = if key == left_windows
            || key == right_windows
            || system_windows_keys.iter().any(|held| *held)
            || self.suppressed[left_windows]
            || self.suppressed[right_windows]
            || (alt
                && [VK_TAB, VK_F4, VK_SPACE]
                    .iter()
                    .any(|shortcut| key == usize::from(shortcut.0)))
        {
            KeyAction::Suppress
        } else if key == usize::from(VK_ESCAPE.0) {
            if alt || control {
                KeyAction::Suppress
            } else {
                KeyAction::Cancel
            }
        } else {
            KeyAction::Pass
        };
        self.suppressed[key] = action != KeyAction::Pass;
        action
    }
}
