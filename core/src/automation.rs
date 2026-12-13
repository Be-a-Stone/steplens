//! AI 自动生成的「操作计划」数据模型（跨平台纯数据）。
//!
//! 计划由 LLM 依据用户需求生成，再交给平台执行器逐步执行并截图成文。
//! 这里只负责结构、校验与风险判定，不包含任何平台调用。

use serde::{Deserialize, Serialize};

/// 可执行的单步动作。使用 `type` 字段做标签，便于 LLM 产出严格 JSON。
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum AutoAction {
    /// 用默认浏览器打开 URL（仅 http/https）。
    OpenUrl { url: String },
    /// 启动本地程序（可执行文件或应用名）。
    LaunchApp { exe: String },
    /// 等待（毫秒）。
    Wait { ms: u64 },
    /// 键入文本（Unicode）。
    TypeText { text: String },
    /// 按下按键/组合键，如 `enter`、`tab`、`ctrl+a`。
    PressKeys { keys: String },
    /// 按无障碍名称查找控件并点击其中心。
    ClickElement { name: String },
    /// 按名称聚焦输入控件，清空后写入值。
    SetValue { name: String, value: String },
    /// 下载文件到本机（高风险，必须用户确认）。
    Download { url: String, file: String },
}

impl AutoAction {
    /// 是否属于高风险动作（需要显式确认后执行）。
    pub fn is_risky(&self) -> bool {
        matches!(self, AutoAction::Download { .. } | AutoAction::LaunchApp { .. })
    }

    pub fn label(&self) -> &'static str {
        match self {
            AutoAction::OpenUrl { .. } => "打开网页",
            AutoAction::LaunchApp { .. } => "启动程序",
            AutoAction::Wait { .. } => "等待",
            AutoAction::TypeText { .. } => "输入文本",
            AutoAction::PressKeys { .. } => "按键",
            AutoAction::ClickElement { .. } => "点击控件",
            AutoAction::SetValue { .. } => "填写输入框",
            AutoAction::Download { .. } => "下载文件",
        }
    }

    fn validate(&self) -> Result<(), String> {
        match self {
            AutoAction::OpenUrl { url } => validate_url(url),
            AutoAction::Download { url, file } => {
                validate_url(url)?;
                validate_file_name(file)
            }
            AutoAction::Wait { ms } => {
                if *ms > 30_000 {
                    Err("等待时间过长（最多 30000ms）".into())
                } else {
                    Ok(())
                }
            }
            AutoAction::TypeText { text } => {
                if text.chars().count() > 5000 {
                    Err("输入文本过长（最多 5000 字符）".into())
                } else {
                    Ok(())
                }
            }
            AutoAction::LaunchApp { exe } | AutoAction::PressKeys { keys: exe } => {
                if exe.trim().is_empty() {
                    Err("缺少程序/按键内容".into())
                } else {
                    Ok(())
                }
            }
            AutoAction::ClickElement { name } | AutoAction::SetValue { name, .. } => {
                if name.trim().is_empty() {
                    Err("缺少控件名称".into())
                } else {
                    Ok(())
                }
            }
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoStep {
    pub title: String,
    #[serde(default)]
    pub description: String,
    pub action: AutoAction,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoPlan {
    pub title: String,
    pub steps: Vec<AutoStep>,
}

impl AutoPlan {
    pub const MAX_STEPS: usize = 20;

    /// 任一高风险动作即需要用户确认。
    pub fn requires_confirmation(&self) -> bool {
        self.steps.iter().any(|s| s.action.is_risky())
    }

    /// 结构与安全校验：LLM 输出不可信，执行前必须通过。
    pub fn validate(&self) -> Result<(), String> {
        if self.title.trim().is_empty() {
            return Err("计划缺少文档标题".into());
        }
        if self.steps.is_empty() {
            return Err("计划没有任何步骤".into());
        }
        if self.steps.len() > Self::MAX_STEPS {
            return Err(format!("步骤过多（最多 {} 步）", Self::MAX_STEPS));
        }
        for (i, step) in self.steps.iter().enumerate() {
            if step.title.trim().is_empty() {
                return Err(format!("第 {} 步缺少标题", i + 1));
            }
            step.action
                .validate()
                .map_err(|e| format!("第 {} 步：{e}", i + 1))?;
        }
        Ok(())
    }
}

fn validate_url(url: &str) -> Result<(), String> {
    let u = url.trim();
    if u.starts_with("http://") || u.starts_with("https://") {
        Ok(())
    } else {
        Err("只允许 http(s) URL".into())
    }
}

fn validate_file_name(file: &str) -> Result<(), String> {
    let f = file.trim();
    // 只允许保存到下载目录下的纯文件名，禁止子目录与路径穿越。
    if f.is_empty() || f == "." || f == ".." || f.contains('/') || f.contains('\\') || f.contains("..") {
        return Err("非法文件名（仅允许纯文件名）".into());
    }
    if f.chars().any(|c| c.is_control()) {
        return Err("非法文件名".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn plan_from(json: &str) -> AutoPlan {
        serde_json::from_str(json).expect("valid plan json")
    }

    #[test]
    fn parses_plan_and_flags_risky_actions() {
        let p = plan_from(
            r#"{
                "title": "Java 环境配置",
                "steps": [
                    { "title": "打开下载页", "description": "打开 Adoptium", "action": { "type": "open_url", "url": "https://adoptium.net/" } },
                    { "title": "下载安装包", "action": { "type": "download", "url": "https://example.com/jdk.msi", "file": "jdk.msi" } }
                ]
            }"#,
        );
        assert_eq!(p.steps.len(), 2);
        assert!(p.requires_confirmation());
        p.validate().unwrap();
    }

    #[test]
    fn rejects_bad_urls_and_files() {
        let p = plan_from(
            r#"{"title":"x","steps":[{"title":"a","action":{"type":"open_url","url":"file:///etc/passwd"}}]}"#,
        );
        assert!(p.validate().is_err());

        let p = plan_from(
            r#"{"title":"x","steps":[{"title":"a","action":{"type":"download","url":"https://a/b","file":"../evil.exe"}}]}"#,
        );
        assert!(p.validate().is_err());
    }

    #[test]
    fn rejects_empty_and_oversized_plans() {
        assert!(plan_from(r#"{"title":"","steps":[]}"#).validate().is_err());

        let step = r#"{"title":"s","action":{"type":"wait","ms":1}}"#;
        let many = format!(
            r#"{{"title":"t","steps":[{}]}}"#,
            vec![step; AutoPlan::MAX_STEPS + 1].join(",")
        );
        assert!(plan_from(&many).validate().is_err());
    }
}
