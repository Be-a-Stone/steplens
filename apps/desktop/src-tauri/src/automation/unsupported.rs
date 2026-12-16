//! 非 Windows 平台的占位实现：明确返回“不支持”，保持可编译。

use steplens_core::automation::AutoAction;

use super::{DesktopState, ExecError, Outcome};

pub fn supported() -> bool {
    false
}

pub fn perform(_action: &AutoAction, _state: &mut DesktopState) -> Result<Outcome, ExecError> {
    Err(ExecError::new(
        "unsupported",
        "当前平台暂不支持 AI 自动生成（本轮仅支持 Windows）",
    ))
}

pub(super) fn type_text_raw(_text: &str) -> Result<(), ExecError> {
    Err(ExecError::new("unsupported", "当前平台不支持模拟键盘输入"))
}

pub(super) fn press_keys_raw(_keys: &str) -> Result<(), ExecError> {
    Err(ExecError::new("unsupported", "当前平台不支持模拟按键"))
}
