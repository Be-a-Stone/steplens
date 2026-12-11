//! 可配置的 AI 文案 Provider（桌面端实现，HTTP 调用）。
//!
//! 复用 `steplens_core::ai::Describer` 抽象：AI 未启用或调用失败时，
//! 一律回退到规则文案（`draft_copy`），不报错、不中断。

use std::time::Duration;

use steplens_core::ai::{DescribeInput, Describer, RuleDescriber};
use steplens_core::domain::Document;
use steplens_core::events::draft_copy;
use steplens_core::settings::AiSettings;

/// 按当前设置改写整份文档的标题/说明，返回实际改动的步骤数。
pub fn generate_document(doc: &mut Document, ai: &AiSettings, system_prompt: &str) -> usize {
    let describer: Box<dyn Describer> = if ai.enabled && !ai.endpoint.trim().is_empty() {
        Box::new(HttpDescriber {
            endpoint: ai.endpoint.trim().to_string(),
            api_key: ai.api_key.clone(),
            model: ai.model.clone(),
            system: system_prompt.to_string(),
        })
    } else {
        Box::new(RuleDescriber)
    };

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

struct HttpDescriber {
    endpoint: String,
    api_key: String,
    model: String,
    system: String,
}

impl Describer for HttpDescriber {
    fn describe(&self, input: &DescribeInput) -> (String, String) {
        let fallback = || draft_copy(input.step);

        let body = serde_json::json!({
            "model": self.model,
            "messages": [
                { "role": "system", "content": self.system },
                { "role": "user", "content": user_prompt(input) }
            ],
            "temperature": 0.3
        })
        .to_string();

        let mut req = ureq::post(&self.endpoint)
            .timeout(Duration::from_secs(20))
            .set("Content-Type", "application/json");
        if !self.api_key.trim().is_empty() {
            req = req.set("Authorization", &format!("Bearer {}", self.api_key));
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
                let rule = draft_copy(input.step);
                if title.trim().is_empty() {
                    title = rule.0;
                }
                if desc.trim().is_empty() {
                    desc = rule.1;
                }
                (title, desc)
            }
            None => fallback(),
        }
    }
}

fn user_prompt(input: &DescribeInput) -> String {
    let step = input.step;
    let target = step.target.as_ref();
    let label = target.and_then(|t| t.label()).unwrap_or("（无）");
    let path = target.map(|t| t.path.as_str()).filter(|p| !p.is_empty()).unwrap_or("（无）");
    format!(
        "应用：{}\n步骤：{}/{}\n操作：{:?}\n目标控件：{}\n控件路径：{}\n现有标题：{}\n现有说明：{}",
        input.app_name,
        input.index,
        input.total,
        step.kind,
        label,
        path,
        step.title,
        step.description
    )
}

/// 兼容 OpenAI Chat Completions 风格响应；模型要求返回 `{title, description}`。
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
    // 非 JSON：整段当作说明，标题留给上层规则补全。
    Some((String::new(), content))
}