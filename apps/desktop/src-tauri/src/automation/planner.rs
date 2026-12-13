//! 用 LLM 把自然语言需求转换为受约束的操作计划（JSON）。

use steplens_core::automation::AutoPlan;
use steplens_core::settings::AiSettings;

const SYSTEM_PROMPT: &str = r#"你是 Windows 桌面操作的自动化规划器。把用户需求转换成严格的 JSON 计划，只输出 JSON，不要任何解释或 Markdown 代码块以外的文字。
可用动作（action.type）：
- open_url {url}：用默认浏览器打开 http/https 页面
- launch_app {exe}：启动程序（如 "notepad"）
- wait {ms}：等待，最多 30000
- type_text {text}：键入文本
- press_keys {keys}：按键，如 "enter"、"tab"、"ctrl+a"
- click_element {name}：按无障碍名称点击控件
- set_value {name, value}：聚焦并填写输入框
- download {url, file}：下载文件到系统下载目录（高风险；file 只能是纯文件名）
约束：
1) 最多 20 步；每步包含 title（简短中文动作标题）与可选 description。
2) 只允许上述动作；禁止任何 shell、注册表或系统命令。
3) 需要下载或启动程序时如实使用对应动作（用户会被要求确认）。
4) 输出格式：{"title":"文档标题","steps":[{"title":"步骤标题","description":"说明","action":{"type":"open_url","url":"https://example.com"}}]}"#;

pub fn plan(requirement: &str, ai: &AiSettings) -> Result<AutoPlan, String> {
    let req = requirement.trim();
    if req.is_empty() {
        return Err("请输入要生成的教程需求".into());
    }
    if !ai.enabled {
        return Err("请先在设置中启用 AI 自动生成".into());
    }
    if ai.endpoint.trim().is_empty() || ai.api_key.trim().is_empty() {
        return Err("请先在设置中填写 AI Endpoint 与 API Key".into());
    }

    let user = format!("用户需求：{req}\n请输出 JSON 计划。");
    let content = crate::ai::chat(ai, SYSTEM_PROMPT, &user)
        .ok_or_else(|| "AI 规划失败（网络或接口错误）".to_string())?;
    let cleaned = strip_code_fence(&content);
    let plan: AutoPlan =
        serde_json::from_str(&cleaned).map_err(|e| format!("AI 规划结果不是有效 JSON：{e}"))?;
    plan.validate()?;
    Ok(plan)
}

fn strip_code_fence(s: &str) -> String {
    let t = s.trim();
    if let Some(rest) = t.strip_prefix("```") {
        let rest = rest.strip_prefix("json").unwrap_or(rest);
        let rest = rest.trim_start_matches(['\r', '\n']);
        if let Some(end) = rest.rfind("```") {
            return rest[..end].trim().to_string();
        }
        return rest.trim().to_string();
    }
    t.to_string()
}

#[cfg(test)]
mod tests {
    use super::strip_code_fence;

    #[test]
    fn strips_json_code_fence() {
        let raw = "```json\n{\"title\":\"t\",\"steps\":[]}\n```";
        assert_eq!(strip_code_fence(raw), "{\"title\":\"t\",\"steps\":[]}");
        assert_eq!(strip_code_fence("{\"a\":1}"), "{\"a\":1}");
    }

    /// 真实网络+Key 的规划验证：默认忽略，只生成计划、不执行任何系统动作。
    /// 运行：cargo test -p steplens-desktop --lib live_plan -- --ignored --nocapture
    #[test]
    #[ignore = "需要网络与已配置的 AI Key（读取本机 settings.json）"]
    fn live_plan_from_configured_ai() {
        let path = if let Ok(appdata) = std::env::var("APPDATA") {
            std::path::PathBuf::from(appdata)
                .join("StepLens")
                .join("settings.json")
        } else if let Ok(home) = std::env::var("HOME") {
            std::path::PathBuf::from(home)
                .join("Library/Application Support/StepLens/settings.json")
        } else {
            panic!("无法定位 settings.json")
        };
        let text = std::fs::read_to_string(&path).expect("读取 settings.json");
        let settings: steplens_core::Settings =
            serde_json::from_str(&text).expect("解析 settings.json");
        let plan = super::plan("生成一个 Java 环境配置教程", &settings.ai).expect("AI 规划应成功");
        plan.validate().expect("计划应通过校验");
        assert!(!plan.steps.is_empty());
        eprintln!(
            "LIVE_PLAN title={:?} steps={} first={:?}",
            plan.title,
            plan.steps.len(),
            plan.steps[0].action
        );
    }
}
