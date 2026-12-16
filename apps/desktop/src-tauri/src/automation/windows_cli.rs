//! Windows CLI（wincli）屏幕操控执行器。
//!
//! 二进制解析顺序：环境变量 `STEPLENS_WINDOWS_CLI_BIN` → PATH 中的
//! `wincli(.exe)` → `%USERPROFILE%\.dotnet\tools\wincli.exe` 等常见位置。
//! 作为桌面步骤的第二优先方案：computer-use 不可用或执行失败时尝试，
//! 仍失败则由调用方回退到内置 Windows UI Automation。

use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

use serde_json::Value;

use steplens_core::Rect;

use super::{EnvCheck, ExecError, Outcome};

use std::os::windows::process::CommandExt;
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn find_bin() -> Option<PathBuf> {
    if let Ok(p) = std::env::var("STEPLENS_WINDOWS_CLI_BIN") {
        let p = PathBuf::from(p.trim());
        if p.is_file() {
            return Some(p);
        }
    }
    if let Some(p) = crate::tool_install::configured_bin("windows_cli") {
        return Some(p);
    }
    let installed = crate::tool_install::tools_dir().join("wincli").join("wincli.exe");
    if installed.is_file() {
        return Some(installed);
    }
    if let Ok(path) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path) {
            for name in ["wincli.exe", "wincli"] {
                let candidate = dir.join(name);
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }
    let mut extra = Vec::new();
    if let Ok(home) = std::env::var("USERPROFILE") {
        extra.push(PathBuf::from(&home).join(".dotnet").join("tools").join("wincli.exe"));
    }
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        extra.push(PathBuf::from(&local).join("Microsoft").join("dotnet").join("tools").join("wincli.exe"));
        extra.push(PathBuf::from(&local).join("wincli").join("wincli.exe"));
    }
    extra.into_iter().find(|p| p.is_file())
}

fn bin() -> Option<PathBuf> {
    find_bin()
}

pub fn available() -> bool {
    bin().is_some()
}

fn raw(args: &[&str]) -> Result<(i32, String, String), ExecError> {
    let bin = bin().ok_or_else(|| ExecError::new("windows_cli", "未配置 Windows CLI（wincli）"))?;
    let mut cmd = Command::new(&bin);
    cmd.args(args);
    cmd.creation_flags(CREATE_NO_WINDOW);
    let output = cmd
        .output()
        .map_err(|e| ExecError::new("windows_cli", format!("启动 wincli 失败：{e}")))?;
    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).to_string();
    let code = output.status.code().unwrap_or(-1);
    Ok((code, stdout, stderr))
}

fn failure_message(stdout: &str, stderr: &str) -> String {
    if let Ok(v) = serde_json::from_str::<Value>(stdout.trim()) {
        if let Some(err) = v.get("error") {
            if let Some(s) = err.as_str() {
                return s.to_string();
            }
            if let Some(s) = err.get("message").and_then(|m| m.as_str()) {
                return s.to_string();
            }
        }
    }
    let t = if !stdout.trim().is_empty() { stdout.trim() } else { stderr.trim() };
    t.chars().take(300).collect()
}

fn run_ok(args: &[&str]) -> Result<String, ExecError> {
    let (code, stdout, stderr) = raw(args)?;
    if code == 0 {
        Ok(stdout)
    } else {
        Err(ExecError::new("windows_cli", format!("wincli 执行失败：{}", failure_message(&stdout, &stderr))))
    }
}

/// 环境检测：展示 wincli 的安装路径、版本或缺失/失败原因。
pub fn probe() -> EnvCheck {
    let name = "Windows CLI（wincli）";
    let Some(bin) = bin() else {
        return EnvCheck::unavailable(
            name,
            None,
            "未检测到 Windows CLI（wincli）",
            Some("请安装 wincli（Windows automation CLI）并加入 PATH，或通过环境变量 STEPLENS_WINDOWS_CLI_BIN 指定可执行文件路径".into()),
        );
    };
    let path = Some(bin.display().to_string());
    match raw(&["--version"]) {
        Ok((0, stdout, stderr)) => {
            let text = if stdout.trim().is_empty() { stderr.trim() } else { stdout.trim() };
            let version = text
                .lines()
                .map(|l| l.trim())
                .find(|l| !l.is_empty())
                .map(|l| l.chars().take(120).collect::<String>());
            EnvCheck::available(
                name,
                path,
                version,
                "Windows CLI 可用，computer-use 不可用时可作为桌面步骤的执行方案",
            )
        }
        Ok((code, stdout, stderr)) => EnvCheck::unavailable(
            name,
            path,
            format!("已找到 wincli，但版本检测失败（退出码 {code}）：{}", failure_message(&stdout, &stderr)),
            Some("请确认 wincli 安装完整并可正常运行后重新检测".into()),
        ),
        Err(e) => EnvCheck::unavailable(
            name,
            path,
            format!("已找到 wincli，但无法启动：{}", e.message),
            Some("请检查可执行文件权限或重新安装 wincli".into()),
        ),
    }
}

fn no_outcome() -> Outcome {
    Outcome { bounds: None, point: None }
}

fn norm(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase()
}

#[derive(Debug, Clone)]
struct WNode {
    id: String,
    name: String,
    role: String,
    rect: Option<Rect>,
}

fn parse_bounds(map: &serde_json::Map<String, Value>) -> Option<Rect> {
    let b = map.get("bounds").or_else(|| map.get("rect")).or_else(|| map.get("boundingRect"));
    if let Some(b) = b.and_then(|v| v.as_object()) {
        let x = b.get("x").or_else(|| b.get("left")).and_then(|v| v.as_f64())?;
        let y = b.get("y").or_else(|| b.get("top")).and_then(|v| v.as_f64())?;
        let w = b
            .get("width")
            .or_else(|| b.get("w"))
            .and_then(|v| v.as_f64())
            .or_else(|| {
                let r = b.get("right").and_then(|v| v.as_f64())?;
                Some(r - x)
            })?;
        let h = b
            .get("height")
            .or_else(|| b.get("h"))
            .and_then(|v| v.as_f64())
            .or_else(|| {
                let bt = b.get("bottom").and_then(|v| v.as_f64())?;
                Some(bt - y)
            })?;
        if w >= 1.0 && h >= 1.0 {
            return Some(Rect::new(x, y, w, h));
        }
    }
    let x = map.get("x").and_then(|v| v.as_f64())?;
    let y = map.get("y").and_then(|v| v.as_f64())?;
    let w = map.get("width").and_then(|v| v.as_f64())?;
    let h = map.get("height").and_then(|v| v.as_f64())?;
    if w >= 1.0 && h >= 1.0 {
        Some(Rect::new(x, y, w, h))
    } else {
        None
    }
}

fn collect_elements(value: &Value, out: &mut Vec<WNode>) {
    match value {
        Value::Object(map) => {
            let id = map
                .get("elementId")
                .or_else(|| map.get("element_id"))
                .or_else(|| map.get("id"))
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let name = map
                .get("name")
                .or_else(|| map.get("label"))
                .or_else(|| map.get("text"))
                .and_then(|v| v.as_str())
                .unwrap_or("");
            if !id.is_empty() && !name.trim().is_empty() {
                let role = map
                    .get("controlType")
                    .or_else(|| map.get("control_type"))
                    .or_else(|| map.get("role"))
                    .or_else(|| map.get("type"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                out.push(WNode {
                    id: id.to_string(),
                    name: name.to_string(),
                    role,
                    rect: parse_bounds(map),
                });
            }
            for v in map.values() {
                collect_elements(v, out);
            }
        }
        Value::Array(arr) => {
            for v in arr {
                collect_elements(v, out);
            }
        }
        _ => {}
    }
}

fn snapshot_elements() -> Result<Vec<WNode>, ExecError> {
    let stdout = run_ok(&["ui", "snapshot", "--mode", "auto"])?;
    let value: Value = serde_json::from_str(stdout.trim())
        .map_err(|e| ExecError::new("windows_cli", format!("wincli 快照无法解析：{e}")))?;
    let mut out = Vec::new();
    collect_elements(&value, &mut out);
    if out.is_empty() {
        return Err(ExecError::new("windows_cli", "wincli 快照没有可操作控件"));
    }
    Ok(out)
}

fn score(node: &WNode, target: &str) -> i32 {
    let l = norm(&node.name);
    if l.is_empty() || target.is_empty() {
        return 0;
    }
    let mut best = 0;
    if l == target {
        best = 100;
    } else if l.starts_with(target) || target.starts_with(&l) {
        best = 80;
    } else if l.contains(target) {
        best = 60;
    } else if l.chars().count() >= 2 && target.contains(&l) {
        best = 55;
    }
    if best > 0 && norm(&node.role).contains("button") {
        best += 10;
    }
    best
}

fn outcome_of(rect: Option<Rect>) -> Outcome {
    match rect {
        Some(r) => Outcome {
            point: Some((
                (r.x + r.w / 2.0).round() as i32,
                (r.y + r.h / 2.0).round() as i32,
            )),
            bounds: Some(r),
        },
        None => no_outcome(),
    }
}

pub fn launch_app(exe: &str) -> Result<(), ExecError> {
    let resolved = resolve_exe(exe);
    run_ok(&["app", "--path", &resolved])?;
    std::thread::sleep(Duration::from_millis(800));
    Ok(())
}

fn resolve_exe(exe: &str) -> String {
    let raw = exe.trim();
    let p = Path::new(raw);
    if p.is_file() {
        return p.display().to_string();
    }
    if !raw.contains('/') && !raw.contains('\\') {
        let names = [format!("{raw}.exe"), raw.to_string()];
        if let Ok(path) = std::env::var("PATH") {
            for dir in std::env::split_paths(&path) {
                for n in &names {
                    let c = dir.join(n);
                    if c.is_file() {
                        return c.display().to_string();
                    }
                }
            }
        }
        if let Ok(root) = std::env::var("SystemRoot") {
            for sub in ["System32", ""] {
                for n in &names {
                    let c = Path::new(&root).join(sub).join(n);
                    if c.is_file() {
                        return c.display().to_string();
                    }
                }
            }
        }
    }
    raw.to_string()
}

pub fn click_element(name: &str) -> Result<Outcome, ExecError> {
    let target = norm(name);
    let nodes = snapshot_elements()?;
    let best = nodes
        .iter()
        .filter_map(|n| {
            let s = score(n, &target);
            if s > 0 { Some((s, n)) } else { None }
        })
        .max_by_key(|(s, _)| *s)
        .map(|(_, n)| n.clone())
        .ok_or_else(|| ExecError::new("not_found", format!("wincli 未找到控件「{name}」")))?;
    run_ok(&["ui", "click", "--element-id", &best.id])?;
    std::thread::sleep(Duration::from_millis(350));
    Ok(outcome_of(best.rect))
}

pub fn set_value(name: &str, value: &str) -> Result<Outcome, ExecError> {
    let target = norm(name);
    let nodes = snapshot_elements()?;
    let best = nodes
        .iter()
        .filter_map(|n| {
            let s = score(n, &target);
            if s > 0 { Some((s, n)) } else { None }
        })
        .max_by_key(|(s, _)| *s)
        .map(|(_, n)| n.clone())
        .ok_or_else(|| ExecError::new("not_found", format!("wincli 未找到输入控件「{name}」")))?;
    run_ok(&["ui", "type", "--element-id", &best.id, "--text", value, "--clear-first"])?;
    std::thread::sleep(Duration::from_millis(250));
    Ok(outcome_of(best.rect))
}

pub fn type_text(text: &str) -> Result<Outcome, ExecError> {
    match run_ok(&["keyboard", "type", "--text", text]) {
        Ok(_) => Ok(no_outcome()),
        Err(_) => {
            run_ok(&["keyboard", "type", text])?;
            Ok(no_outcome())
        }
    }
}

pub fn press_keys(keys: &str) -> Result<Outcome, ExecError> {
    let combo = keys
        .split('+')
        .map(|s| s.trim().to_lowercase())
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("+");
    if combo.is_empty() {
        return Err(ExecError::new("invalid_plan", "按键为空"));
    }
    match run_ok(&["keyboard", "press", &combo]) {
        Ok(_) => Ok(no_outcome()),
        Err(_) => {
            run_ok(&["keyboard", "press", "--keys", &combo])?;
            Ok(no_outcome())
        }
    }
}
