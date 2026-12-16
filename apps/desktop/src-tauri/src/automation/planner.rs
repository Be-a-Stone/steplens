//! 用 LLM 把自然语言需求转换为受约束的操作计划（JSON）。

use steplens_core::automation::AutoPlan;
use steplens_core::settings::{AiSettings, NetworkSettings};

const SYSTEM_PROMPT: &str = r#"你是 Windows 桌面操作的自动化规划器。根据用户需求生成严格的 JSON 计划，只输出 JSON，不要解释。
可用动作（action.type）：
- open_url {url}：在 StepLens 内置浏览器中打开 http/https 页面（网页任务的第一步必须用它；禁止用 launch_app 打开浏览器）
- launch_app {exe}：用 computer-use 工具启动本机程序（如 "notepad"、"calc"、"mspaint"；本机桌面任务的第一步必须用它）
- wait {ms}：等待，最多 30000
- type_text {text}：向当前焦点键入文本
- press_keys {keys}：按键，如 "enter"、"tab"、"ctrl+a"、"ctrl+s"
- click_element {name}：按可见文字/占位符/无障碍名称点击控件
- set_value {name, value}：按标签/占位符/无障碍名称定位输入框并填写
- download {url, file}：下载文件到系统下载目录（高风险；file 只能是纯文件名）
上下文规则：
1) open_url 之后的 click_element / set_value / type_text / press_keys 在内置浏览器网页中执行；name 用页面上可见的文字（按钮、链接、输入框标签或占位符；中文站点用中文）。
2) launch_app 之后的 click_element / set_value / type_text / press_keys 由 computer-use 工具在本机桌面应用中执行；name 用控件的可访问名称。
3) 纯网页任务不要调用 launch_app；纯本机任务不要调用 open_url；混排任务按实际顺序切换上下文。
4) 网页流程示例：open_url → set_value(输入框名称) → click_element(搜索/提交按钮) → wait。页面跳转后可加 wait {ms:800}。
5) 本机流程示例：launch_app("notepad") → type_text → press_keys("ctrl+s") → set_value("文件名", "note.txt") → click_element("保存")。
6) 最多 20 步；每步包含 title（简短中文动作标题）与可选 description（一句话说明）。
7) 只允许上述动作；禁止任何 shell、注册表或系统命令。需要下载或启动程序时如实使用对应动作（用户会被要求确认）。
8) 输出格式：{"title":"文档标题","steps":[{"title":"步骤标题","description":"说明","action":{"type":"open_url","url":"https://example.com"}}]}"#;

pub fn plan(requirement: &str, ai: &AiSettings, network: &NetworkSettings) -> Result<AutoPlan, String> {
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
    let content = crate::ai::chat(ai, SYSTEM_PROMPT, &user, network)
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
        let req = std::env::var("STEPLENS_LIVE_REQ")
            .unwrap_or_else(|_| "生成一个 Java 环境配置教程".to_string());
        let plan = super::plan(&req, &settings.ai, &steplens_core::settings::NetworkSettings::default()).expect("AI 规划应成功");
        plan.validate().expect("计划应通过校验");
        assert!(!plan.steps.is_empty());
        eprintln!("LIVE_PLAN title={:?} steps={}", plan.title, plan.steps.len());
        for (i, step) in plan.steps.iter().enumerate() {
            eprintln!("  {}. {} -> {:?}", i + 1, step.title, step.action);
        }
    }
}
