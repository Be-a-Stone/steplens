//! macOS 采集后端：拉起 Swift 助手子进程，并探测 TCC 三权限。
//!
//! 采集逻辑（CGEventTap / Accessibility / ScreenCaptureKit）在
//! `helper/main.swift` 中，本文件只负责进程管理与权限查询。

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use tauri::AppHandle;
use tauri::Manager;

use crate::state::AppState;

/// 助手的可执行文件路径，按优先级查找：
/// 1. `.app/Contents/Resources/steplens-helper`（打包后的正式位置）
/// 2. 构建期注入的 `src-tauri/resources/steplens-helper`（开发模式兜底）
pub fn helper_path(app: &AppHandle) -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();

    if let Ok(dir) = app.path().resource_dir() {
        candidates.push(dir.join("steplens-helper"));
    }
    let dev = option_env!("STEPLENS_HELPER_DEV").unwrap_or("");
    if !dev.is_empty() {
        candidates.push(PathBuf::from(dev));
    }

    for path in candidates {
        if !path.is_file() {
            continue;
        }
        ensure_executable(&path);
        if is_executable(&path) {
            return Some(path);
        }
    }
    None
}

fn ensure_executable(path: &Path) {
    use std::os::unix::fs::PermissionsExt;
    if let Ok(meta) = std::fs::metadata(path) {
        let mut perms = meta.permissions();
        if perms.mode() & 0o111 == 0 {
            perms.set_mode(0o755);
            let _ = std::fs::set_permissions(path, perms);
        }
    }
}

fn is_executable(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    std::fs::metadata(path)
        .map(|m| m.permissions().mode() & 0o111 != 0)
        .unwrap_or(false)
}

/// 系统权限探测：必须在本进程（StepLens.app）内调用。
///
/// 这些 preflight API 检查的是**调用进程自身**的 TCC 身份。权限是授予
/// StepLens.app 的，而捕获助手是另一个可执行文件；若在子进程里查会得到
/// false（身份不匹配），导致"实际能用但界面报无权限"的误报。
mod macos_permission {
    #[link(name = "ApplicationServices", kind = "framework")]
    extern "C" {
        // 返回 Boolean（UInt8），非零表示已信任。
        fn AXIsProcessTrusted() -> u8;
    }

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGPreflightScreenCaptureAccess() -> u8;
        fn CGPreflightListenEventAccess() -> u8;
        // Request 版本会弹系统提示并把本 app 登记进 TCC 列表。
        fn CGRequestScreenCaptureAccess() -> u8;
        fn CGRequestListenEventAccess() -> u8;
    }

    pub fn ax_trusted() -> bool {
        unsafe { AXIsProcessTrusted() != 0 }
    }

    pub fn screen_trusted() -> bool {
        unsafe { CGPreflightScreenCaptureAccess() != 0 }
    }

    pub fn input_trusted() -> bool {
        unsafe { CGPreflightListenEventAccess() != 0 }
    }

    /// 请求屏幕录制与输入监控：会弹出系统提示并把 app 自动登记到
    /// 「隐私与安全性」列表。已授权时为空操作。
    /// 辅助功能没有无参 Request API，需用户到系统设置手动勾选（由前端引导）。
    pub fn request_screen_and_input() {
        unsafe {
            let _ = CGRequestScreenCaptureAccess();
            let _ = CGRequestListenEventAccess();
        }
    }
}

/// macOS 无需进程级初始化。
pub fn init_process() {}

/// macOS 侧的悬浮窗排除暂不处理（录制助手已按前台应用排除自身点击）。
pub fn exclude_overlay_from_capture(_title: &str) {}

/// 采集后端是否就绪：macOS 依赖随包分发的 Swift 助手。
pub fn backend_available(app: &AppHandle) -> bool {
    helper_path(app).is_some()
}

/// 停止录制：macOS 的子进程清理由共享层统一处理，这里无需额外动作。
pub fn stop(_app: &AppHandle) {}

/// (辅助功能, 屏幕录制, 输入监控) 三项授权状态。
pub fn permission_status() -> (bool, bool, bool) {
    (
        macos_permission::ax_trusted(),
        macos_permission::screen_trusted(),
        macos_permission::input_trusted(),
    )
}

/// 主动触发系统授权请求：屏幕录制与输入监控会弹系统提示并自动登记到
/// 「隐私与安全性」列表；辅助功能无此 API，需前端打开设置页引导用户手动勾选。
pub fn request_permissions() {
    macos_permission::request_screen_and_input();
}

/// 启动 Swift 捕获助手，并把输出交给共享的事件管线。
pub fn start(app: AppHandle, project_id: String) -> Result<(), String> {
    let path = helper_path(&app).ok_or_else(|| {
        "捕获助手不可用（资源未随包分发或非 macOS 构建）".to_string()
    })?;

    let shots = {
        let state = app.state::<AppState>();
        state.store.shots_dir(&project_id).map_err(|e| e.to_string())?
    };
    std::fs::create_dir_all(&shots).map_err(|e| e.to_string())?;

    let identifier = app.config().identifier.clone();

    let mut child = Command::new(path)
        .arg("--record")
        .arg(&shots)
        .arg(&identifier)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("启动捕获助手失败：{e}"))?;

    let stdout = child.stdout.take().ok_or("无法读取助手输出")?;
    let stdin = child.stdin.take();

    super::run(app, project_id, child, stdin, stdout);
    Ok(())
}
/// AI 自动生成暂不支持 macOS。
pub fn capture_for_automation(
    _dir: &std::path::Path,
    _point: Option<(i32, i32)>,
) -> Option<(String, steplens_core::Rect, u32, f64)> {
    None
}

/// macOS 预留：暂停输入事件。
pub fn set_input_suppressed(_suppressed: bool) {}

/// macOS 的暂停由共享事件管线过滤。
pub fn set_paused(_paused: bool) {}

/// AI 自动生成暂不支持 macOS。
pub fn foreground_window_hwnd() -> Option<isize> {
    None
}

/// AI 自动生成暂不支持 macOS。
pub fn capture_smart_for_automation(
    _dir: &std::path::Path,
    _point: Option<(i32, i32)>,
    _preferred_hwnd: Option<isize>,
) -> Option<super::AutomationShot> {
    None
}
