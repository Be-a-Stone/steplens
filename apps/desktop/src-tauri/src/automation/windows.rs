//! Windows 自动化执行器：UI Automation + SendInput + ShellExecute + 下载。
//!
//! 仅执行 `steplens_core::automation::AutoAction` 中的受限动作；不含任意 shell。

use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::Duration;

use steplens_core::automation::AutoAction;
use steplens_core::Rect;

use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED,
};
use windows::Win32::UI::Accessibility::{
    CUIAutomation, IUIAutomation, IUIAutomationElement, TreeScope_Descendants,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    mouse_event, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS,
    KEYEVENTF_KEYUP, KEYEVENTF_UNICODE, MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, VIRTUAL_KEY,
    VK_CONTROL, VK_ESCAPE, VK_LWIN, VK_MENU, VK_RETURN, VK_SHIFT, VK_SPACE, VK_TAB,
};
use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::WindowsAndMessaging::{SetCursorPos, SW_SHOWNORMAL};

use super::computer_use;
use super::windows_cli;
use super::{DesktopState, ExecError, Outcome};

pub fn supported() -> bool {
    true
}

pub fn perform(action: &AutoAction, state: &mut DesktopState) -> Result<Outcome, ExecError> {
    match action {
        AutoAction::OpenUrl { url } => {
            shell_open(url)?;
            Ok(no_outcome())
        }
        AutoAction::LaunchApp { exe } => {
            let before = crate::capture::foreground_window_hwnd();
            let mut launched = false;
            if computer_use::available() {
                match computer_use::launch_app(exe) {
                    Ok(()) => {
                        state.active_app = None;
                        launched = true;
                    }
                    Err(e) => eprintln!("computer-use 启动「{exe}」失败，尝试 Windows CLI：{}", e.message),
                }
            }
            if !launched && windows_cli::available() {
                match windows_cli::launch_app(exe) {
                    Ok(()) => {
                        state.active_app = None;
                        launched = true;
                    }
                    Err(e) => eprintln!("Windows CLI 启动「{exe}」失败，回退 ShellExecute：{}", e.message),
                }
            }
            if !launched {
                shell_open(exe)?;
                state.active_app = None;
            }
            // 等待目标窗口出现在前台，确保后续截图与新窗口关联。
            if let Some(prev) = before {
                let mut switched = false;
                for _ in 0..35 {
                    std::thread::sleep(Duration::from_millis(100));
                    if let Some(cur) = crate::capture::foreground_window_hwnd() {
                        if cur != prev {
                            switched = true;
                            break;
                        }
                    }
                }
                if !switched {
                    std::thread::sleep(Duration::from_millis(300));
                }
            } else {
                std::thread::sleep(Duration::from_millis(900));
            }
            std::thread::sleep(Duration::from_millis(200));
            Ok(no_outcome())
        }
        AutoAction::Wait { ms } => {
            std::thread::sleep(Duration::from_millis((*ms).min(30_000)));
            Ok(no_outcome())
        }
        AutoAction::TypeText { text } => {
            if computer_use::available() {
                match computer_use::type_text(text, state.active_app.as_deref()) {
                    Ok(Some(o)) => return Ok(o),
                    Ok(None) => {}
                    Err(e) => eprintln!("computer-use 输入文本失败，尝试 Windows CLI：{}", e.message),
                }
            }
            if windows_cli::available() {
                match windows_cli::type_text(text) {
                    Ok(o) => return Ok(o),
                    Err(e) => eprintln!("Windows CLI 输入文本失败，回退 SendInput：{}", e.message),
                }
            }
            type_text_raw(text)?;
            Ok(no_outcome())
        }
        AutoAction::PressKeys { keys } => {
            if computer_use::available() && computer_use::press_keys(keys).is_ok() {
                return Ok(no_outcome());
            }
            if windows_cli::available() {
                if let Ok(o) = windows_cli::press_keys(keys) {
                    return Ok(o);
                }
            }
            press_keys_raw(keys)?;
            Ok(no_outcome())
        }
        AutoAction::ClickElement { name } => {
            if computer_use::available() {
                match computer_use::click_element(name, state.active_app.as_deref()) {
                    Ok(o) => return Ok(o),
                    Err(e) => eprintln!("computer-use 点击「{name}」失败，尝试 Windows CLI：{}", e.message),
                }
            }
            if windows_cli::available() {
                match windows_cli::click_element(name) {
                    Ok(o) => return Ok(o),
                    Err(e) => eprintln!("Windows CLI 点击「{name}」失败，回退 UI Automation：{}", e.message),
                }
            }
            click_element(name)
        }
        AutoAction::SetValue { name, value } => {
            if computer_use::available() {
                match computer_use::set_value(name, value, state.active_app.as_deref()) {
                    Ok(o) => return Ok(o),
                    Err(e) => eprintln!("computer-use 填写「{name}」失败，尝试 Windows CLI：{}", e.message),
                }
            }
            if windows_cli::available() {
                match windows_cli::set_value(name, value) {
                    Ok(o) => return Ok(o),
                    Err(e) => eprintln!("Windows CLI 填写「{name}」失败，回退 UI Automation：{}", e.message),
                }
            }
            set_value(name, value)
        }
        AutoAction::Download { url, file } => download(url, file),
    }
}

fn no_outcome() -> Outcome {
    Outcome { bounds: None, point: None }
}

fn shell_open(target: &str) -> Result<(), ExecError> {
    let file: Vec<u16> = target.encode_utf16().chain(std::iter::once(0)).collect();
    let op: Vec<u16> = "open".encode_utf16().chain(std::iter::once(0)).collect();
    let h = unsafe {
        ShellExecuteW(
            None,
            windows::core::PCWSTR(op.as_ptr()),
            windows::core::PCWSTR(file.as_ptr()),
            windows::core::PCWSTR::null(),
            windows::core::PCWSTR::null(),
            SW_SHOWNORMAL,
        )
    };
    if (h.0 as isize) <= 32 {
        Err(ExecError::new("launch", format!("无法打开「{target}」")))
    } else {
        Ok(())
    }
}

fn key_input(vk: VIRTUAL_KEY, scan: u16, flags: KEYBD_EVENT_FLAGS) -> INPUT {
    INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: vk,
                wScan: scan,
                dwFlags: flags,
                time: 0,
                dwExtraInfo: 0,
            },
        },
    }
}

fn send_inputs(inputs: &[INPUT]) -> Result<(), ExecError> {
    if inputs.is_empty() {
        return Ok(());
    }
    let sent = unsafe { SendInput(inputs, std::mem::size_of::<INPUT>() as i32) };
    if sent as usize != inputs.len() {
        Err(ExecError::new("input", "模拟输入失败（可能被系统拦截）"))
    } else {
        Ok(())
    }
}

pub(super) fn type_text_raw(text: &str) -> Result<(), ExecError> {
    let mut inputs = Vec::new();
    for unit in text.encode_utf16() {
        inputs.push(key_input(VIRTUAL_KEY(0), unit, KEYEVENTF_UNICODE));
        inputs.push(key_input(
            VIRTUAL_KEY(0),
            unit,
            KEYBD_EVENT_FLAGS(KEYEVENTF_UNICODE.0 | KEYEVENTF_KEYUP.0),
        ));
    }
    send_inputs(&inputs)
}

pub(super) fn press_keys_raw(keys: &str) -> Result<(), ExecError> {
    let parts: Vec<String> = keys
        .split('+')
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty())
        .collect();
    if parts.is_empty() {
        return Err(ExecError::new("invalid_plan", "按键为空"));
    }

    let mut modifiers: Vec<VIRTUAL_KEY> = Vec::new();
    let mut main: Option<VIRTUAL_KEY> = None;
    for part in &parts {
        match part.as_str() {
            "ctrl" | "control" => modifiers.push(VK_CONTROL),
            "alt" => modifiers.push(VK_MENU),
            "shift" => modifiers.push(VK_SHIFT),
            "win" | "meta" => modifiers.push(VK_LWIN),
            other => {
                if main.is_some() {
                    return Err(ExecError::new("invalid_plan", format!("不支持的按键：{keys}")));
                }
                main = Some(vk_for(other)?);
            }
        }
    }
    let main = main.ok_or_else(|| ExecError::new("invalid_plan", "缺少主按键"))?;

    let mut inputs = Vec::new();
    for m in &modifiers {
        inputs.push(key_input(*m, 0, KEYBD_EVENT_FLAGS(0)));
    }
    inputs.push(key_input(main, 0, KEYBD_EVENT_FLAGS(0)));
    inputs.push(key_input(main, 0, KEYEVENTF_KEYUP));
    for m in modifiers.iter().rev() {
        inputs.push(key_input(*m, 0, KEYEVENTF_KEYUP));
    }
    send_inputs(&inputs)
}

fn vk_for(name: &str) -> Result<VIRTUAL_KEY, ExecError> {
    if let Some(num) = name.strip_prefix('f') {
        if let Ok(n) = num.parse::<u16>() {
            if (1..=12).contains(&n) {
                return Ok(VIRTUAL_KEY(0x70 + n - 1));
            }
        }
    }
    if name.chars().count() == 1 {
        let c = name.chars().next().unwrap();
        if c.is_ascii_alphabetic() {
            return Ok(VIRTUAL_KEY(
                0x41 + (c.to_ascii_uppercase() as u16 - 'A' as u16),
            ));
        }
        if c.is_ascii_digit() {
            return Ok(VIRTUAL_KEY(0x30 + (c as u16 - '0' as u16)));
        }
    }
    match name {
        "enter" | "return" => Ok(VK_RETURN),
        "tab" => Ok(VK_TAB),
        "esc" | "escape" => Ok(VK_ESCAPE),
        "space" => Ok(VK_SPACE),
        _ => Err(ExecError::new("invalid_plan", format!("不支持的按键：{name}"))),
    }
}

fn init_uia() -> Result<IUIAutomation, ExecError> {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER)
            .map_err(|e| ExecError::new("uia", format!("初始化 UI Automation 失败：{e}")))
    }
}

fn find_element(auto: &IUIAutomation, name: &str) -> Result<IUIAutomationElement, ExecError> {
    unsafe {
        let root = auto
            .GetRootElement()
            .map_err(|e| ExecError::new("uia", format!("读取桌面根元素失败：{e}")))?;
        let cond = auto
            .CreateTrueCondition()
            .map_err(|e| ExecError::new("uia", format!("创建条件失败：{e}")))?;
        let arr = root
            .FindAll(TreeScope_Descendants, &cond)
            .map_err(|e| ExecError::new("uia", format!("遍历控件失败：{e}")))?;
        let len = arr.Length().unwrap_or(0);
        for i in 0..len.min(8000) {
            if let Ok(el) = arr.GetElement(i) {
                if let Ok(n) = el.CurrentName() {
                    if n.to_string() == name {
                        return Ok(el);
                    }
                }
            }
        }
    }
    Err(ExecError::new("not_found", format!("未找到控件「{name}」")))
}

fn element_rect(el: &IUIAutomationElement) -> Option<Rect> {
    unsafe {
        el.CurrentBoundingRectangle().ok().map(|r| {
            Rect::new(
                r.left as f64,
                r.top as f64,
                (r.right - r.left) as f64,
                (r.bottom - r.top) as f64,
            )
        })
    }
}

fn click_rect(r: &Rect) -> Result<(i32, i32), ExecError> {
    let x = (r.x + r.w / 2.0).round() as i32;
    let y = (r.y + r.h / 2.0).round() as i32;
    unsafe {
        SetCursorPos(x, y).map_err(|e| ExecError::new("input", format!("移动光标失败：{e}")))?;
        mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, 0);
        mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, 0);
    }
    std::thread::sleep(Duration::from_millis(150));
    Ok((x, y))
}

fn click_element(name: &str) -> Result<Outcome, ExecError> {
    let auto = init_uia()?;
    let el = find_element(&auto, name)?;
    let rect = element_rect(&el)
        .ok_or_else(|| ExecError::new("not_found", format!("控件「{name}」没有可点击区域")))?;
    let point = click_rect(&rect)?;
    Ok(Outcome {
        bounds: Some(rect),
        point: Some(point),
    })
}

fn set_value(name: &str, value: &str) -> Result<Outcome, ExecError> {
    let auto = init_uia()?;
    let el = find_element(&auto, name)?;
    let rect = element_rect(&el)
        .ok_or_else(|| ExecError::new("not_found", format!("控件「{name}」没有可点击区域")))?;
    let point = click_rect(&rect)?;
    press_keys_raw("ctrl+a")?;
    type_text_raw(value)?;
    Ok(Outcome {
        bounds: Some(rect),
        point: Some(point),
    })
}

fn download(url: &str, file: &str) -> Result<Outcome, ExecError> {
    let name = Path::new(file)
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or_else(|| ExecError::new("invalid_plan", "非法文件名"))?;
    let dir = downloads_dir();
    std::fs::create_dir_all(&dir)
        .map_err(|e| ExecError::new("download", format!("创建下载目录失败：{e}")))?;
    let path = dir.join(name);

    let resp = ureq::get(url)
        .timeout(Duration::from_secs(60))
        .call()
        .map_err(|e| ExecError::new("network", format!("下载失败：{e}")))?;
    let mut reader = resp.into_reader().take(200 * 1024 * 1024);
    let mut out = std::fs::File::create(&path)
        .map_err(|e| ExecError::new("download", format!("写入文件失败：{e}")))?;
    std::io::copy(&mut reader, &mut out)
        .map_err(|e| ExecError::new("download", format!("保存文件失败：{e}")))?;
    Ok(no_outcome())
}

fn downloads_dir() -> PathBuf {
    if let Ok(up) = std::env::var("USERPROFILE") {
        return PathBuf::from(up).join("Downloads");
    }
    if let Ok(home) = std::env::var("HOME") {
        return PathBuf::from(home).join("Downloads");
    }
    std::env::current_dir()
        .unwrap_or_else(|_| PathBuf::from("."))
        .join("Downloads")
}

#[cfg(test)]
mod live_tests {
    use super::*;

    /// 安全冒烟：启动计算器 -> 截图 -> Alt+F4 关闭（不下载/不安装/不改系统）。
    /// 默认忽略；运行：cargo test -p steplens-desktop --lib live_safe_smoke -- --ignored --nocapture
    #[test]
    #[ignore = "会真实打开并关闭计算器以验证 Windows 执行器"]
    fn live_safe_smoke() {
        let mut state = DesktopState::default();
        perform(
            &AutoAction::LaunchApp {
                exe: "calc".into(),
            },
            &mut state,
        )
        .expect("启动计算器");
        std::thread::sleep(Duration::from_millis(1400));

        let dir = std::env::temp_dir().join("steplens-auto-smoke");
        std::fs::create_dir_all(&dir).unwrap();
        let (file, frame, _, _) =
            crate::capture::capture_for_automation(&dir, None).expect("截屏应成功");
        assert!(dir.join(&file).exists(), "截图文件应存在");
        assert!(frame.w > 0.0 && frame.h > 0.0);

        perform(
            &AutoAction::PressKeys {
                keys: "alt+f4".into(),
            },
            &mut state,
        )
        .expect("关闭计算器");
        std::thread::sleep(Duration::from_millis(500));
        eprintln!("SMOKE_OK shot={file}");
    }
}
