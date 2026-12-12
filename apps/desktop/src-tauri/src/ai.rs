//! 可配置的 AI 文案 Provider（桌面端实现，HTTP 调用）。
//!
//! 复用 `steplens_core::ai::Describer` 抽象：AI 未启用或调用失败时，
//! 一律回退规则文案，不报错、不中断。
//!
//! 支持两种模式：
//!   - `overwrite`：AI 覆盖标题与所有文案；
//!   - `refine`：把现有标题/说明作为上下文，要求 AI 润色、补充，保留原意。

use std::time::Duration;

use steplens_core::ai::{DescribeInput, Describer};
use steplens_core::domain::{Document, Step};
use steplens_core::events::draft_copy;
use steplens_core::settings::AiSettings;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AiMode {
    Overwrite,
    Refine,
}

impl AiMode {
    pub fn parse(s: &str) -> Self {
        match s.trim().to_ascii_lowercase().as_str() {
            "refine" => AiMode::Refine,
            _ => AiMode::Overwrite,
        }
    }
}

/// 按指定模式改写整份文档的标题/说明，返回实际改动的步骤数。
pub fn generate_document(
    doc: &mut Document,
    ai: &AiSettings,
    system_prompt: &str,
    mode: AiMode,
) -> usize {
    let describer = ModeDescriber { ai, system: system_prompt, mode };
    let app_name = doc.capture.app_name.clone();
    let total = doc.steps.len();
    let mut changed = 0;
    for i in 0..total {
        let (title, description) = {
            let step = &doc.steps[i];
            let input = DescribeInput { step, app_name: &app_name, index: i + 1, total };
            describer.describe(&input)
        };
        if doc.steps[i].title != title || doc.steps[i].description != description {
            doc.steps[i].title = title;
            doc.steps[i].description = description;
            changed += 1;
        }
    }
    if changed > 0 {
        doc.touch();
    }
    changed
}

/// 回退文案：`refine` 保留原文；`overwrite` 使用规则草稿。
fn fallback_copy(step: &Step, mode: AiMode) -> (String, String) {
    let has_existing =
        !step.title.trim().is_empty() || !step.description.trim().is_empty();
    if mode == AiMode::Refine && has_existing {
        (step.title.clone(), step.description.clone())
    } else {
        draft_copy(step)
    }
}

struct ModeDescriber<'a> {
    ai: &'a AiSettings,
    system: &'a str,
    mode: AiMode,
}

impl Describer for ModeDescriber<'_> {
    fn describe(&self, input: &DescribeInput) -> (String, String) {
        let fallback = || fallback_copy(input.step, self.mode);

        if !self.ai.enabled || self.ai.endpoint.trim().is_empty() {
            return fallback();
        }

        let body = serde_json::json!({
            "model": self.ai.model,
            "messages": [
                { "role": "system", "content": self.system },
                { "role": "user", "content": user_prompt(input, self.mode) }
            ],
            "temperature": 0.3
        })
        .to_string();

        let mut req = ureq::post(self.ai.endpoint.trim())
            .timeout(Duration::from_secs(20))
            .set("Content-Type", "application/json");
        if !self.ai.api_key.trim().is_empty() {
            req = req.set("Authorization", &format!("Bearer {}", self.ai.api_key.trim()));
        }

        let text = match req.send_string(&body) {
            Ok(resp) => match resp.into_string() {
                Ok(t) => t,
                Err(_) => return fallback(),
            },
            Err(_) => return fallback(),
        };

        match parse_response(&text) {
            Some((mut title, mut desc)) => {
                let fb = fallback_copy(input.step, self.mode);
                if title.trim().is_empty() {
                    title = fb.0;
                }
                if desc.trim().is_empty() {
                    desc = fb.1;
                }
                (title, desc)
            }
            None => fallback(),
        }
    }
}

fn user_prompt(input: &DescribeInput, mode: AiMode) -> String {
    let step = input.step;
    let target = step.target.as_ref();
    let label = target.and_then(|t| t.label()).unwrap_or("（无）");
    let path = target.map(|t| t.path.as_str()).filter(|p| !p.is_empty()).unwrap_or("（无）");

    let base = format!(
        "应用：{}\n步骤：{}/{}\n操作：{:?}\n目标控件：{}\n控件路径：{}",
        input.app_name, input.index, input.total, step.kind, label, path
    );

    match mode {
        AiMode::Overwrite => format!("{base}\n请重新撰写这一步的标题与说明。"),
        AiMode::Refine => format!(
            "{base}\n现有标题：{}\n现有说明：{}\n请在保留原意的前提下润色、补充，不要整体改写成无关内容。",
            step.title.trim(),
            step.description.trim()
        ),
    }
}

/// 兼容 OpenAI / DeepSeek Chat Completions 风格响应；模型需返回 `{title, description}`。
fn parse_response(text: &str) -> Option<(String, String)> {
    let v: serde_json::Value = serde_json::from_str(text).ok()?;
    let content = v["choices"][0]["message"]["content"].as_str()?.trim().to_string();
    if content.is_empty() {
        return None;
    }
    if let Ok(inner) = serde_json::from_str::<serde_json::Value>(&content) {
        let title = inner["title"].as_str().unwrap_or("").trim().to_string();
        let desc = inner["description"].as_str().unwrap_or("").trim().to_string();
        if !title.is_empty() || !desc.is_empty() {
            return Some((title, desc));
        }
    }
    Some((String::new(), content))
}