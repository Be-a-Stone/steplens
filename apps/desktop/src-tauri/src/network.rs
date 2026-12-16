//! 网络配置：按设置（直连 / 系统代理 / 手动代理 / PAC）为 ureq 请求构造 Agent。
//!
//! 旧版设置缺失 network 字段时由 [`NetworkSettings::default`] 补齐为直连；
//! 保存前调用 [`validate_settings`] 给出明确错误，请求时再次校验避免绕过 UI。

#[cfg(not(windows))]
use std::time::Duration;

use steplens_core::settings::{NetworkSettings, ProxyMode};

/// 校验网络配置；无效时返回可直接展示给用户的中文错误。
pub fn validate_settings(net: &NetworkSettings) -> Result<(), String> {
    match net.proxy_mode {
        ProxyMode::None | ProxyMode::System => Ok(()),
        ProxyMode::Manual => {
            manual_proxy_url(net)?;
            Ok(())
        }
        ProxyMode::Pac => {
            validate_pac_url(&net.pac_url)?;
            Ok(())
        }
    }
}

fn validate_pac_url(url: &str) -> Result<String, String> {
    let u = url.trim();
    if u.is_empty() {
        return Err("自动配置脚本无效：请填写 PAC 脚本地址".into());
    }
    if !(u.starts_with("http://") || u.starts_with("https://")) {
        return Err("自动配置脚本无效：地址需以 http:// 或 https:// 开头".into());
    }
    Ok(u.to_string())
}

/// 手动代理地址校验并拼成 ureq 可用的 `http://[user:pass@]host:port`。
pub fn manual_proxy_url(net: &NetworkSettings) -> Result<String, String> {
    let host = net.manual_host.trim();
    if host.is_empty() {
        return Err("手动代理配置无效：请填写代理地址".into());
    }
    if host.chars().any(|c| c.is_whitespace())
        || host.contains('/')
        || host.contains('@')
        || host.contains('\\')
    {
        return Err("手动代理配置无效：代理地址格式不正确（只填写主机名或 IP）".into());
    }
    let protocol = net.manual_protocol.trim().to_lowercase();
    if !protocol.is_empty() && protocol != "http" {
        return Err(format!(
            "手动代理配置无效：暂不支持「{}」协议，请使用 HTTP 代理（支持通过 CONNECT 访问 HTTPS 目标）",
            protocol
        ));
    }
    if net.manual_port == 0 {
        return Err("手动代理配置无效：端口必须在 1–65535 之间".into());
    }
    let user = net.manual_username.trim();
    let pass = net.manual_password.as_str();
    if user.contains('@') || pass.contains('@') {
        return Err("手动代理配置无效：用户名或密码不能包含 @ 字符".into());
    }
    if user.contains(':') {
        return Err("手动代理配置无效：用户名不能包含 : 字符".into());
    }
    let creds = if user.is_empty() && pass.is_empty() {
        String::new()
    } else {
        format!("{user}:{pass}@")
    };
    Ok(format!("http://{creds}{host}:{}", net.manual_port))
}

fn normalize_http_proxy(raw: &str) -> Result<String, String> {
    let p = raw.trim().trim_end_matches('/');
    if p.is_empty() {
        return Err("代理配置无效：代理地址为空".into());
    }
    let lower = p.to_ascii_lowercase();
    if lower.starts_with("socks") {
        return Err(format!(
            "代理配置无效：当前暂不支持 SOCKS 代理（{p}），请改用 HTTP 代理"
        ));
    }
    if lower.starts_with("https://") {
        return Err(format!(
            "代理配置无效：暂不支持 HTTPS 协议代理（{p}），请使用 HTTP 代理地址"
        ));
    }
    if lower.starts_with("http://") {
        Ok(format!("http://{}", &p[7..]))
    } else {
        Ok(format!("http://{p}"))
    }
}

/// 解析 WinHTTP / PAC 返回的代理串，如 `PROXY 127.0.0.1:7890; DIRECT` 或 `DIRECT`。
pub fn parse_winhttp_proxy_string(raw: &str) -> Result<Option<String>, String> {
    let mut socks: Option<String> = None;
    let raw = raw.trim();
    if raw.is_empty() {
        return Ok(None);
    }
    // WinHttpGetProxyForUrl 返回的通常是裸的 `host:port`（无 PROXY 前缀）。
    if !raw.contains(char::is_whitespace) {
        for part in raw.split(';') {
            let p = part.trim();
            if p.is_empty() || p.eq_ignore_ascii_case("DIRECT") {
                continue;
            }
            let addr = p.split('=').last().unwrap_or(p).trim();
            if addr.eq_ignore_ascii_case("DIRECT") || addr.is_empty() {
                continue;
            }
            return Ok(Some(normalize_http_proxy(addr)?));
        }
        return Ok(None);
    }
    for part in raw.split(';') {
        let p = part.trim();
        if p.is_empty() {
            continue;
        }
        let mut it = p.split_whitespace();
        let first_tok = it.next().unwrap_or("").trim();
        let kind = first_tok.to_ascii_uppercase();
        let addr = it.next().unwrap_or("").trim();
        if !matches!(
            kind.as_str(),
            "DIRECT" | "PROXY" | "HTTP" | "HTTPS" | "SOCKS" | "SOCKS4" | "SOCKS5"
        ) {
            if first_tok.contains(':') {
                return Ok(Some(normalize_http_proxy(first_tok)?));
            }
            continue;
        }
        match kind.as_str() {
            "DIRECT" => continue,
            "PROXY" | "HTTP" => {
                if addr.is_empty() {
                    return Err("代理配置无效：代理服务器地址为空".into());
                }
                return Ok(Some(normalize_http_proxy(addr)?));
            }
            "SOCKS" | "SOCKS4" | "SOCKS5" => {
                if socks.is_none() {
                    socks = Some(p.to_string());
                }
            }
            "HTTPS" => {
                return Err(
                    "代理配置无效：PAC/系统代理返回了 HTTPS 协议代理，当前请改用 HTTP 代理".into(),
                );
            }
            _ => {}
        }
    }
    if let Some(s) = socks {
        return Err(format!(
            "代理配置无效：当前暂不支持 SOCKS 代理（{s}），请在系统/PAC 中改用 HTTP 代理"
        ));
    }
    Ok(None)
}

/// 解析 Windows IE/系统手动代理串，如 `http=127.0.0.1:7890;https=127.0.0.1:7890`。
pub fn parse_ie_proxy_string(raw: &str, target_url: &str) -> Result<Option<String>, String> {
    let want_https = target_url.trim().to_ascii_lowercase().starts_with("https://");
    let mut http: Option<String> = None;
    let mut https: Option<String> = None;
    let mut first: Option<String> = None;
    for seg in raw.split(';') {
        let seg = seg.trim();
        if seg.is_empty() {
            continue;
        }
        let (key, val) = match seg.split_once('=') {
            Some((k, v)) => (k.trim().to_ascii_lowercase(), v.trim().to_string()),
            None => ("".to_string(), seg.to_string()),
        };
        if val.is_empty() {
            continue;
        }
        if first.is_none() {
            first = Some(val.clone());
        }
        match key.as_str() {
            "http" => http = Some(val),
            "https" => https = Some(val),
            _ => {}
        }
    }
    let chosen = if want_https {
        https.or(http)
    } else {
        http.or(https)
    }
    .or(first);
    match chosen {
        Some(v) => Ok(Some(normalize_http_proxy(&v)?)),
        None => Ok(None),
    }
}

/// 为指定目标 URL 构造使用当前网络配置的 ureq Agent。
pub fn agent_for_url(net: &NetworkSettings, target_url: &str) -> Result<ureq::Agent, String> {
    validate_settings(net)?;
    let proxy_url: Option<String> = match net.proxy_mode {
        ProxyMode::None => None,
        ProxyMode::Manual => Some(manual_proxy_url(net)?),
        ProxyMode::System => resolve_system_proxy(target_url)?,
        ProxyMode::Pac => resolve_pac_proxy(net.pac_url.trim(), target_url)?,
    };
    let builder = ureq::AgentBuilder::new().try_proxy_from_env(false);
    match proxy_url {
        Some(p) => {
            let proxy = ureq::Proxy::new(&p)
                .map_err(|e| format!("代理配置无效（{p}）：{e}"))?;
            Ok(builder.proxy(proxy).build())
        }
        None => Ok(builder.build()),
    }
}

/// 获取 PAC 脚本地址对应的代理（Windows 使用 WinHTTP 自动解析）。
#[cfg(windows)]
pub fn resolve_pac_proxy(pac_url: &str, target_url: &str) -> Result<Option<String>, String> {
    winhttp::resolve_with_config_url(target_url, pac_url)
}

#[cfg(windows)]
pub fn resolve_system_proxy(target_url: &str) -> Result<Option<String>, String> {
    winhttp::resolve_system(target_url)
}

#[cfg(not(windows))]
pub fn resolve_pac_proxy(pac_url: &str, target_url: &str) -> Result<Option<String>, String> {
    // 非 Windows 简化实现：直接拉取 PAC 并寻找第一条 PROXY 指令。
    let _ = target_url;
    let agent = ureq::AgentBuilder::new().try_proxy_from_env(false).build();
    let text = agent
        .get(pac_url)
        .timeout(Duration::from_secs(15))
        .call()
        .map_err(|e| format!("获取 PAC 脚本失败：{e}"))?
        .into_string()
        .map_err(|e| format!("读取 PAC 脚本失败：{e}"))?;
    if let Some(pos) = text.find("PROXY ").or_else(|| text.find("HTTP ")) {
        let rest = &text[pos..];
        let token = rest
            .split_whitespace()
            .nth(1)
            .unwrap_or("")
            .trim_end_matches(|c: char| c == ';' || c == '"' || c == '\'');
        if !token.is_empty() {
            return Ok(Some(normalize_http_proxy(token)?));
        }
    }
    Ok(None)
}

#[cfg(not(windows))]
pub fn resolve_system_proxy(_target_url: &str) -> Result<Option<String>, String> {
    for key in [
        "HTTPS_PROXY",
        "https_proxy",
        "HTTP_PROXY",
        "http_proxy",
        "ALL_PROXY",
        "all_proxy",
    ] {
        if let Ok(v) = std::env::var(key) {
            if !v.trim().is_empty() {
                return Ok(Some(normalize_http_proxy(&v)?));
            }
        }
    }
    Ok(None)
}

#[cfg(windows)]
mod winhttp {
    use super::{parse_ie_proxy_string, parse_winhttp_proxy_string};
    use windows::core::{PCWSTR, PWSTR, BOOL};
    use windows::Win32::Foundation::{GlobalFree, HGLOBAL};
    use windows::Win32::Networking::WinHttp::{
        WinHttpCloseHandle, WinHttpGetIEProxyConfigForCurrentUser, WinHttpGetProxyForUrl,
        WinHttpOpen, WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, WINHTTP_AUTOPROXY_AUTO_DETECT,
        WINHTTP_AUTOPROXY_CONFIG_URL, WINHTTP_AUTOPROXY_OPTIONS, WINHTTP_AUTO_DETECT_TYPE_DHCP,
        WINHTTP_AUTO_DETECT_TYPE_DNS_A, WINHTTP_CURRENT_USER_IE_PROXY_CONFIG, WINHTTP_PROXY_INFO,
    };

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    unsafe fn pwstr_to_string(p: PWSTR) -> String {
        if p.0.is_null() {
            return String::new();
        }
        let mut len = 0usize;
        while *p.0.add(len) != 0 {
            len += 1;
        }
        String::from_utf16_lossy(std::slice::from_raw_parts(p.0, len))
    }

    unsafe fn free_pwstr(p: PWSTR) {
        if !p.0.is_null() {
            let _ = GlobalFree(Some(HGLOBAL(p.0 as *mut core::ffi::c_void)));
        }
    }

    unsafe fn get_proxy_for_url(
        target_url: &str,
        config_url: Option<&str>,
        auto_detect: bool,
    ) -> Result<Option<String>, String> {
        let agent_w = wide("StepLens");
        let session = WinHttpOpen(
            PCWSTR(agent_w.as_ptr()),
            WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
            PCWSTR::null(),
            PCWSTR::null(),
            0,
        );
        if session.is_null() {
            return Err("初始化系统代理检测失败（WinHTTP 会话创建失败）".into());
        }
        let config_w = config_url.map(wide);
        let mut opts = WINHTTP_AUTOPROXY_OPTIONS::default();
        if let Some(w) = &config_w {
            opts.dwFlags = WINHTTP_AUTOPROXY_CONFIG_URL;
            opts.lpszAutoConfigUrl = PCWSTR(w.as_ptr());
            opts.fAutoLogonIfChallenged = BOOL(1);
        } else if auto_detect {
            opts.dwFlags = WINHTTP_AUTOPROXY_AUTO_DETECT;
            opts.dwAutoDetectFlags = WINHTTP_AUTO_DETECT_TYPE_DHCP | WINHTTP_AUTO_DETECT_TYPE_DNS_A;
        }
        let target_w = wide(target_url);
        let mut info = WINHTTP_PROXY_INFO::default();
        let res = WinHttpGetProxyForUrl(
            session,
            PCWSTR(target_w.as_ptr()),
            &mut opts,
            &mut info,
        );
        let raw = pwstr_to_string(info.lpszProxy);
        free_pwstr(info.lpszProxy);
        free_pwstr(info.lpszProxyBypass);
        let _ = WinHttpCloseHandle(session);
        match res {
            Ok(()) => parse_winhttp_proxy_string(&raw),
            Err(e) => Err(format!("解析系统代理/PAC 脚本失败：{e}")),
        }
    }

    pub fn resolve_with_config_url(
        target_url: &str,
        config_url: &str,
    ) -> Result<Option<String>, String> {
        unsafe { get_proxy_for_url(target_url, Some(config_url), false) }
    }

    pub fn resolve_system(target_url: &str) -> Result<Option<String>, String> {
        unsafe {
            let mut cfg = WINHTTP_CURRENT_USER_IE_PROXY_CONFIG::default();
            WinHttpGetIEProxyConfigForCurrentUser(&mut cfg)
                .map_err(|e| format!("读取系统代理配置失败：{e}"))?;
            let auto_url = pwstr_to_string(cfg.lpszAutoConfigUrl);
            let manual = pwstr_to_string(cfg.lpszProxy);
            let auto_detect = cfg.fAutoDetect.as_bool();
            free_pwstr(cfg.lpszAutoConfigUrl);
            free_pwstr(cfg.lpszProxy);
            free_pwstr(cfg.lpszProxyBypass);
            if !auto_url.trim().is_empty() {
                return get_proxy_for_url(target_url, Some(auto_url.trim()), false);
            }
            if !manual.trim().is_empty() {
                return parse_ie_proxy_string(manual.trim(), target_url);
            }
            if auto_detect {
                return get_proxy_for_url(target_url, None, true);
            }
            Ok(None)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn manual_proxy_validation_and_url() {
        let mut net = NetworkSettings::default();
        assert_eq!(net.proxy_mode, ProxyMode::None);
        assert!(validate_settings(&net).is_ok());

        net.proxy_mode = ProxyMode::Manual;
        assert!(manual_proxy_url(&net).unwrap_err().contains("代理地址"));
        net.manual_host = "127.0.0.1".into();
        net.manual_port = 0;
        assert!(manual_proxy_url(&net).unwrap_err().contains("端口"));
        net.manual_port = 7890;
        assert_eq!(manual_proxy_url(&net).unwrap(), "http://127.0.0.1:7890");
        net.manual_username = "alice".into();
        net.manual_password = "secret".into();
        assert_eq!(
            manual_proxy_url(&net).unwrap(),
            "http://alice:secret@127.0.0.1:7890"
        );
        net.manual_password = "bad@pass".into();
        assert!(manual_proxy_url(&net).unwrap_err().contains("@"));
        net.manual_password.clear();
        net.manual_protocol = "socks5".into();
        assert!(manual_proxy_url(&net).unwrap_err().contains("socks5"));
    }

    #[test]
    fn pac_url_validation() {
        let mut net = NetworkSettings::default();
        net.proxy_mode = ProxyMode::Pac;
        assert!(validate_settings(&net).is_err());
        net.pac_url = "ftp://example.com/a.pac".into();
        assert!(validate_settings(&net).unwrap_err().contains("http"));
        net.pac_url = "http://127.0.0.1:8080/proxy.pac".into();
        assert!(validate_settings(&net).is_ok());
    }

    #[test]
    fn parses_winhttp_and_ie_proxy_strings() {
        assert_eq!(
            parse_winhttp_proxy_string("PROXY 127.0.0.1:7890; DIRECT").unwrap(),
            Some("http://127.0.0.1:7890".into())
        );
        assert_eq!(
            parse_winhttp_proxy_string("127.0.0.1:18082").unwrap(),
            Some("http://127.0.0.1:18082".into())
        );
        assert_eq!(
            parse_winhttp_proxy_string("127.0.0.1:18082; DIRECT").unwrap(),
            Some("http://127.0.0.1:18082".into())
        );
        assert_eq!(parse_winhttp_proxy_string("DIRECT").unwrap(), None);
        assert!(parse_winhttp_proxy_string("SOCKS5 127.0.0.1:1080").is_err());

        let ie = "http=127.0.0.1:7890;https=127.0.0.1:7891";
        assert_eq!(
            parse_ie_proxy_string(ie, "https://api.github.com/").unwrap(),
            Some("http://127.0.0.1:7891".into())
        );
        assert_eq!(
            parse_ie_proxy_string(ie, "http://127.0.0.1:9000/").unwrap(),
            Some("http://127.0.0.1:7890".into())
        );
        assert_eq!(parse_ie_proxy_string("", "https://x/").unwrap(), None);
    }
}
