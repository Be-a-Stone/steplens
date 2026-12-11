//! 脱敏规则：判断哪些输入不该被记录下来。

/// 只有带修饰键的快捷键才算"可记录的操作"。裸字符输入一律丢弃，
/// 避免把用户真正敲进去的敏感文本写进文档。
///
/// 同时识别 macOS 字形（⌘⌃⌥⇧）和 Windows 文本修饰键（Ctrl/Alt/Shift/Win），
/// 使各平台捕获层产出的 combo 字符串都能被同一套规则判断。
pub fn is_shortcut(combo: &str) -> bool {
    let c = combo.trim();
    if c.is_empty() {
        return false;
    }
    if c.contains('⌘') || c.contains('⌃') || c.contains('⌥') || c.contains('⇧') {
        return true;
    }
    // Windows 风格：按非字母数字切词，命中修饰键即算快捷键。
    let lower = c.to_ascii_lowercase();
    lower
        .split(|ch: char| !ch.is_ascii_alphanumeric())
        .any(|token| matches!(token, "ctrl" | "alt" | "shift" | "win" | "cmd" | "meta"))
}

/// 控件角色/名称看起来像密码输入时，返回 true，平台层据此强制遮罩。
pub fn looks_secret(role: &str, name: &str) -> bool {
    let role = role.to_ascii_lowercase();
    if role.contains("secure") || role.contains("password") {
        return true;
    }
    let name = name.to_lowercase();
    ["密码", "口令", "password", "passcode", "验证码", "verification code"]
        .iter()
        .any(|k| name.contains(k))
}

/// 常见敏感字段（末 4 位 / 身份证号 / 卡号），用于对 URL 或文本片段做轻量检测。
pub fn contains_sensitive_hint(text: &str) -> bool {
    let t = text.to_lowercase();
    ["身份证", "银行卡", "social security", "ssn", "card number", "cvv"]
        .iter()
        .any(|k| t.contains(k))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shortcut_detection() {
        assert!(is_shortcut("⌘S"));
        assert!(is_shortcut("⇧⌘T"));
        assert!(!is_shortcut("a"));
        assert!(!is_shortcut("abc"));
    }

    #[test]
    fn windows_shortcut_detection() {
        assert!(is_shortcut("Ctrl+S"));
        assert!(is_shortcut("Ctrl+Shift+T"));
        assert!(is_shortcut("Alt+F4"));
        assert!(is_shortcut("Win+R"));
        assert!(!is_shortcut("S"));
        assert!(!is_shortcut("Enter"));
    }

    #[test]
    fn secret_detection() {
        assert!(looks_secret("AXSecureTextField", ""));
        assert!(looks_secret("AXTextField", "登录密码"));
        assert!(!looks_secret("AXButton", "导出"));
    }
}