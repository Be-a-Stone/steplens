//! 轻量 MCP（Model Context Protocol）服务：让本机其他 agent 通过 HTTP 接入 StepLens，
//! 协同操控屏幕与本机软件。
//!
//! 实现 Streamable HTTP 的 stateless JSON-RPC 子集：
//!   POST /mcp  initialize / tools/list / tools/call / ping
//!   GET  /health
//! 仅监听 127.0.0.1，默认端口 18756。

use std::collections::HashMap;
use std::fs;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
#[cfg(target_os = "macos")]
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use base64::Engine;
use serde::Serialize;
use serde_json::{json, Value};

use steplens_core::automation::AutoAction;

pub const DEFAULT_PORT: u16 = 18756;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpStatus {
    pub running: bool,
    pub host: String,
    pub port: u16,
    pub url: String,
    pub config_json: String,
    pub tools: Vec<String>,
    pub version: String,
}

struct Running {
    stop: Arc<AtomicBool>,
    join: Option<thread::JoinHandle<()>>,
    port: u16,
}

static SERVER: Mutex<Option<Running>> = Mutex::new(None);

pub fn tool_definitions() -> Value {
    let empty = json!({ "type": "object", "properties": {}, "additionalProperties": false });
    json!([
        {
            "name": "sl_status",
            "description": "查看 StepLens 版本与桌面屏幕操控环境（computer-use / Windows CLI）状态",
            "inputSchema": empty
        },
        {
            "name": "sl_screenshot",
            "description": "智能截取当前操作窗口；若当前目标为桌面则截取整屏，返回图片、范围类型与屏幕物理坐标信息",
            "inputSchema": empty
        },
        {
            "name": "sl_launch_app",
            "description": "启动本机程序（如 notepad、calc），供后续点击/输入操作",
            "inputSchema": {
                "type": "object",
                "properties": { "exe": { "type": "string", "description": "程序名或可执行文件路径" } },
                "required": ["exe"]
            }
        },
        {
            "name": "sl_click_element",
            "description": "按控件可访问名称/可见文字点击本机桌面控件",
            "inputSchema": {
                "type": "object",
                "properties": { "name": { "type": "string", "description": "控件名称或按钮文字" } },
                "required": ["name"]
            }
        },
        {
            "name": "sl_set_value",
            "description": "按控件名称定位输入框并填写内容",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "name": { "type": "string", "description": "输入框名称/标签" },
                    "value": { "type": "string", "description": "要填写的内容" }
                },
                "required": ["name", "value"]
            }
        },
        {
            "name": "sl_type_text",
            "description": "向当前焦点输入文本",
            "inputSchema": {
                "type": "object",
                "properties": { "text": { "type": "string" } },
                "required": ["text"]
            }
        },
        {
            "name": "sl_press_keys",
            "description": "按下按键或组合键（如 enter、tab、ctrl+s）",
            "inputSchema": {
                "type": "object",
                "properties": { "keys": { "type": "string" } },
                "required": ["keys"]
            }
        },
        {
            "name": "sl_wait",
            "description": "等待指定毫秒（最多 30000）",
            "inputSchema": {
                "type": "object",
                "properties": { "ms": { "type": "number" } },
                "required": ["ms"]
            }
        }
    ])
}

pub fn tool_names() -> Vec<String> {
    tool_definitions()
        .as_array()
        .map(|arr| {
            arr.iter()
                .filter_map(|t| t.get("name").and_then(|v| v.as_str()).map(|s| s.to_string()))
                .collect()
        })
        .unwrap_or_default()
}

fn config_json(url: &str) -> String {
    let cfg = json!({
        "mcpServers": {
            "stepslens": {
                "type": "http",
                "url": url
            }
        }
    });
    serde_json::to_string_pretty(&cfg).unwrap_or_default()
}

fn status_for(port: u16, running: bool) -> McpStatus {
    let host = "127.0.0.1".to_string();
    let url = format!("http://{host}:{port}/mcp");
    McpStatus {
        running,
        host,
        port,
        config_json: config_json(&url),
        url,
        tools: tool_names(),
        version: env!("CARGO_PKG_VERSION").to_string(),
    }
}

pub fn status() -> McpStatus {
    let guard = SERVER.lock().unwrap();
    if let Some(r) = guard.as_ref() {
        status_for(r.port, true)
    } else {
        status_for(DEFAULT_PORT, false)
    }
}

pub fn start(port: Option<u16>) -> Result<McpStatus, String> {
    let mut guard = SERVER.lock().unwrap();
    if let Some(r) = guard.as_ref() {
        if !r.stop.load(Ordering::SeqCst) {
            return Ok(status_for(r.port, true));
        }
    }
    let want_port = port.unwrap_or(DEFAULT_PORT);
    let listener = TcpListener::bind(("127.0.0.1", want_port))
        .map_err(|e| format!("启动 MCP 服务失败（端口 {want_port}）：{e}"))?;
    listener
        .set_nonblocking(true)
        .map_err(|e| format!("配置 MCP 服务失败：{e}"))?;
    let actual_port = listener
        .local_addr()
        .map(|a| a.port())
        .unwrap_or(want_port);
    let stop = Arc::new(AtomicBool::new(false));
    let stop2 = stop.clone();
    let join = thread::spawn(move || server_loop(listener, stop2));
    *guard = Some(Running {
        stop,
        join: Some(join),
        port: actual_port,
    });
    Ok(status_for(actual_port, true))
}

pub fn stop() -> McpStatus {
    let taken = SERVER.lock().unwrap().take();
    if let Some(mut r) = taken {
        r.stop.store(true, Ordering::SeqCst);
        if let Some(j) = r.join.take() {
            let _ = j.join();
        }
    }
    status()
}

fn server_loop(listener: TcpListener, stop: Arc<AtomicBool>) {
    while !stop.load(Ordering::SeqCst) {
        match listener.accept() {
            Ok((mut stream, _)) => {
                let _ = stream.set_read_timeout(Some(Duration::from_secs(20)));
                let _ = stream.set_write_timeout(Some(Duration::from_secs(20)));
                let _ = handle_connection(&mut stream);
            }
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                thread::sleep(Duration::from_millis(70));
            }
            Err(_) => thread::sleep(Duration::from_millis(70)),
        }
    }
}

fn find_subslice(buf: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() || buf.len() < needle.len() {
        return None;
    }
    buf.windows(needle.len()).position(|w| w == needle)
}

fn read_request(
    stream: &mut TcpStream,
) -> Result<(String, String, HashMap<String, String>, Vec<u8>), String> {
    let mut buf: Vec<u8> = Vec::new();
    let mut tmp = [0u8; 4096];
    let mut head_end: Option<usize> = None;
    while head_end.is_none() {
        let n = stream.read(&mut tmp).map_err(|e| format!("读取请求失败：{e}"))?;
        if n == 0 {
            break;
        }
        buf.extend_from_slice(&tmp[..n]);
        if buf.len() > 2 * 1024 * 1024 {
            return Err("请求头过大".into());
        }
        if let Some(pos) = find_subslice(&buf, b"\r\n\r\n") {
            head_end = Some(pos + 4);
        }
    }
    let pos = head_end.ok_or_else(|| "HTTP 请求格式错误".to_string())?;
    let head = String::from_utf8_lossy(&buf[..pos - 4]).to_string();
    let mut lines = head.split("\r\n");
    let first = lines.next().unwrap_or("");
    let mut parts = first.split_whitespace();
    let method = parts.next().unwrap_or("").to_string();
    let path = parts.next().unwrap_or("/").to_string();
    let mut headers = HashMap::new();
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            headers.insert(k.trim().to_lowercase(), v.trim().to_string());
        }
    }
    let length: usize = headers
        .get("content-length")
        .and_then(|s| s.parse().ok())
        .unwrap_or(0);
    if length > 4 * 1024 * 1024 {
        return Err("请求体过大".into());
    }
    let mut body = buf[pos..].to_vec();
    while body.len() < length {
        let n = stream.read(&mut tmp).map_err(|e| format!("读取请求体失败：{e}"))?;
        if n == 0 {
            break;
        }
        body.extend_from_slice(&tmp[..n]);
        if body.len() > 4 * 1024 * 1024 {
            return Err("请求体过大".into());
        }
    }
    body.truncate(length);
    Ok((method, path, headers, body))
}

fn write_response(
    stream: &mut TcpStream,
    status: &str,
    content_type: Option<&str>,
    body: &[u8],
    extra: &[(&str, &str)],
) {
    let mut head = format!(
        "HTTP/1.1 {status}\r\nConnection: close\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Headers: content-type, mcp-protocol-version\r\nAccess-Control-Allow-Methods: POST, GET, OPTIONS\r\n"
    );
    if let Some(ct) = content_type {
        head.push_str(&format!("Content-Type: {ct}\r\n"));
    }
    for (k, v) in extra {
        head.push_str(&format!("{k}: {v}\r\n"));
    }
    head.push_str(&format!("Content-Length: {}\r\n\r\n", body.len()));
    let _ = stream.write_all(head.as_bytes());
    if !body.is_empty() {
        let _ = stream.write_all(body);
    }
    let _ = stream.flush();
}

fn handle_connection(stream: &mut TcpStream) -> Result<(), String> {
    let (method, path, _headers, body) = read_request(stream)?;
    if method == "OPTIONS" {
        write_response(stream, "204 No Content", None, b"", &[]);
        return Ok(());
    }
    let clean_path = path.split('?').next().unwrap_or("/");
    if method == "GET" && clean_path == "/health" {
        let data = serde_json::to_vec(&json!({ "ok": true, "service": "stepslens-mcp", "version": env!("CARGO_PKG_VERSION") }))
            .unwrap_or_default();
        write_response(stream, "200 OK", Some("application/json; charset=utf-8"), &data, &[]);
        return Ok(());
    }
    if method == "GET" && clean_path == "/mcp" {
        let data = serde_json::to_vec(&json!({ "error": "该 MCP 服务为无状态 HTTP 模式，请使用 POST /mcp" })).unwrap_or_default();
        write_response(stream, "405 Method Not Allowed", Some("application/json; charset=utf-8"), &data, &[("Allow", "POST, OPTIONS")]);
        return Ok(());
    }
    if method != "POST" || clean_path != "/mcp" {
        let data = serde_json::to_vec(&json!({ "error": "Not Found" })).unwrap_or_default();
        write_response(stream, "404 Not Found", Some("application/json; charset=utf-8"), &data, &[]);
        return Ok(());
    }
    let req: Value = match serde_json::from_slice(&body) {
        Ok(v) => v,
        Err(e) => {
            let data = serde_json::to_vec(&json!({
                "jsonrpc": "2.0", "id": null,
                "error": { "code": -32700, "message": format!("Parse error: {e}") }
            }))
            .unwrap_or_default();
            write_response(stream, "400 Bad Request", Some("application/json; charset=utf-8"), &data, &[]);
            return Ok(());
        }
    };
    let is_batch = req.is_array();
    let responses: Vec<Value> = if let Some(arr) = req.as_array() {
        arr.iter().filter_map(handle_jsonrpc).collect()
    } else {
        handle_jsonrpc(&req).into_iter().collect()
    };
    if responses.is_empty() {
        write_response(stream, "202 Accepted", None, b"", &[]);
    } else {
        let payload = if is_batch {
            Value::Array(responses)
        } else {
            responses.into_iter().next().unwrap_or(Value::Null)
        };
        let data = serde_json::to_vec(&payload).unwrap_or_default();
        write_response(stream, "200 OK", Some("application/json; charset=utf-8"), &data, &[]);
    }
    Ok(())
}

fn handle_jsonrpc(req: &Value) -> Option<Value> {
    let id = req.get("id").cloned();
    // JSON-RPC 通知（无 id）不需要响应。
    let id = id?;
    let method = req.get("method").and_then(|v| v.as_str()).unwrap_or("");
    let params = req.get("params").cloned().unwrap_or(Value::Null);
    let outcome: Result<Value, (i64, String)> = match method {
        "initialize" => {
            let proto = params
                .get("protocolVersion")
                .and_then(|v| v.as_str())
                .unwrap_or("2025-03-26")
                .to_string();
            Ok(json!({
                "protocolVersion": proto,
                "capabilities": { "tools": { "listChanged": false } },
                "serverInfo": { "name": "stepslens", "version": env!("CARGO_PKG_VERSION") }
            }))
        }
        "ping" => Ok(json!({})),
        "tools/list" => Ok(json!({ "tools": tool_definitions() })),
        "resources/list" => Ok(json!({ "resources": [] })),
        "prompts/list" => Ok(json!({ "prompts": [] })),
        "tools/call" => {
            let name = params.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
            if !tool_names().iter().any(|t| t == name) {
                Err((-32602, format!("Unknown tool: {name}")))
            } else {
                match call_tool(name, &args) {
                    Ok(content) => Ok(json!({ "content": content, "isError": false })),
                    Err(e) => Ok(json!({ "content": [text_content(e)], "isError": true })),
                }
            }
        }
        _ => Err((-32601, format!("Method not found: {method}"))),
    };
    Some(match outcome {
        Ok(result) => json!({ "jsonrpc": "2.0", "id": id, "result": result }),
        Err((code, message)) => json!({
            "jsonrpc": "2.0", "id": id,
            "error": { "code": code, "message": message }
        }),
    })
}

fn text_content(text: impl Into<String>) -> Value {
    json!({ "type": "text", "text": text.into() })
}

fn need_str(args: &Value, key: &str) -> Result<String, String> {
    args.get(key)
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| format!("缺少参数：{key}"))
}

fn outcome_json(outcome: &crate::automation::Outcome) -> Value {
    let point = outcome.point.map(|(x, y)| json!({ "x": x, "y": y }));
    let bounds = outcome.bounds.map(|r| json!({ "x": r.x, "y": r.y, "w": r.w, "h": r.h }));
    json!({ "point": point, "bounds": bounds })
}

fn call_tool(name: &str, args: &Value) -> Result<Vec<Value>, String> {
    match name {
        "sl_status" => {
            let env = crate::automation::check_screen_control_env();
            let value = json!({
                "name": "StepLens",
                "version": env!("CARGO_PKG_VERSION"),
                "status": "ready",
                "screenControl": env,
                "tools": tool_names()
            });
            Ok(vec![text_content(serde_json::to_string_pretty(&value).unwrap_or_default())])
        }
        "sl_screenshot" => {
            let dir = std::env::temp_dir().join("stepslens-mcp");
            fs::create_dir_all(&dir).map_err(|e| format!("创建截图目录失败：{e}"))?;
            let shot = crate::capture::capture_smart_for_automation(&dir, None, None)
                .ok_or_else(|| "截屏失败".to_string())?;
            let path: PathBuf = dir.join(&shot.file);
            let bytes = fs::read(&path).map_err(|e| format!("读取截图失败：{e}"))?;
            let data = base64::engine::general_purpose::STANDARD.encode(bytes);
            let frame = json!({ "x": shot.frame.x, "y": shot.frame.y, "w": shot.frame.w, "h": shot.frame.h });
            let meta = if let Some(w) = &shot.window {
                json!({
                    "scope": "window",
                    "file": path.display().to_string(),
                    "screenIndex": shot.screen_index,
                    "scaleFactor": shot.scale_factor,
                    "frame": frame,
                    "window": {
                        "title": w.title,
                        "appName": w.app_name,
                        "hwnd": w.hwnd,
                        "rect": { "x": w.rect.x, "y": w.rect.y, "w": w.rect.w, "h": w.rect.h }
                    }
                })
            } else {
                json!({
                    "scope": "desktop",
                    "file": path.display().to_string(),
                    "screenIndex": shot.screen_index,
                    "scaleFactor": shot.scale_factor,
                    "frame": frame
                })
            };
            let label = if shot.window.is_some() { "已截取当前操作窗口" } else { "已截取桌面整屏" };
            Ok(vec![
                text_content(format!("{label}：{}", serde_json::to_string(&meta).unwrap_or_default())),
                json!({ "type": "image", "data": data, "mimeType": "image/png" }),
            ])
        }
        "sl_wait" => {
            let ms = args
                .get("ms")
                .and_then(|v| v.as_u64())
                .ok_or_else(|| "缺少参数：ms".to_string())?
                .min(30_000);
            thread::sleep(Duration::from_millis(ms));
            Ok(vec![text_content(format!("已等待 {ms} ms"))])
        }
        _ => {
            let action = match name {
                "sl_launch_app" => AutoAction::LaunchApp { exe: need_str(args, "exe")? },
                "sl_click_element" => AutoAction::ClickElement { name: need_str(args, "name")? },
                "sl_set_value" => AutoAction::SetValue {
                    name: need_str(args, "name")?,
                    value: args
                        .get("value")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string(),
                },
                "sl_type_text" => AutoAction::TypeText { text: need_str(args, "text")? },
                "sl_press_keys" => AutoAction::PressKeys { keys: need_str(args, "keys")? },
                _ => return Err(format!("未知工具：{name}")),
            };
            let outcome = crate::automation::mcp_perform(&action)?;
            Ok(vec![text_content(
                serde_json::to_string(&json!({ "ok": true, "action": name, "result": outcome_json(&outcome) }))
                    .unwrap_or_default(),
            )])
        }
    }
}

/// 复制文本到系统剪贴板（Windows 使用系统 clip.exe）。
pub fn copy_text(text: &str) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use windows::Win32::Foundation::{GlobalFree, HANDLE};
        use windows::Win32::System::DataExchange::{
            CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData,
        };
        use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};
        const CF_UNICODETEXT: u32 = 13;

        unsafe {
            let mut opened = false;
            for _ in 0..10 {
                if OpenClipboard(None).is_ok() {
                    opened = true;
                    break;
                }
                thread::sleep(Duration::from_millis(20));
            }
            if !opened {
                return Err("打开剪贴板失败（可能被其他程序占用，请稍后重试）".into());
            }
            let result = (|| -> Result<(), String> {
                EmptyClipboard().map_err(|e| format!("清空剪贴板失败：{e}"))?;
                // Windows 剪贴板文本使用 UTF-16LE；显式写入 CF_UNICODETEXT，避免通过
                // clip.exe 管道时因控制台代码页导致中文乱码。
                let wide: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
                let bytes = wide.len() * std::mem::size_of::<u16>();
                let hmem = GlobalAlloc(GMEM_MOVEABLE, bytes)
                    .map_err(|e| format!("分配剪贴板内存失败：{e}"))?;
                let ptr = GlobalLock(hmem) as *mut u16;
                if ptr.is_null() {
                    let _ = GlobalFree(Some(hmem));
                    return Err("锁定剪贴板内存失败".into());
                }
                std::ptr::copy_nonoverlapping(wide.as_ptr(), ptr, wide.len());
                let _ = GlobalUnlock(hmem);
                if let Err(e) = SetClipboardData(CF_UNICODETEXT, Some(HANDLE(hmem.0))) {
                    let _ = GlobalFree(Some(hmem));
                    return Err(format!("写入剪贴板失败：{e}"));
                }
                Ok(())
            })();
            let _ = CloseClipboard();
            result
        }
    }
    #[cfg(target_os = "macos")]
    {
        let mut child = Command::new("pbcopy")
            .stdin(Stdio::piped())
            .spawn()
            .map_err(|e| format!("启动 pbcopy 失败：{e}"))?;
        if let Some(mut stdin) = child.stdin.take() {
            stdin.write_all(text.as_bytes()).map_err(|e| e.to_string())?;
        }
        let status = child.wait().map_err(|e| e.to_string())?;
        if status.success() { Ok(()) } else { Err("写入剪贴板失败".into()) }
    }
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        let _ = text;
        Err("当前平台暂不支持写入剪贴板".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn initialize_and_list_tools_roundtrip() {
        let init = json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "protocolVersion": "2025-03-26" } });
        let resp = handle_jsonrpc(&init).unwrap();
        assert_eq!(resp["result"]["serverInfo"]["name"], "stepslens");
        let list = json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" });
        let resp = handle_jsonrpc(&list).unwrap();
        let names: Vec<&str> = resp["result"]["tools"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|t| t["name"].as_str())
            .collect();
        assert!(names.contains(&"sl_click_element"));
        assert!(names.contains(&"sl_screenshot"));
        assert!(handle_jsonrpc(&json!({ "jsonrpc": "2.0", "method": "notifications/initialized" })).is_none());
    }

    #[test]
    fn config_json_contains_http_endpoint() {
        let c = config_json("http://127.0.0.1:18756/mcp");
        assert!(c.contains("\"type\": \"http\""));
        assert!(c.contains("http://127.0.0.1:18756/mcp"));
    }
}
