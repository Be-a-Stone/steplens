//! Windows 采集后端（占位）。
//!
//! 当前版本先打通 UI（浏览 / 编辑 / 导出），录制能力后续实现：
//!   - 全局事件：SetWindowsHookEx（WH_MOUSE_LL / WH_KEYBOARD_LL）
//!   - 控件信息：UI Automation（ElementFromPoint）
//!   - 截帧：Windows.Graphics.Capture 或 DXGI Desktop Duplication
//!
//! 实现后只需在此产出与 [`super::HelperEvent`] 同形的数据，
//! 通过 [`super::run`] 接入共享的事件管线即可，文档逻辑无需改动。

use std::path::PathBuf;

use tauri::AppHandle;

/// Windows 暂不依赖外部助手可执行文件。
pub fn helper_path(_app: &AppHandle) -> Option<PathBuf> {
    None
}

/// Windows 没有 macOS 式的 TCC 授权门控；录制未实现前统一返回未授权。
pub fn permission_status() -> (bool, bool, bool) {
    (false, false, false)
}

pub fn request_permissions() {}

/// 录制尚未在 Windows 实现。
pub fn start(_app: AppHandle, _project_id: String) -> Result<(), String> {
    Err("Windows 录制功能正在开发中，当前版本仅支持浏览、编辑与导出".to_string())
}