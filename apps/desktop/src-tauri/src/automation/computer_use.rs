//! computer-use 工具执行器：调用外部 `agent-desktop` CLI 操作本机桌面应用。
//!
//! 二进制解析顺序：环境变量 `STEPLENS_COMPUTER_USE_BIN` → PATH 中的
//! `agent-desktop(.exe)` → 常见安装位置。找不到时调用方会回退到内置
//! Windows UI Automation 实现，保证自动生成仍可工作。

use std::path::PathBuf;
use std::process::Command;
use std::time::Duration;

use serde_json::Value;

use steplens_core::Rect;

use super::{EnvCheck, ExecError, Outcome};

#[cfg(windows)]
use std::os::windows::process::CommandExt;
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn find_bin() -> Option<PathBuf> {
    if let Ok(p) = std::env::var("STEPLENS_COMPUTER_USE_BIN") {
        let p = PathBuf::from(p.trim());
        if p.is_file() {
            return Some(p);
        }
    }
    if let Some(p) = crate::tool_install::configured_bin("computer_use") {
        return Some(p);
    }
    let installed = crate::tool_install::tools_dir().join("agent-desktop").join("agent-desktop.exe");
    if installed.is_file() {
        return Some(installed);
    }
    if let Ok(path) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path) {
            for name in ["agent-desktop.exe", "agent-desktop"] {
                let candidate = dir.join(name);
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }
    let mut extra = Vec::new();
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        extra.push(PathBuf::from(&local).join("Programs").join("agent-desktop").join("agent-desktop.exe"));
        extra.push(PathBuf::from(&local).join("agent-desktop").join("agent-desktop.exe"));
    }
    if let Ok(home) = std::env::var("USERPROFILE") {
        extra.push(PathBuf::from(&home).join(".agent-desktop").join("bin").join("agent-desktop.exe"));
    }
    extra.into_iter().find(|p| p.is_file())
}

fn bin() -> Option<PathBuf> {
    find_bin()
}

pub fn available() -> bool {
    bin().is_some()
}

/// 环境检测：展示 agent-desktop 的安装路径、版本或失败原因。
pub fn probe() -> EnvCheck {
    let name = "computer-use（agent-desktop）";
    let Some(bin) = bin() else {
        return EnvCheck::unavailable(
            name,
            None,
            "未检测到 computer-use（agent-desktop CLI）",
            Some(
                "请安装 agent-desktop 并确保其位于 PATH 中，或通过环境变量 STEPLENS_COMPUTER_USE_BIN 指定可执行文件路径"
                    .into(),
            ),
        );
    };
    let path = Some(bin.display().to_string());
    match run(&["version"]) {
        Ok(value) => {
            let version = value
                .get("data")
                .and_then(|d| d.get("version"))
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let os = value
                .get("data")
                .and_then(|d| d.get("os"))
                .and_then(|v| v.as_str())
                .unwrap_or("windows");
            EnvCheck::available(
                name,
                path,
                version,
                format!("computer-use CLI 可用（{os}），桌面步骤将优先通过它执行"),
            )
        }
        Err(e) => EnvCheck::unavailable(
            name,
            path,
            format!("已找到 agent-desktop，但无法正常执行：{}", e.message),
            Some("请检查 agent-desktop 安装是否完整，或重新安装后重试".into()),
        ),
    }
}

fn run(args: &[&str]) -> Result<Value, ExecError> {
    let bin = bin().ok_or_else(|| ExecError::new("computer_use", "未配置 computer-use 工具（agent-desktop）"))?;
    let mut cmd = Command::new(&bin);
    cmd.args(args);
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let output = cmd
        .output()
        .map_err(|e| ExecError::new("computer_use", format!("启动 computer-use 工具失败：{e}")))?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    let trimmed = stdout.trim();
    let value: Value = serde_json::from_str(trimmed).map_err(|_| {
        let stderr = String::from_utf8_lossy(&output.stderr);
        ExecError::new(
            "computer_use",
            format!(
                "computer-use 工具返回无法解析：{}",
                if stderr.trim().is_empty() { trimmed.chars().take(200).collect::<String>() } else { stderr.trim().chars().take(200).collect() }
            ),
        )
    })?;
    if value.get("ok").and_then(|v| v.as_bool()).unwrap_or(false) {
        return Ok(value);
    }
    let err = value.get("error").cloned().unwrap_or(Value::Null);
    let code = err.get("code").and_then(|v| v.as_str()).unwrap_or("computer_use");
    let message = err.get("message").and_then(|v| v.as_str()).unwrap_or("computer-use 工具执行失败");
    let suggestion = err.get("suggestion").and_then(|v| v.as_str()).unwrap_or("");
    let kind = if code.contains("NOT_FOUND") || code.contains("AMBIGUOUS") || code.contains("TARGET") || code.contains("STALE_REF") {
        "not_found"
    } else {
        "computer_use"
    };
    let msg = if suggestion.is_empty() {
        message.to_string()
    } else {
        format!("{message}（{suggestion}）")
    };
    Err(ExecError::new(kind, msg))
}

fn norm(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase()
}

#[derive(Debug, Clone)]
struct CuNode {
    ref_id: String,
    role: String,
    name: String,
    value: String,
    rect: Rect,
    focused: bool,
    set_value: bool,
    clickable: bool,
}

fn str_array(node: &Value, key: &str) -> Vec<String> {
    node.get(key)
        .and_then(|v| v.as_array())
        .map(|arr| arr.iter().filter_map(|x| x.as_str().map(|s| s.to_string())).collect())
        .unwrap_or_default()
}

fn collect(node: &Value, out: &mut Vec<CuNode>) {
    let ref_id = node.get("ref_id").and_then(|v| v.as_str()).unwrap_or("");
    if !ref_id.is_empty() {
        let bounds = node.get("bounds");
        let x = bounds.and_then(|b| b.get("x")).and_then(|v| v.as_f64()).unwrap_or(0.0);
        let y = bounds.and_then(|b| b.get("y")).and_then(|v| v.as_f64()).unwrap_or(0.0);
        let w = bounds.and_then(|b| b.get("width")).and_then(|v| v.as_f64()).unwrap_or(0.0);
        let h = bounds.and_then(|b| b.get("height")).and_then(|v| v.as_f64()).unwrap_or(0.0);
        let states = str_array(node, "states");
        let actions = str_array(node, "available_actions");
        let role = node.get("role").and_then(|v| v.as_str()).unwrap_or("").to_lowercase();
        let offscreen = states.iter().any(|s| s.eq_ignore_ascii_case("offscreen"));
        if w >= 2.0 && h >= 2.0 && !offscreen {
            let clickable = matches!(
                role.as_str(),
                "button" | "link" | "menuitem" | "tab" | "option" | "checkbox" | "radio" | "switch" | "treeitem" | "splitbutton"
            ) || actions.iter().any(|a| a.eq_ignore_ascii_case("Click"));
            out.push(CuNode {
                ref_id: ref_id.to_string(),
                role,
                name: node.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                value: node.get("value").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                rect: Rect::new(x, y, w, h),
                focused: states.iter().any(|s| s.eq_ignore_ascii_case("focused")),
                set_value: actions.iter().any(|a| a.eq_ignore_ascii_case("SetValue")),
                clickable,
            });
        }
    }
    if let Some(children) = node.get("children").and_then(|v| v.as_array()) {
        for child in children {
            collect(child, out);
        }
    }
}

fn snapshot(app_hint: Option<&str>) -> Result<Vec<CuNode>, ExecError> {
    let base_args: Vec<&str> = vec![
        "snapshot",
        "--interactive-only",
        "--include-bounds",
        "--compact",
        "--timeout-ms",
        "8000",
    ];
    let mut args: Vec<String> = base_args.iter().map(|s| s.to_string()).collect();
    let hint = app_hint.map(|a| a.trim()).filter(|a| !a.is_empty());
    if let Some(app) = hint {
        args.push("--app".into());
        args.push(app.to_string());
    }
    let arg_refs: Vec<&str> = args.iter().map(|s| s.as_str()).collect();
    // 应用名提示可能和实际窗口进程名不同（例如 UWP 计算器）；失败时按当前焦点窗口重试。
    let value = match run(&arg_refs) {
        Ok(v) => v,
        Err(_e) if hint.is_some() => run(&base_args)?,
        Err(e) => return Err(e),
    };
    let tree = value.get("data").and_then(|d| d.get("tree")).ok_or_else(|| {
        ExecError::new("computer_use", "computer-use 工具没有返回控件树")
    })?;
    let mut out = Vec::new();
    collect(tree, &mut out);
    Ok(out)
}

fn digit_cn(d: char) -> Option<&'static str> {
    Some(match d {
        '0' => "零",
        '1' => "一",
        '2' => "二",
        '3' => "三",
        '4' => "四",
        '5' => "五",
        '6' => "六",
        '7' => "七",
        '8' => "八",
        '9' => "九",
        _ => return None,
    })
}

/// 把控件名称/目标文字归一化为若干语义键（数字/运算符的中英文别名）。
fn semantic_keys(raw: &str) -> Vec<String> {
    let base = norm(raw);
    let mut keys: Vec<String> = Vec::new();
    if base.is_empty() {
        return keys;
    }
    keys.push(base.clone());
    let mut push = |k: &str| {
        if !k.is_empty() && !keys.iter().any(|x| x == k) {
            keys.push(k.to_string());
        }
    };
    match base.as_str() {
        "零" | "0" => push("0"),
        "一" | "1" => push("1"),
        "二" | "2" => push("2"),
        "三" | "3" => push("3"),
        "四" | "4" => push("4"),
        "五" | "5" => push("5"),
        "六" | "6" => push("6"),
        "七" | "7" => push("7"),
        "八" | "8" => push("8"),
        "九" | "9" => push("9"),
        "加" | "＋" => push("+"),
        "减" | "－" => push("-"),
        "乘以" | "乘" | "×" | "*" | "x" => push("*"),
        "除以" | "除" | "÷" | "/" => push("/"),
        "等于" | "=" => push("="),
        "小数点" | "点" | "." => push("."),
        "清除" | "c" => push("c"),
        "清除条目" | "ce" => push("ce"),
        _ => {}
    }
    for (word, sym) in [
        ("加号", "+"),
        ("减号", "-"),
        ("乘号", "*"),
        ("除号", "/"),
        ("等号", "="),
        ("加", "+"),
        ("减", "-"),
        ("乘", "*"),
        ("除", "/"),
        ("等于", "="),
    ] {
        if base.contains(word) && base.chars().count() <= 12 {
            push(sym);
        }
    }
    for ch in base.chars() {
        if ch.is_ascii_digit() {
            let s = ch.to_string();
            push(&s);
            if let Some(cn) = digit_cn(ch) {
                push(cn);
            }
        }
    }
    keys
}

fn score(node: &CuNode, target: &str) -> i32 {
    let mut best = 0;
    let target_keys = semantic_keys(target);
    for raw in [&node.name, &node.value] {
        let l = norm(raw);
        if l.is_empty() {
            continue;
        }
        if l == target {
            best = best.max(100);
        } else if l.starts_with(target) || target.starts_with(&l) {
            best = best.max(80);
        } else if l.contains(target) {
            best = best.max(60);
        } else if target.contains(&l) && l.chars().count() >= 2 {
            best = best.max(55);
        }
        let node_keys = semantic_keys(raw);
        if node_keys.iter().any(|k| target_keys.iter().any(|t| t == k)) {
            best = best.max(92);
        }
    }
    if best > 0 && node.clickable {
        best += 10;
    }
    best
}

fn point_of(rect: &Rect) -> (i32, i32) {
    (
        (rect.x + rect.w / 2.0).round() as i32,
        (rect.y + rect.h / 2.0).round() as i32,
    )
}

fn outcome_of(rect: Rect) -> Outcome {
    Outcome {
        bounds: Some(rect),
        point: Some(point_of(&rect)),
    }
}

/// 用 computer-use 工具启动本机程序并等待窗口激活；后续快照跟随当前焦点窗口。
pub fn launch_app(exe: &str) -> Result<(), ExecError> {
    run(&["launch", exe.trim(), "--activate", "--timeout", "20000"])?;
    std::thread::sleep(Duration::from_millis(500));
    Ok(())
}

pub fn click_element(name: &str, app_hint: Option<&str>) -> Result<Outcome, ExecError> {
    let target = norm(name);
    let nodes = snapshot(app_hint)?;
    let best = nodes
        .iter()
        .filter(|n| n.clickable)
        .filter_map(|n| {
            let s = score(n, &target);
            if s > 0 { Some((s, n)) } else { None }
        })
        .max_by(|a, b| a.0.cmp(&b.0).then_with(|| {
            // 面积小的更像真正的可点击控件
            let aa = a.1.rect.w * a.1.rect.h;
            let ba = b.1.rect.w * b.1.rect.h;
            ba.partial_cmp(&aa).unwrap_or(std::cmp::Ordering::Equal)
        }))
        .map(|(_, n)| n.clone())
        .ok_or_else(|| ExecError::new("not_found", format!("computer-use 未找到可点击控件「{name}」")))?;
    run(&["click", &best.ref_id])?;
    std::thread::sleep(Duration::from_millis(350));
    Ok(outcome_of(best.rect))
}

pub fn set_value(name: &str, value: &str, app_hint: Option<&str>) -> Result<Outcome, ExecError> {
    let target = norm(name);
    let nodes = snapshot(app_hint)?;
    let best = nodes
        .iter()
        .filter(|n| n.set_value || matches!(n.role.as_str(), "textfield" | "combobox" | "searchbox"))
        .filter_map(|n| {
            let s = score(n, &target);
            if s > 0 { Some((s, n)) } else { None }
        })
        .max_by_key(|(s, _)| *s)
        .map(|(_, n)| n.clone())
        .ok_or_else(|| ExecError::new("not_found", format!("computer-use 未找到输入控件「{name}」")))?;
    run(&["set-value", &best.ref_id, value])?;
    std::thread::sleep(Duration::from_millis(250));
    Ok(outcome_of(best.rect))
}

pub fn type_text(text: &str, app_hint: Option<&str>) -> Result<Option<Outcome>, ExecError> {
    let nodes = snapshot(app_hint)?;
    let target = nodes
        .iter()
        .find(|n| n.focused && (n.set_value || matches!(n.role.as_str(), "textfield")))
        .or_else(|| nodes.iter().find(|n| n.set_value && matches!(n.role.as_str(), "textfield")));
    let Some(node) = target else {
        return Ok(None);
    };
    run(&["type", "--headed", &node.ref_id, text])?;
    std::thread::sleep(Duration::from_millis(250));
    Ok(Some(outcome_of(node.rect.clone())))
}

fn cu_keys(keys: &str) -> String {
    keys.split('+')
        .map(|s| s.trim().to_lowercase())
        .filter(|s| !s.is_empty())
        .map(|k| match k.as_str() {
            "enter" | "return" => "return".to_string(),
            "esc" | "escape" => "escape".to_string(),
            "win" | "meta" | "cmd" => "cmd".to_string(),
            other => other.to_string(),
        })
        .collect::<Vec<_>>()
        .join("+")
}

pub fn press_keys(keys: &str) -> Result<(), ExecError> {
    let combo = cu_keys(keys);
    if combo.is_empty() {
        return Err(ExecError::new("invalid_plan", "按键为空"));
    }
    run(&["press", &combo])?;
    std::thread::sleep(Duration::from_millis(250));
    Ok(())
}
