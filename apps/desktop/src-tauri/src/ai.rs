//! 可配置的 AI 文案 Provider（桌面端实现，HTTP 调用）。
//!
//! 复用 `steplens_core::ai::Describer` 抽象：AI 未启用或调用失败时，
//! 一律回退规则文案，不报错、不中断。
//!
//! 两种模式：
//!   - `overwrite`：AI 覆盖标题与所有文案，并额外生成整份文档标题；
//!   - `refine`：把现有标题/说明作为上下文，润色、补充，保留原意。

use std::time::Duration;

use steplens_core::ai::{DescribeInput, Describer};
use steplens_core::domain::{Document, Step};
use steplens_core::events::draft_copy;
use steplens_core::settings::{AiSettings, NetworkSettings};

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
///
/// `overwrite` 额外尝试生成文档标题（`Document.title`）；`refine` 不动文档标题。
/// 文档标题的改动不计入返回值，避免影响“已更新 N 个步骤”的提示语义。
pub fn generate_document(
    doc: &mut Document,
    ai: &AiSettings,
    system_prompt: &str,
    mode: AiMode,
    network: &NetworkSettings,
) -> usize {
    let describer = ModeDescriber { ai, system: system_prompt, mode, network };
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

    if mode == AiMode::Overwrite {
        if let Some(new_title) = generate_doc_title(doc, ai, network) {
            let t = new_title.trim().to_string();
            if !t.is_empty() && doc.title != t {
                doc.title = t;
                doc.touch();
            }
        }
    }

    changed
}

/// 回退文案：`refine` 保留原文；`overwrite` 使用规则草稿。
fn fallback_copy(step: &Step, mode: AiMode) -> (String, String) {
    let has_existing = !step.title.trim().is_empty() || !step.description.trim().is_empty();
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
    network: &'a NetworkSettings,
}

impl Describer for ModeDescriber<'_> {
    fn describe(&self, input: &DescribeInput) -> (String, String) {
        let fallback = || fallback_copy(input.step, self.mode);
        if !self.ai.enabled || self.ai.endpoint.trim().is_empty() {
            return fallback();
        }

        let content = match chat(self.ai, self.system, &user_prompt(input, self.mode), self.network) {
            Some(c) => c,
            None => return fallback(),
        };

        match parse_content(&content) {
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

/// 用一次独立调用为整份文档拟标题；失败返回 None（保留原标题）。
fn generate_doc_title(doc: &Document, ai: &AiSettings, network: &NetworkSettings) -> Option<String> {
    if !ai.enabled || ai.endpoint.trim().is_empty() {
        return None;
    }
    if doc.steps.is_empty() {
        return None;
    }

    let mut steps = String::new();
    for (i, s) in doc.steps.iter().enumerate().take(40) {
        if s.hidden {
            continue;
        }
        let label = if s.title.trim().is_empty() {
            format!("{:?}", s.kind)
        } else {
            s.title.trim().to_string()
        };
        steps.push_str(&format!("{}. {}\n", i + 1, label));
    }

    let system = "你是操作文档撰写助手。根据步骤列表为整份操作文档拟一个简洁准确的中文标题，\
                  不超过 20 字，只输出标题本身，不要引号、书名号或任何解释。";
    let user = format!(
        "应用：{}\n现有标题：{}\n步骤：\n{}",
        doc.capture.app_name, doc.title, steps
    );

    let content = chat(ai, system, &user, network)?;
    let title = content
        .lines()
        .next()
        .unwrap_or("")
        .trim()
        .trim_matches(|c: char| {
            matches!(c, '"' | '\'' | '“' | '”' | '‘' | '’' | '《' | '》' | '「' | '」')
        })
        .trim()
        .to_string();
    if title.is_empty() {
        None
    } else {
        Some(title.chars().take(40).collect())
    }
}

fn user_prompt(input: &DescribeInput, mode: AiMode) -> String {
    let step = input.step;
    let target = step.target.as_ref();
    let label = target.and_then(|t| t.label()).unwrap_or("（无）");
    let path = target.map(|t| t.path.as_str()).filter(|p| !p.is_empty()).unwrap_or("（无）");

    let detail = {
        let lines = step.detail_lines();
        if lines.is_empty() {
            String::new()
        } else {
            format!("\n识别详情：{}", lines.join("；"))
        }
    };
    let base = format!(
        "应用：{}\n步骤：{}/{}\n操作：{:?}\n目标控件：{}\n控件路径：{}{}",
        input.app_name, input.index, input.total, step.kind, label, path, detail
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

/// 调用 OpenAI / DeepSeek Chat Completions 兼容端点，返回 assistant 文本内容。
pub(crate) fn chat(
    ai: &AiSettings,
    system: &str,
    user: &str,
    network: &NetworkSettings,
) -> Option<String> {
    let body = serde_json::json!({
        "model": ai.model,
        "messages": [
            { "role": "system", "content": system },
            { "role": "user", "content": user }
        ],
        "temperature": 0.3
    })
    .to_string();

    let endpoint = ai.endpoint.trim();
    let agent = crate::network::agent_for_url(network, endpoint).ok()?;
    let mut req = agent
        .post(endpoint)
        .timeout(Duration::from_secs(20))
        .set("Content-Type", "application/json");
    if !ai.api_key.trim().is_empty() {
        req = req.set("Authorization", &format!("Bearer {}", ai.api_key.trim()));
    }

    let text = req.send_string(&body).ok()?.into_string().ok()?;
    let v: serde_json::Value = serde_json::from_str(&text).ok()?;
    let content = v["choices"][0]["message"]["content"].as_str()?.trim().to_string();
    if content.is_empty() {
        None
    } else {
        Some(content)
    }
}

/// 解析步骤文案：优先 `{title, description}` JSON，否则整段当说明。
fn parse_content(content: &str) -> Option<(String, String)> {
    if let Ok(inner) = serde_json::from_str::<serde_json::Value>(content) {
        let title = inner["title"].as_str().unwrap_or("").trim().to_string();
        let desc = inner["description"].as_str().unwrap_or("").trim().to_string();
        if !title.is_empty() || !desc.is_empty() {
            return Some((title, desc));
        }
    }
    Some((String::new(), content.to_string()))
}