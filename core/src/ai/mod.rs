//! AI 文案生成抽象。M4 落地；当前提供规则 Provider，保证"AI 不可用仍正确"。

use crate::domain::Step;

/// 一条待改写步骤的输入上下文。
pub struct DescribeInput<'a> {
    pub step: &'a Step,
    pub app_name: &'a str,
    pub index: usize,
    pub total: usize,
}

pub trait Describer {
    /// 生成 (title, description)；失败时应返回规则文案而非报错。
    fn describe(&self, input: &DescribeInput) -> (String, String);
}

/// 纯规则：直接沿用录制阶段生成的文案，或在缺失时即时补全。
pub struct RuleDescriber;

impl Describer for RuleDescriber {
    fn describe(&self, input: &DescribeInput) -> (String, String) {
        if !input.step.title.trim().is_empty() {
            return (input.step.title.clone(), input.step.description.clone());
        }
        crate::events::draft_copy(input.step)
    }
}

/// 云端/本地模型 Provider 的接入点：实现 `Describer` 后由应用层切换即可，
/// 核心不依赖任何网络客户端。
pub fn default_describer() -> Box<dyn Describer> {
    Box::new(RuleDescriber)
}