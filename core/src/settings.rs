//! 应用设置模型（跨平台、纯数据）。
//!
//! 持久化交由应用层（桌面端把 JSON 写到数据目录）。这里只定义结构、
//! 默认值、以及内置提示词模板。

use serde::{Deserialize, Deserializer, Serialize};

use crate::domain::AnnotationType;

/// 界面主题：跟随系统 / 浅色 / 深色。默认浅色。
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Theme {
    System,
    #[default]
    Light,
    Dark,
}

impl<'de> Deserialize<'de> for Theme {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: Deserializer<'de>,
    {
        // 未知值（例如旧预览版已移除的 forge）回退为浅色，避免整份设置读取失败。
        let raw = String::deserialize(deserializer)?;
        Ok(match raw.as_str() {
            "system" => Theme::System,
            "dark" => Theme::Dark,
            _ => Theme::Light,
        })
    }
}

/// 自动圈选形状：圆形（Ellipse）/ 方形（Rect）。
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AnnotationShape {
    #[default]
    Circle,
    Square,
}

impl AnnotationShape {
    pub fn to_annotation_type(self) -> AnnotationType {
        match self {
            AnnotationShape::Circle => AnnotationType::Ellipse,
            AnnotationShape::Square => AnnotationType::Rect,
        }
    }
}

/// 导出默认保存格式，与导出对话框的格式选项一致。
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ExportFormat {
    #[default]
    Html,
    Markdown,
    Both,
    Docx,
    Pdf,
}

impl<'de> Deserialize<'de> for ExportFormat {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: Deserializer<'de>,
    {
        // 未知值回退为默认的 HTML，避免整份设置读取失败。
        let raw = String::deserialize(deserializer)?;
        Ok(match raw.as_str() {
            "markdown" => ExportFormat::Markdown,
            "both" => ExportFormat::Both,
            "docx" => ExportFormat::Docx,
            "pdf" => ExportFormat::Pdf,
            _ => ExportFormat::Html,
        })
    }
}

/// AI 自动生成使用的浏览器方案：应用内置浏览器 / 系统默认浏览器。
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum BrowserSolution {
    #[default]
    Builtin,
    System,
}

impl<'de> Deserialize<'de> for BrowserSolution {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: Deserializer<'de>,
    {
        // 未知值回退为默认的内置浏览器，避免整份设置读取失败。
        let raw = String::deserialize(deserializer)?;
        Ok(match raw.as_str() {
            "system" => BrowserSolution::System,
            _ => BrowserSolution::Builtin,
        })
    }
}

/// 一条可复用的系统提示词模板。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PromptTemplate {
    pub id: String,
    pub name: String,
    pub body: String,
}

impl Default for PromptTemplate {
    fn default() -> Self {
        PromptTemplate { id: "default".into(), name: "默认".into(), body: default_prompt() }
    }
}

fn default_prompt() -> String {
    "你是操作文档撰写助手。根据给定的界面操作上下文，输出严格 JSON（不要多余文字）：\
     {\"title\":\"简短动作标题，不超过 20 字\",\"description\":\"一句话说明，不超过 60 字\"}。"
        .to_string()
}

fn default_prompts() -> Vec<PromptTemplate> {
    vec![
        PromptTemplate {
            id: "default".into(),
            name: "默认".into(),
            body: default_prompt(),
        },
        PromptTemplate {
            id: "concise".into(),
            name: "极简".into(),
            body: "用最精炼的中文描述这一步操作。输出严格 JSON：\
                   {\"title\":\"不超过 12 字\",\"description\":\"不超过 30 字\"}。"
                .into(),
        },
        PromptTemplate {
            id: "detailed".into(),
            name: "详细".into(),
            body: "以面向新手的口吻描述这一步操作，点明控件所在位置。输出严格 JSON：\
                   {\"title\":\"不超过 24 字\",\"description\":\"不超过 100 字\"}。"
                .into(),
        },
    ]
}

/// AI 文案生成配置。默认关闭，关闭时使用规则文案。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AiSettings {
    pub enabled: bool,
    pub endpoint: String,
    pub api_key: String,
    pub model: String,
    /// 当前选中的提示词模板 id。
    pub prompt_id: String,
    pub prompts: Vec<PromptTemplate>,
}

impl Default for AiSettings {
    fn default() -> Self {
        AiSettings {
            enabled: false,
            // 默认预设 DeepSeek；仅在无 settings.json 时生效，不覆盖用户已保存配置。
            endpoint: "https://api.deepseek.com/v1/chat/completions".into(),
            api_key: String::new(),
            model: "deepseek-chat".into(),
            prompt_id: "default".into(),
            prompts: default_prompts(),
        }
    }
}

/// 全局快捷键配置（平台各自的加速键字符串）。
/// 旧版 settings.json 缺失新增字段时按默认值补齐。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct HotkeySettings {
    pub start: String,
    pub stop: String,
    /// 新建手动录制文档。
    pub new_doc: String,
    /// 新建 AI 自动生成文档（进入 AI 自动生成流程）。
    pub new_ai: String,
    /// 快速显示或隐藏 StepLens 主窗口。
    pub toggle_window: String,
    /// 录制中启动当前屏幕标注编辑。
    pub annotate: String,
}

impl Default for HotkeySettings {
    fn default() -> Self {
        HotkeySettings {
            start: "Ctrl+Shift+F9".into(),
            stop: "Ctrl+Shift+F10".into(),
            new_doc: "Ctrl+Shift+F8".into(),
            new_ai: "Ctrl+Shift+F7".into(),
            toggle_window: "Ctrl+Shift+F11".into(),
            annotate: "Ctrl+Shift+F6".into(),
        }
    }
}

impl HotkeySettings {
    /// macOS 默认快捷键：使用 Command（⌘）+ Shift（⇧）+ 功能键，符合 macOS 习惯。
    pub fn macos_defaults() -> Self {
        HotkeySettings {
            start: "Command+Shift+F9".into(),
            stop: "Command+Shift+F10".into(),
            new_doc: "Command+Shift+F8".into(),
            new_ai: "Command+Shift+F7".into(),
            toggle_window: "Command+Shift+F11".into(),
            annotate: "Command+Shift+F6".into(),
        }
    }

    /// 兼容旧版 macOS 配置：逐项将仍为旧默认值（Ctrl+Shift+F*）的字段迁移为 macOS 默认值，
    /// 用户自定义过的快捷键保持不变。Windows 端不调用此方法。
    pub fn migrate_legacy_macos_defaults(&mut self) {
        let legacy = HotkeySettings::default();
        let mac = HotkeySettings::macos_defaults();
        let pairs: [(&mut String, &str, &str); 6] = [
            (&mut self.start, &legacy.start, &mac.start),
            (&mut self.stop, &legacy.stop, &mac.stop),
            (&mut self.new_doc, &legacy.new_doc, &mac.new_doc),
            (&mut self.new_ai, &legacy.new_ai, &mac.new_ai),
            (&mut self.toggle_window, &legacy.toggle_window, &mac.toggle_window),
            (&mut self.annotate, &legacy.annotate, &mac.annotate),
        ];
        for (field, old, new) in pairs {
            if field.eq_ignore_ascii_case(old) {
                *field = new.to_string();
            }
        }
    }
}

/// 应用内快捷键配置：仅在 StepLens 主窗口聚焦时生效，由前端按设置匹配键盘事件。
/// 与系统级「全局快捷键」分开配置与校验；空字符串表示停用该操作。
/// 旧版 settings.json 缺失该字段时按默认值补齐。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AppHotkeySettings {
    /// 打开命令面板。
    pub command_palette: String,
    /// 快速打开文档 / 设置分类 / 插件。
    pub quick_open: String,
    /// 新建文档。
    pub new_doc: String,
    /// 关闭当前标签页。
    pub close_tab: String,
    /// 切换主侧栏。
    pub toggle_sidebar: String,
    /// 切换底部面板。
    pub toggle_panel: String,
    /// 打开 / 关闭右侧内置浏览器面板。
    pub toggle_browser: String,
    /// 开始 / 停止录制当前文档。
    pub toggle_recording: String,
    /// 打开欢迎页。
    pub open_welcome: String,
    /// 打开源代码管理视图。
    pub open_git: String,
    /// 打开插件视图。
    pub open_plugins: String,
    /// 打开设置。
    pub open_settings: String,
    /// 切换浅色 / 深色主题。
    pub toggle_theme: String,
}

impl Default for AppHotkeySettings {
    fn default() -> Self {
        AppHotkeySettings {
            command_palette: "Ctrl+Shift+P".into(),
            quick_open: "Ctrl+P".into(),
            new_doc: "Ctrl+N".into(),
            close_tab: "Ctrl+W".into(),
            toggle_sidebar: "Ctrl+B".into(),
            toggle_panel: "Ctrl+J".into(),
            toggle_browser: "Ctrl+Shift+B".into(),
            toggle_recording: "Ctrl+Alt+R".into(),
            open_welcome: "Ctrl+Alt+W".into(),
            open_git: "Ctrl+Shift+G".into(),
            open_plugins: "Ctrl+Shift+X".into(),
            open_settings: "Ctrl+,".into(),
            toggle_theme: "Ctrl+Alt+T".into(),
        }
    }
}

impl AppHotkeySettings {
    /// macOS 默认应用内快捷键：沿用 VS Code 习惯，使用 Command。
    pub fn macos_defaults() -> Self {
        AppHotkeySettings {
            command_palette: "Command+Shift+P".into(),
            quick_open: "Command+P".into(),
            new_doc: "Command+N".into(),
            close_tab: "Command+W".into(),
            toggle_sidebar: "Command+B".into(),
            toggle_panel: "Command+J".into(),
            toggle_browser: "Command+Shift+B".into(),
            toggle_recording: "Command+Option+R".into(),
            open_welcome: "Command+Option+W".into(),
            open_git: "Command+Shift+G".into(),
            open_plugins: "Command+Shift+X".into(),
            open_settings: "Command+,".into(),
            toggle_theme: "Command+Option+T".into(),
        }
    }

    /// 兼容旧版 macOS 配置：将仍为 Windows 默认值的字段迁移为 macOS 默认值。
    pub fn migrate_legacy_macos_defaults(&mut self) {
        let legacy = AppHotkeySettings::default();
        let mac = AppHotkeySettings::macos_defaults();
        let pairs: [(&mut String, &str, &str); 13] = [
            (&mut self.command_palette, &legacy.command_palette, &mac.command_palette),
            (&mut self.quick_open, &legacy.quick_open, &mac.quick_open),
            (&mut self.new_doc, &legacy.new_doc, &mac.new_doc),
            (&mut self.close_tab, &legacy.close_tab, &mac.close_tab),
            (&mut self.toggle_sidebar, &legacy.toggle_sidebar, &mac.toggle_sidebar),
            (&mut self.toggle_panel, &legacy.toggle_panel, &mac.toggle_panel),
            (&mut self.toggle_browser, &legacy.toggle_browser, &mac.toggle_browser),
            (&mut self.toggle_recording, &legacy.toggle_recording, &mac.toggle_recording),
            (&mut self.open_welcome, &legacy.open_welcome, &mac.open_welcome),
            (&mut self.open_git, &legacy.open_git, &mac.open_git),
            (&mut self.open_plugins, &legacy.open_plugins, &mac.open_plugins),
            (&mut self.open_settings, &legacy.open_settings, &mac.open_settings),
            (&mut self.toggle_theme, &legacy.toggle_theme, &mac.toggle_theme),
        ];
        for (field, old, new) in pairs {
            if field.eq_ignore_ascii_case(old) {
                *field = new.to_string();
            }
        }
    }
}

/// 代理模式：不使用代理（直连）/ 使用系统代理 / 手动代理 / 自动配置脚本（PAC）。
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ProxyMode {
    #[default]
    None,
    System,
    Manual,
    Pac,
}

impl<'de> Deserialize<'de> for ProxyMode {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: Deserializer<'de>,
    {
        // 未知值回退为直连，避免整份设置读取失败。
        let raw = String::deserialize(deserializer)?;
        Ok(match raw.trim().to_lowercase().as_str() {
            "system" => ProxyMode::System,
            "manual" => ProxyMode::Manual,
            "pac" => ProxyMode::Pac,
            _ => ProxyMode::None,
        })
    }
}

/// 网络配置（版本检查、更新下载与其它网络请求使用）。
/// 旧版 settings.json 缺失该字段时按默认值（直连）补齐。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct NetworkSettings {
    /// 代理模式；默认不使用代理（直连）。
    pub proxy_mode: ProxyMode,
    /// 手动代理协议（当前支持 http）。
    pub manual_protocol: String,
    /// 手动代理地址（主机名或 IP）。
    pub manual_host: String,
    /// 手动代理端口。
    pub manual_port: u16,
    /// 手动代理用户名（可选）。
    pub manual_username: String,
    /// 手动代理密码（可选）。
    pub manual_password: String,
    /// PAC 自动配置脚本地址。
    pub pac_url: String,
}

impl Default for NetworkSettings {
    fn default() -> Self {
        NetworkSettings {
            proxy_mode: ProxyMode::None,
            manual_protocol: "http".into(),
            manual_host: String::new(),
            manual_port: 8080,
            manual_username: String::new(),
            manual_password: String::new(),
            pac_url: String::new(),
        }
    }
}

/// 录制悬浮窗（悬浮球）配置。
/// 旧版 settings.json 缺失该字段时按默认值补齐，不影响其它配置。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct OverlaySettings {
    /// 录制时是否显示悬浮球。
    pub enabled: bool,
    /// 悬浮球上是否显示录制时长。
    pub show_elapsed: bool,
    /// 悬浮球上是否显示已记录步骤数量。
    pub show_steps: bool,
    /// 一段时间未使用后是否自动吸附到屏幕边缘。
    pub auto_snap: bool,
    /// 自动贴边等待时长（秒）。
    pub snap_delay_secs: u32,
}

impl Default for OverlaySettings {
    fn default() -> Self {
        OverlaySettings {
            enabled: true,
            show_elapsed: true,
            show_steps: true,
            auto_snap: true,
            snap_delay_secs: 5,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub annotation_shape: AnnotationShape,
    pub ai: AiSettings,
    pub hotkeys: HotkeySettings,
    /// 应用内快捷键（仅主窗口聚焦时生效）。
    pub app_hotkeys: AppHotkeySettings,
    /// 主题；旧 settings.json 缺失该字段时按默认（浅色）补齐，不影响其它配置。
    pub theme: Theme,
    /// 默认导出目录；空串表示由平台解析为系统「下载」文件夹。
    pub export_dir: String,
    /// 默认保存格式；旧 settings.json 缺失该字段时按默认（HTML）补齐。
    pub export_format: ExportFormat,
    /// AI 自动生成的浏览器方案；旧 settings.json 缺失该字段时按默认（内置浏览器）补齐。
    pub browser: BrowserSolution,
    /// 上次已读的版本号；为空或与当前版本不同则启动时弹更新提示。
    pub last_seen_version: String,
    /// 录制悬浮窗（悬浮球）配置。
    pub overlay: OverlaySettings,
    /// 网络代理配置；旧 settings.json 缺失时默认直连。
    pub network: NetworkSettings,
    /// 「AI 自动生成处于测试阶段」提示是否已选择「下次不提示」；旧配置缺失默认 false。
    pub ai_auto_test_dismissed: bool,
    /// 首次进入引导是否已完成（完成或跳过均不再自动弹出）；旧配置缺失默认 false。
    pub onboarding_completed: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            annotation_shape: AnnotationShape::Circle,
            ai: AiSettings::default(),
            hotkeys: HotkeySettings::default(),
            app_hotkeys: AppHotkeySettings::default(),
            theme: Theme::Light,
            export_dir: String::new(),
            export_format: ExportFormat::Html,
            browser: BrowserSolution::Builtin,
            last_seen_version: String::new(),
            overlay: OverlaySettings::default(),
            network: NetworkSettings::default(),
            ai_auto_test_dismissed: false,
            onboarding_completed: false,
        }
    }
}

impl Settings {
    /// 当前选中模板的系统提示词；缺失时回退到内置默认模板。
    pub fn prompt_body(&self) -> String {
        self.ai
            .prompts
            .iter()
            .find(|p| p.id == self.ai.prompt_id)
            .map(|p| p.body.clone())
            .filter(|b| !b.trim().is_empty())
            .unwrap_or_else(default_prompt)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ai_defaults_to_deepseek() {
        let ai = AiSettings::default();
        assert_eq!(ai.endpoint, "https://api.deepseek.com/v1/chat/completions");
        assert_eq!(ai.model, "deepseek-chat");
        assert!(!ai.enabled);
        assert!(ai.api_key.is_empty());
    }

    #[test]
    fn theme_defaults_to_light_and_backfills_missing_field() {
        assert_eq!(Settings::default().theme, Theme::Light);

        // 旧文件没有 theme 字段：应补为默认浅色，且保留其它已保存配置。
        let json = r#"{
            "annotationShape": "square",
            "ai": { "enabled": true, "endpoint": "x", "apiKey": "k", "model": "m",
                    "promptId": "default", "prompts": [] },
            "hotkeys": { "start": "Ctrl+Shift+F9", "stop": "Ctrl+Shift+F10" }
        }"#;
        let s: Settings = serde_json::from_str(json).unwrap();
        assert_eq!(s.theme, Theme::Light);
        assert_eq!(s.annotation_shape, AnnotationShape::Square);
        assert_eq!(s.ai.endpoint, "x");
        // 旧配置缺失 export_dir：默认空串（由桌面端解析为系统下载目录）。
        assert!(s.export_dir.is_empty());
        // 旧配置缺失 export_format：默认 HTML。
        assert_eq!(s.export_format, ExportFormat::Html);
        // 旧配置缺失 browser：默认内置浏览器。
        assert_eq!(s.browser, BrowserSolution::Builtin);
        // 旧配置缺失 last_seen_version：默认空串。
        assert!(s.last_seen_version.is_empty());
        // 旧配置缺失 overlay：默认显示悬浮球、显示时长与步骤数、开启自动贴边（5 秒）。
        assert!(s.overlay.enabled);
        assert!(s.overlay.show_elapsed);
        assert!(s.overlay.show_steps);
        assert!(s.overlay.auto_snap);
        assert_eq!(s.overlay.snap_delay_secs, 5);
        // 旧配置缺失 network：默认直连、端口 8080、无代理地址/PAC。
        assert_eq!(s.network.proxy_mode, ProxyMode::None);
        assert_eq!(s.network.manual_protocol, "http");
        assert!(s.network.manual_host.is_empty());
        assert_eq!(s.network.manual_port, 8080);
        assert!(s.network.manual_username.is_empty());
        assert!(s.network.manual_password.is_empty());
        assert!(s.network.pac_url.is_empty());
    }

    #[test]
    fn network_settings_roundtrip_and_backfill() {
        let mut settings = Settings::default();
        settings.network.proxy_mode = ProxyMode::Manual;
        settings.network.manual_protocol = "http".into();
        settings.network.manual_host = "127.0.0.1".into();
        settings.network.manual_port = 7890;
        settings.network.manual_username = "user".into();
        settings.network.manual_password = "pass".into();
        settings.network.pac_url = "https://example.com/proxy.pac".into();
        let json = serde_json::to_string(&settings).unwrap();
        assert!(json.contains("\"proxyMode\":\"manual\""));
        assert!(json.contains("\"manualHost\":\"127.0.0.1\""));
        assert!(json.contains("\"manualPort\":7890"));
        assert!(json.contains("\"pacUrl\":\"https://example.com/proxy.pac\""));
        let back: Settings = serde_json::from_str(&json).unwrap();
        assert_eq!(back.network.proxy_mode, ProxyMode::Manual);
        assert_eq!(back.network.manual_host, "127.0.0.1");
        assert_eq!(back.network.manual_port, 7890);
        assert_eq!(back.network.manual_username, "user");
        assert_eq!(back.network.manual_password, "pass");

        for (mode, raw) in [
            (ProxyMode::None, "none"),
            (ProxyMode::System, "system"),
            (ProxyMode::Manual, "manual"),
            (ProxyMode::Pac, "pac"),
        ] {
            let s = Settings { network: NetworkSettings { proxy_mode: mode, ..NetworkSettings::default() }, ..Settings::default() };
            let j = serde_json::to_string(&s).unwrap();
            assert!(j.contains(&format!("\"proxyMode\":\"{raw}\"")));
        }
        let invalid: Settings = serde_json::from_str(r#"{"network":{"proxyMode":"firefox"}}"#).unwrap();
        assert_eq!(invalid.network.proxy_mode, ProxyMode::None);
        // 部分字段回填。
        let partial: Settings =
            serde_json::from_str(r#"{"network":{"proxyMode":"pac","pacUrl":"http://127.0.0.1/p.pac"}}"#).unwrap();
        assert_eq!(partial.network.proxy_mode, ProxyMode::Pac);
        assert_eq!(partial.network.pac_url, "http://127.0.0.1/p.pac");
        assert_eq!(partial.network.manual_port, 8080);
    }

    #[test]
    fn overlay_settings_roundtrip_and_backfill() {
        let mut settings = Settings::default();
        settings.overlay.enabled = false;
        settings.overlay.show_elapsed = false;
        settings.overlay.show_steps = false;
        settings.overlay.auto_snap = false;
        settings.overlay.snap_delay_secs = 12;
        let json = serde_json::to_string(&settings).unwrap();
        assert!(json.contains("\"enabled\":false"));
        assert!(json.contains("\"showElapsed\":false"));
        assert!(json.contains("\"showSteps\":false"));
        assert!(json.contains("\"autoSnap\":false"));
        assert!(json.contains("\"snapDelaySecs\":12"));
        let back: Settings = serde_json::from_str(&json).unwrap();
        assert!(!back.overlay.enabled);
        assert!(!back.overlay.show_elapsed);
        assert!(!back.overlay.show_steps);
        assert!(!back.overlay.auto_snap);
        assert_eq!(back.overlay.snap_delay_secs, 12);

        // 旧配置仅有部分悬浮窗字段：缺失项按默认补齐。
        let partial: Settings =
            serde_json::from_str(r#"{"overlay":{"snapDelaySecs":9}}"#).unwrap();
        assert!(partial.overlay.enabled);
        assert!(partial.overlay.auto_snap);
        assert_eq!(partial.overlay.snap_delay_secs, 9);
    }

    #[test]
    fn browser_solution_roundtrips_and_unknown_falls_back_to_builtin() {
        for (browser, raw) in [
            (BrowserSolution::Builtin, "builtin"),
            (BrowserSolution::System, "system"),
        ] {
            let s = Settings { browser, ..Settings::default() };
            let json = serde_json::to_string(&s).unwrap();
            assert!(json.contains(&format!("\"browser\":\"{raw}\"")));
            let back: Settings = serde_json::from_str(&json).unwrap();
            assert_eq!(back.browser, browser);
        }

        let invalid: Settings = serde_json::from_str(r#"{"browser":"firefox"}"#).unwrap();
        assert_eq!(invalid.browser, BrowserSolution::Builtin);
    }

    #[test]
    fn export_format_roundtrips_and_unknown_falls_back_to_html() {
        for (format, raw) in [
            (ExportFormat::Html, "html"),
            (ExportFormat::Markdown, "markdown"),
            (ExportFormat::Both, "both"),
            (ExportFormat::Docx, "docx"),
            (ExportFormat::Pdf, "pdf"),
        ] {
            let s = Settings { export_format: format, ..Settings::default() };
            let json = serde_json::to_string(&s).unwrap();
            assert!(json.contains(&format!("\"exportFormat\":\"{raw}\"")));
            let back: Settings = serde_json::from_str(&json).unwrap();
            assert_eq!(back.export_format, format);
        }

        let invalid: Settings = serde_json::from_str(r#"{"exportFormat":"bmp"}"#).unwrap();
        assert_eq!(invalid.export_format, ExportFormat::Html);
    }

    #[test]
    fn hotkeys_backfill_new_fields_and_defaults_do_not_conflict() {
        // 旧配置仅有 start / stop：新增字段按默认值补齐。
        let legacy = r#"{
            "hotkeys": { "start": "Ctrl+Shift+F9", "stop": "Ctrl+Shift+F10" }
        }"#;
        let s: Settings = serde_json::from_str(legacy).unwrap();
        let d = HotkeySettings::default();
        assert_eq!(s.hotkeys.start, "Ctrl+Shift+F9");
        assert_eq!(s.hotkeys.stop, "Ctrl+Shift+F10");
        assert_eq!(s.hotkeys.new_doc, d.new_doc);
        assert_eq!(s.hotkeys.new_ai, d.new_ai);
        assert_eq!(s.hotkeys.toggle_window, d.toggle_window);
        assert_eq!(s.hotkeys.annotate, d.annotate);

        // 默认快捷键互不冲突且均可解析所需格式。
        let vals = [&d.start, &d.stop, &d.new_doc, &d.new_ai, &d.toggle_window, &d.annotate];
        let mut set = std::collections::HashSet::new();
        for v in vals {
            assert!(set.insert(v.to_lowercase()), "默认快捷键冲突：{v}");
        }
        // 新配置序列化/反序列化字段名一致（camelCase）。
        let json = serde_json::to_string(&s).unwrap();
        assert!(json.contains("\"newDoc\":\"Ctrl+Shift+F8\""));
        assert!(json.contains("\"newAi\":\"Ctrl+Shift+F7\""));
        assert!(json.contains("\"toggleWindow\":\"Ctrl+Shift+F11\""));
        assert!(json.contains("\"annotate\":\"Ctrl+Shift+F6\""));
        let back: Settings = serde_json::from_str(&json).unwrap();
        assert_eq!(back.hotkeys.new_doc, d.new_doc);
        assert_eq!(back.hotkeys.new_ai, d.new_ai);
        assert_eq!(back.hotkeys.toggle_window, d.toggle_window);
        assert_eq!(back.hotkeys.annotate, d.annotate);
    }

    #[test]
    fn ai_auto_test_dismissed_defaults_false_and_roundtrips() {
        let s = Settings::default();
        assert!(!s.ai_auto_test_dismissed);
        let legacy: Settings = serde_json::from_str(r#"{"theme":"light"}"#).unwrap();
        assert!(!legacy.ai_auto_test_dismissed);
        let mut custom = Settings::default();
        custom.ai_auto_test_dismissed = true;
        let json = serde_json::to_string(&custom).unwrap();
        assert!(json.contains("\"aiAutoTestDismissed\":true"));
        let back: Settings = serde_json::from_str(&json).unwrap();
        assert!(back.ai_auto_test_dismissed);
    }

    #[test]
    fn onboarding_completed_defaults_false_and_roundtrips() {
        let s = Settings::default();
        assert!(!s.onboarding_completed);
        let legacy: Settings = serde_json::from_str(r#"{"theme":"light"}"#).unwrap();
        assert!(!legacy.onboarding_completed);
        let mut custom = Settings::default();
        custom.onboarding_completed = true;
        let json = serde_json::to_string(&custom).unwrap();
        assert!(json.contains("\"onboardingCompleted\":true"));
        let back: Settings = serde_json::from_str(&json).unwrap();
        assert!(back.onboarding_completed);
    }

    #[test]
    fn app_hotkeys_backfill_defaults_and_roundtrip() {
        let legacy: Settings = serde_json::from_str(r#"{"theme":"light"}"#).unwrap();
        let d = AppHotkeySettings::default();
        assert_eq!(legacy.app_hotkeys.command_palette, "Ctrl+Shift+P");
        assert_eq!(legacy.app_hotkeys.toggle_browser, "Ctrl+Shift+B");
        assert_eq!(legacy.app_hotkeys.open_settings, "Ctrl+,");
        // 默认值互不冲突。
        let vals = [
            &d.command_palette,
            &d.quick_open,
            &d.new_doc,
            &d.close_tab,
            &d.toggle_sidebar,
            &d.toggle_panel,
            &d.toggle_browser,
            &d.toggle_recording,
            &d.open_welcome,
            &d.open_git,
            &d.open_plugins,
            &d.open_settings,
            &d.toggle_theme,
        ];
        let mut set = std::collections::HashSet::new();
        for v in vals {
            assert!(set.insert(v.to_lowercase()), "应用内默认快捷键冲突：{v}");
        }
        // 序列化字段名为 camelCase，并可往返。
        let mut custom = Settings::default();
        custom.app_hotkeys.toggle_browser = "Ctrl+Shift+E".into();
        let json = serde_json::to_string(&custom).unwrap();
        assert!(json.contains("\"appHotkeys\""));
        assert!(json.contains("\"toggleBrowser\":\"Ctrl+Shift+E\""));
        let back: Settings = serde_json::from_str(&json).unwrap();
        assert_eq!(back.app_hotkeys.toggle_browser, "Ctrl+Shift+E");
        assert_eq!(back.app_hotkeys.command_palette, "Ctrl+Shift+P");
    }

    #[test]
    fn macos_app_hotkeys_defaults_and_legacy_migration() {
        let mac = AppHotkeySettings::macos_defaults();
        assert_eq!(mac.command_palette, "Command+Shift+P");
        assert_eq!(mac.open_settings, "Command+,");
        assert_eq!(mac.toggle_browser, "Command+Shift+B");
        let mut legacy = AppHotkeySettings::default();
        legacy.quick_open = "Alt+Shift+O".into();
        legacy.migrate_legacy_macos_defaults();
        assert_eq!(legacy.quick_open, "Alt+Shift+O");
        assert_eq!(legacy.command_palette, "Command+Shift+P");
        let snapshot = serde_json::to_string(&legacy).unwrap();
        legacy.migrate_legacy_macos_defaults();
        assert_eq!(serde_json::to_string(&legacy).unwrap(), snapshot);
    }

    #[test]
    fn macos_default_hotkeys_and_legacy_migration() {
        let mac = HotkeySettings::macos_defaults();
        assert_eq!(mac.start, "Command+Shift+F9");
        assert_eq!(mac.stop, "Command+Shift+F10");
        assert_eq!(mac.new_doc, "Command+Shift+F8");
        assert_eq!(mac.new_ai, "Command+Shift+F7");
        assert_eq!(mac.toggle_window, "Command+Shift+F11");
        assert_eq!(mac.annotate, "Command+Shift+F6");
        // 默认值互不冲突。
        let mut set = std::collections::HashSet::new();
        for v in [&mac.start, &mac.stop, &mac.new_doc, &mac.new_ai, &mac.toggle_window, &mac.annotate] {
            assert!(set.insert(v.to_lowercase()), "macOS 默认快捷键冲突：{v}");
        }
        // 旧版默认 Ctrl+Shift+F* 迁移为 Command+Shift+F*，自定义值保留。
        let mut legacy = HotkeySettings::default();
        legacy.start = "Command+Option+R".into();
        legacy.migrate_legacy_macos_defaults();
        assert_eq!(legacy.start, "Command+Option+R");
        assert_eq!(legacy.stop, "Command+Shift+F10");
        assert_eq!(legacy.annotate, "Command+Shift+F6");
        // 已迁移的配置再次迁移保持不变。
        let snapshot = serde_json::to_string(&legacy).unwrap();
        legacy.migrate_legacy_macos_defaults();
        assert_eq!(serde_json::to_string(&legacy).unwrap(), snapshot);
        // Windows 默认值保持不变。
        let win = HotkeySettings::default();
        assert_eq!(win.start, "Ctrl+Shift+F9");
        assert_eq!(win.annotate, "Ctrl+Shift+F6");
    }

    #[test]
    fn supported_themes_roundtrip_and_legacy_forge_falls_back_to_light() {
        for (theme, raw) in [
            (Theme::System, "system"),
            (Theme::Light, "light"),
            (Theme::Dark, "dark"),
        ] {
            let s = Settings { theme, ..Settings::default() };
            let json = serde_json::to_string(&s).unwrap();
            assert!(json.contains(&format!("\"theme\":\"{raw}\"")));
            let back: Settings = serde_json::from_str(&json).unwrap();
            assert_eq!(back.theme, theme);
        }

        // 预览版 1.0.0-preview.5 的旧配置可能保存了已移除的 forge：
        // 应回退为浅色，且保留其它已保存设置。
        let legacy = r#"{
            "theme": "forge",
            "annotationShape": "square",
            "exportDir": "D:/exports"
        }"#;
        let s: Settings = serde_json::from_str(legacy).unwrap();
        assert_eq!(s.theme, Theme::Light);
        assert_eq!(s.annotation_shape, AnnotationShape::Square);
        assert_eq!(s.export_dir, "D:/exports");
    }
}