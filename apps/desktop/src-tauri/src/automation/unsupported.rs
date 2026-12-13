//! 非 Windows 平台的占位实现：明确返回“不支持”，保持可编译。

use steplens_core::automation::AutoAction;

use super::{ExecError, Outcome};

pub fn supported() -> bool {
    false
}

pub fn perform(_action: &AutoAction) -> Result<Outcome, ExecError> {
    Err(ExecError::new(
        "unsupported",
        "当前平台暂不支持 AI 自动生成（本轮仅支持 Windows）",
    ))
}
