//! 内置浏览器执行器：用应用自带的 WebView 窗口打开网页并执行网页步骤。
//!
//! 网页步骤不再交给系统默认浏览器，而是创建一个受控的 `browser` 窗口，
//! 通过注入 JavaScript 查找页面元素、点击、填写并读取元素位置，再换算为
//! 屏幕物理像素用于截图与自动圈选。

use std::path::PathBuf;
use std::sync::mpsc;
use std::time::{Duration, Instant};

use serde_json::Value;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;

use steplens_core::settings::BrowserSolution;
use steplens_core::Rect;

use super::{EnvCheck, ExecError, Outcome};

pub const BROWSER_LABEL: &str = "browser";

/// 页面初始化脚本：让 `window.open` 与 `target="_blank"` 在当前内置浏览器内打开，
/// 避免弹出不受控的新窗口。
const INIT_SCRIPT: &str = r#"
(() => {
  try {
    window.open = function (url) {
      if (url) window.location.href = String(url);
      return window;
    };
  } catch (e) {}
  try {
    document.addEventListener('click', function (e) {
      var a = e.target && e.target.closest ? e.target.closest('a[target="_blank"]') : null;
      if (a) a.target = '_self';
    }, true);
  } catch (e) {}
})();
"#;

/// 注入到每次脚本调用中的页面检索工具。
const JS_UTILS: &str = r#"
const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().toLowerCase();
const isVisible = (el) => {
  if (!el || !el.getBoundingClientRect) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const st = window.getComputedStyle(el);
  if (!st) return true;
  if (st.visibility === 'hidden' || st.display === 'none' || Number(st.opacity) === 0) return false;
  return true;
};
const docs = () => {
  const out = [document];
  const walk = (root) => {
    let frames = [];
    try { frames = Array.from(root.querySelectorAll('iframe')); } catch (e) {}
    for (const f of frames) {
      try {
        const d = f.contentDocument;
        if (d) { out.push(d); walk(d); }
      } catch (e) {}
    }
  };
  walk(document);
  return out;
};
const all = (sel) => {
  const res = [];
  for (const d of docs()) {
    try { res.push.apply(res, Array.from(d.querySelectorAll(sel))); } catch (e) {}
  }
  return res;
};
const labelOf = (el) => {
  const parts = [];
  const add = (v) => {
    const t = norm(v);
    if (t && t.length <= 200 && parts.indexOf(t) < 0) parts.push(t);
  };
  try {
    add(el.getAttribute && el.getAttribute('aria-label'));
    add(el.getAttribute && el.getAttribute('title'));
    add(el.getAttribute && el.getAttribute('placeholder'));
    add(el.getAttribute && el.getAttribute('alt'));
    add(el.getAttribute && el.getAttribute('aria-description'));
    if (el.id) {
      try {
        const l = document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
        if (l) add(l.innerText || l.textContent);
      } catch (e) {}
    }
    if (el.labels) for (const l of el.labels) add(l.innerText || l.textContent);
    const type = (el.type || '').toLowerCase();
    if ('value' in el && typeof el.value === 'string' && ['submit', 'button', 'reset'].indexOf(type) >= 0) {
      add(el.value);
    }
    if (el.getAttribute && el.getAttribute('name')) add(el.getAttribute('name'));
    const t = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    if (t && t.length <= 160) add(t);
  } catch (e) {}
  return parts;
};
const matchScore = (labels, target) => {
  let best = 0;
  for (const l of labels) {
    if (!l) continue;
    if (l === target) best = Math.max(best, 100);
    else if (l.startsWith(target) || target.startsWith(l)) best = Math.max(best, 80);
    else if (l.indexOf(target) >= 0) best = Math.max(best, 60);
    else if (l.length >= 2 && target.indexOf(l) >= 0) best = Math.max(best, 55);
  }
  return best;
};
const hasAny = (text, words) => words.some(function (w) { return text.indexOf(w) >= 0; });
const visibleInputs = () => all('input:not([type="hidden"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]),textarea,[contenteditable="true"],[role="textbox"],[role="searchbox"]').filter(function (el) { return isVisible(el) && !el.disabled && !el.readOnly; });
const searchFallback = () => {
  const list = visibleInputs();
  let best = null;
  for (const el of list) {
    let s = 0;
    const type = (el.type || '').toLowerCase();
    const role = (el.getAttribute('role') || '').toLowerCase();
    const meta = norm([el.id, el.getAttribute('name'), el.getAttribute('placeholder'), el.getAttribute('aria-label'), el.getAttribute('title'), el.className].join(' '));
    if (type === 'search' || role === 'searchbox') s += 40;
    if (hasAny(meta, ['search', '搜索', 'query', 'keyword', '关键词', 'sb_form_q', 'kw', 'wd'])) s += 25;
    const r = el.getBoundingClientRect();
    if (r.top < innerHeight * 0.45) s += 10;
    if (r.width >= 160) s += 5;
    if (!best || s > best.s) best = { el: el, s: s };
  }
  if (list.length === 1 && best) return best.el;
  return best && best.s >= 25 ? best.el : null;
};
const firstResultLink = () => {
  const known = ['#b_results li.b_algo h2 a', '#b_results .b_algo a[href]', '#search a h3', '#rso a h3', '.result__a', '.b_algo h2 a'];
  for (const sel of known) {
    for (const el of all(sel)) {
      if (!isVisible(el)) continue;
      let a = el.tagName.toLowerCase() === 'a' ? el : (el.closest ? el.closest('a[href]') : null);
      if (a && isVisible(a)) return a;
    }
  }
  const candidates = all('a[href^="http"]').filter(function (a) {
    if (!isVisible(a)) return false;
    try { if (a.closest('header, nav, footer')) return false; } catch (e) {}
    const r = a.getBoundingClientRect();
    if (r.top < 90 || r.width < 80) return false;
    const t = (a.innerText || '').trim();
    return t.length >= 8;
  });
  return candidates[0] || null;
};
const rectOf = (el) => {
  try { el.scrollIntoView({ block: 'center', inline: 'center' }); } catch (e) {}
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
};
"#;

fn page_script(body: &str) -> String {
    format!("(function(){{{JS_UTILS}\n{body}\n}})()")
}

fn target_literal(name: &str) -> String {
    serde_json::to_string(name.trim()).unwrap_or_else(|_| "\"\"".into())
}

fn value_literal(value: &str) -> String {
    serde_json::to_string(value).unwrap_or_else(|_| "\"\"".into())
}

fn eval_json(
    webview: &WebviewWindow,
    js: String,
    timeout: Duration,
) -> Result<Option<Value>, String> {
    let (tx, rx) = mpsc::channel::<String>();
    webview
        .eval_with_callback(js, move |raw| {
            let _ = tx.send(raw);
        })
        .map_err(|e| e.to_string())?;
    match rx.recv_timeout(timeout) {
        Ok(raw) => parse_eval_result(&raw),
        Err(_) => Err("等待内置浏览器脚本返回超时".into()),
    }
}

fn parse_eval_result(raw: &str) -> Result<Option<Value>, String> {
    let v: Value =
        serde_json::from_str(raw).map_err(|e| format!("脚本返回无法解析：{e}（{raw}）"))?;
    match v {
        Value::Null => Ok(None),
        Value::String(s) => {
            let t = s.trim();
            if t.is_empty() {
                return Ok(None);
            }
            match serde_json::from_str::<Value>(t) {
                Ok(inner) => Ok(Some(inner)),
                Err(_) => Ok(Some(Value::String(s))),
            }
        }
        other => Ok(Some(other)),
    }
}

fn wait_until_ready(webview: &WebviewWindow, timeout: Duration) -> Result<(), ExecError> {
    let deadline = Instant::now() + timeout;
    loop {
        if let Ok(Some(Value::String(state))) =
            eval_json(webview, "document.readyState".into(), Duration::from_millis(900))
        {
            if state == "complete" || state == "interactive" {
                return Ok(());
            }
        }
        if Instant::now() >= deadline {
            return Err(ExecError::new("browser", "内置浏览器页面加载超时"));
        }
        std::thread::sleep(Duration::from_millis(180));
    }
}

fn focus(webview: &WebviewWindow) {
    let _ = webview.show();
    let _ = webview.set_always_on_top(true);
    let _ = webview.set_focus();
}

/// 关闭内置浏览器窗口（若存在）。
pub fn close(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(BROWSER_LABEL) {
        let _ = w.close();
    }
}

/// 浏览器控制插件/扩展检测：内置浏览器使用随应用提供的控制脚本；
/// 系统默认浏览器需要安装对应的控制扩展。
pub fn probe_control(solution: BrowserSolution) -> EnvCheck {
    match solution {
        BrowserSolution::Builtin => EnvCheck::available(
            "内置浏览器控制脚本",
            Some("内置（随 StepLens 应用提供）".into()),
            Some(env!("CARGO_PKG_VERSION").into()),
            "内置浏览器控制脚本已就绪，无需额外安装",
        ),
        BrowserSolution::System => {
            if let Some((manifest, version)) = find_control_extension() {
                EnvCheck::available(
                    "系统默认浏览器控制扩展",
                    Some(manifest),
                    version,
                    "已检测到系统默认浏览器控制扩展",
                )
            } else {
                EnvCheck::unavailable(
                    "系统默认浏览器控制扩展",
                    None,
                    "未检测到系统默认浏览器的控制扩展",
                    Some(
                        "请在默认浏览器（Chrome / Edge）中安装 StepLens 浏览器控制扩展后重新检测，或改用内置浏览器"
                            .into(),
                    ),
                )
            }
        }
    }
}

fn extension_roots() -> Vec<PathBuf> {
    let mut roots = Vec::new();
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        let base = PathBuf::from(local);
        roots.push(base.join("Google").join("Chrome").join("User Data"));
        roots.push(base.join("Microsoft").join("Edge").join("User Data"));
        roots.push(base.join("BraveSoftware").join("Brave-Browser").join("User Data"));
    }
    if let Ok(home) = std::env::var("HOME") {
        let base = PathBuf::from(&home);
        roots.push(base.join("Library").join("Application Support").join("Google").join("Chrome"));
        roots.push(base.join("Library").join("Application Support").join("Microsoft Edge"));
        roots.push(base.join(".config").join("google-chrome"));
        roots.push(base.join(".config").join("microsoft-edge"));
    }
    roots
}

fn find_control_extension() -> Option<(String, Option<String>)> {
    for root in extension_roots() {
        let Ok(profiles) = std::fs::read_dir(&root) else {
            continue;
        };
        for profile in profiles.flatten() {
            let extensions = profile.path().join("Extensions");
            let Ok(entries) = std::fs::read_dir(&extensions) else {
                continue;
            };
            for entry in entries.flatten() {
                let Ok(versions) = std::fs::read_dir(entry.path()) else {
                    continue;
                };
                for ver in versions.flatten() {
                    let manifest = ver.path().join("manifest.json");
                    let Ok(text) = std::fs::read_to_string(&manifest) else {
                        continue;
                    };
                    let lower = text.to_lowercase();
                    if lower.contains("stepslens") || lower.contains("step lens") || lower.contains("steplens") {
                        let version = serde_json::from_str::<Value>(&text)
                            .ok()
                            .and_then(|v| v.get("version").and_then(|x| x.as_str()).map(|s| s.to_string()));
                        return Some((manifest.display().to_string(), version));
                    }
                }
            }
        }
    }
    None
}

/// 打开 URL：内置浏览器方案复用/创建受控 WebView；系统默认浏览器方案要求控制扩展可用。
pub fn open(app: &AppHandle, url: &str, solution: BrowserSolution) -> Result<Outcome, ExecError> {
    if solution == BrowserSolution::System {
        let check = probe_control(solution);
        if !check.available {
            return Err(ExecError::new(
                "browser_plugin_missing",
                format!("{}，无法控制系统默认浏览器", check.message),
            ));
        }
        app.opener()
            .open_url(url, None::<&str>)
            .map_err(|e| ExecError::new("browser", format!("打开系统默认浏览器失败：{e}")))?;
        std::thread::sleep(Duration::from_millis(1500));
        return Ok(Outcome {
            bounds: None,
            point: None,
        });
    }
    let parsed: tauri::Url = url
        .trim()
        .parse()
        .map_err(|e| ExecError::new("invalid_plan", format!("无效 URL：{e}")))?;
    let webview = match app.get_webview_window(BROWSER_LABEL) {
        Some(w) => {
            w.navigate(parsed.clone())
                .map_err(|e| ExecError::new("browser", format!("内置浏览器导航失败：{e}")))?;
            w
        }
        None => WebviewWindowBuilder::new(app, BROWSER_LABEL, WebviewUrl::External(parsed))
            .title("StepLens 内置浏览器")
            .inner_size(1180.0, 760.0)
            .min_inner_size(720.0, 480.0)
            .center()
            .always_on_top(true)
            .initialization_script(INIT_SCRIPT)
            .build()
            .map_err(|e| ExecError::new("browser", format!("创建内置浏览器失败：{e}")))?,
    };
    focus(&webview);
    // 首次导航或页面跳转后等待 DOM 就绪；SPA 慢一点也给一次重试。
    if let Err(e) = wait_until_ready(&webview, Duration::from_secs(20)) {
        std::thread::sleep(Duration::from_millis(600));
        wait_until_ready(&webview, Duration::from_secs(8)).map_err(|_| e)?;
    }
    // 给前端框架一点渲染时间。
    std::thread::sleep(Duration::from_millis(450));
    Ok(viewport_outcome(&webview))
}

fn viewport_outcome(webview: &WebviewWindow) -> Outcome {
    match (webview.inner_position(), webview.inner_size()) {
        (Ok(pos), Ok(size)) => {
            let rect = Rect::new(
                pos.x as f64,
                pos.y as f64,
                size.width as f64,
                size.height as f64,
            );
            Outcome {
                bounds: None,
                point: Some((
                    (rect.x + rect.w / 2.0).round() as i32,
                    (rect.y + rect.h / 2.0).round() as i32,
                )),
            }
        }
        _ => Outcome {
            bounds: None,
            point: None,
        },
    }
}

/// 把页面 CSS 像素矩形换算成屏幕物理像素矩形与中心点。
fn css_rect_to_outcome(
    webview: &WebviewWindow,
    value: &Value,
) -> Result<Outcome, ExecError> {
    let x = value.get("x").and_then(|v| v.as_f64()).unwrap_or(0.0);
    let y = value.get("y").and_then(|v| v.as_f64()).unwrap_or(0.0);
    let w = value.get("w").and_then(|v| v.as_f64()).unwrap_or(0.0);
    let h = value.get("h").and_then(|v| v.as_f64()).unwrap_or(0.0);
    let pos = webview
        .inner_position()
        .map_err(|e| ExecError::new("browser", format!("读取浏览器窗口位置失败：{e}")))?;
    let scale = webview
        .scale_factor()
        .map_err(|e| ExecError::new("browser", format!("读取浏览器缩放失败：{e}")))?;
    let rect = Rect::new(
        pos.x as f64 + x * scale,
        pos.y as f64 + y * scale,
        w * scale,
        h * scale,
    );
    let point = (
        (rect.x + rect.w / 2.0).round() as i32,
        (rect.y + rect.h / 2.0).round() as i32,
    );
    Ok(Outcome {
        bounds: Some(rect),
        point: Some(point),
    })
}

fn browser(app: &AppHandle) -> Result<WebviewWindow, ExecError> {
    let webview = app
        .get_webview_window(BROWSER_LABEL)
        .ok_or_else(|| ExecError::new("browser", "内置浏览器尚未打开"))?;
    focus(&webview);
    Ok(webview)
}

/// 在内置浏览器中按文本/无障碍名称点击控件。
pub fn click(app: &AppHandle, name: &str) -> Result<Outcome, ExecError> {
    let webview = browser(app)?;
    let body = format!(
        r#"
const target = norm({target});
const sel = 'a,button,input,summary,textarea,select,[role="button"],[role="link"],[role="menuitem"],[role="tab"],[role="option"],[role="checkbox"],[role="radio"],[role="switch"],[role="treeitem"],[onclick],[contenteditable="true"],[tabindex]:not([tabindex="-1"])';
let best = null;
for (const el of all(sel)) {{
  if (!isVisible(el) || el.disabled) continue;
  let score = matchScore(labelOf(el), target);
  if (score <= 0) continue;
  const tag = el.tagName.toLowerCase();
  const role = (el.getAttribute('role') || '').toLowerCase();
  if (['a', 'button', 'summary'].indexOf(tag) >= 0 || ['button', 'link', 'menuitem', 'tab', 'option', 'checkbox', 'radio', 'switch', 'treeitem'].indexOf(role) >= 0) score += 10;
  if (el.type && ['submit', 'button'].indexOf(el.type.toLowerCase()) >= 0) score += 6;
  const r = el.getBoundingClientRect();
  if (r.width * r.height > 500000) score -= 20;
  if (!best || score > best.score) best = {{ el: el, score: score }};
}}
let fbFormSubmit = false;
if (!best) {{
  let fb = null;
  if (hasAny(target, ['第一条', '首个', '第一项', '第一个', 'first result', 'first link', '排名第一'])) {{
    fb = firstResultLink();
  }}
  if (!fb && hasAny(target, ['搜索', 'search', '提交', 'submit', '查询', 'query', '确定', '确认'])) {{
    const active = document.activeElement;
    const form = (active && active.closest ? active.closest('form') : null) || document.querySelector('form#sb_form, form[role="search"], form[action*="search"]');
    if (form) {{
      const ctrls = Array.from(form.querySelectorAll('input[type="submit"],button[type="submit"],button,label[for]')).filter(isVisible);
      const sub = ctrls.find(function (el) {{
        const meta = labelOf(el).join(' ') + ' ' + (el.getAttribute('for') || '');
        return hasAny(meta, ['搜索', 'search', '提交', 'submit', '查询', '百度一下', '必应']);
      }}) || ctrls[0];
      if (sub) fb = sub;
      else if (active && active.tagName && active.tagName.toLowerCase().match(/input|textarea/)) {{
        fb = active;
        fbFormSubmit = true;
      }}
    }}
    if (!fb) {{
      const p = document.querySelector('input[type="submit"],button[type="submit"],button#search_icon,label[for="sb_form_go"]');
      if (p && isVisible(p)) fb = p;
    }}
  }}
  if (fb) best = {{ el: fb, score: 1 }};
}}
if (!best) return JSON.stringify({{ ok: false, error: 'not_found', message: '未找到匹配控件', url: location.href, title: document.title }});
const info = rectOf(best.el);
const label = (best.el.getAttribute('aria-label') || best.el.innerText || best.el.value || '').trim().slice(0, 120);
setTimeout(function() {{
  if (fbFormSubmit) {{
    try {{
      const form = best.el.closest ? best.el.closest('form') : null;
      if (form) {{
        if (typeof form.requestSubmit === 'function') form.requestSubmit(); else form.submit();
      }}
    }} catch (e) {{}}
    return;
  }}
  try {{ best.el.click(); }} catch (e) {{
    try {{ best.el.dispatchEvent(new MouseEvent('click', {{ bubbles: true, cancelable: true, view: window }})); }} catch (_) {{}}
  }}
}}, 30);
return JSON.stringify({{ ok: true, x: info.x, y: info.y, w: info.w, h: info.h, label: label, url: location.href, title: document.title }});
"#,
        target = target_literal(name)
    );
    let val = eval_json(&webview, page_script(&body), Duration::from_secs(6))
        .map_err(|e| ExecError::new("browser", format!("内置浏览器脚本执行失败：{e}")))?
        .ok_or_else(|| ExecError::new("browser", "内置浏览器没有返回结果"))?;
    if !val.get("ok").and_then(|v| v.as_bool()).unwrap_or(false) {
        let title = val.get("title").and_then(|v| v.as_str()).unwrap_or("");
        return Err(ExecError::new(
            "not_found",
            format!("内置浏览器页面「{title}」未找到控件「{name}」"),
        ));
    }
    let outcome = css_rect_to_outcome(&webview, &val)?;
    // 点击可能触发跳转或异步渲染，稍等页面稳定后再截图。
    std::thread::sleep(Duration::from_millis(650));
    let _ = wait_until_ready(&webview, Duration::from_secs(10));
    std::thread::sleep(Duration::from_millis(350));
    Ok(outcome)
}

/// 在内置浏览器中查找输入框并按标签/占位符填写内容。
pub fn set_value(app: &AppHandle, name: &str, value: &str) -> Result<Outcome, ExecError> {
    let webview = browser(app)?;
    let body = format!(
        r#"
const target = norm({target});
const value = {value};
const sel = 'input:not([type="hidden"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]),textarea,select,[contenteditable="true"],[role="textbox"],[role="searchbox"],[role="combobox"]';
let best = null;
for (const el of all(sel)) {{
  if (!isVisible(el) || el.disabled || el.readOnly) continue;
  const labels = labelOf(el);
  if (el.id) labels.push(norm(el.id));
  const nm = el.getAttribute && el.getAttribute('name');
  if (nm) labels.push(norm(nm));
  const score = matchScore(labels, target);
  if (score <= 0) continue;
  if (!best || score > best.score) best = {{ el: el, score: score }};
}}
if (!best && hasAny(target, ['搜索', 'search', '查询', '关键词', 'keyword', '输入框', 'input', '文本框', 'textbox'])) {{
  const fb = searchFallback();
  if (fb) best = {{ el: fb, score: 1 }};
}}
if (!best) return JSON.stringify({{ ok: false, error: 'not_found', message: '未找到匹配输入框', url: location.href, title: document.title }});
const el = best.el;
const info = rectOf(el);
try {{ el.focus(); }} catch (e) {{}}
if (el.tagName === 'SELECT') {{
  const opts = Array.from(el.options || []);
  const want = norm(value);
  const opt = opts.find(function (o) {{ return norm(o.value) === want || norm(o.text) === want; }}) || opts.find(function (o) {{ return norm(o.text).indexOf(want) >= 0 || norm(o.value).indexOf(want) >= 0; }});
  if (!opt) return JSON.stringify({{ ok: false, error: 'not_found', message: '下拉框没有匹配项', url: location.href, title: document.title }});
  el.value = opt.value;
  el.dispatchEvent(new Event('input', {{ bubbles: true }}));
  el.dispatchEvent(new Event('change', {{ bubbles: true }}));
}} else if (el.isContentEditable) {{
  el.textContent = value;
  el.dispatchEvent(new InputEvent('input', {{ bubbles: true, inputType: 'insertText', data: value }}));
  el.dispatchEvent(new Event('change', {{ bubbles: true }}));
}} else {{
  const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const desc = Object.getOwnPropertyDescriptor(proto, 'value');
  if (desc && desc.set) desc.set.call(el, value); else el.value = value;
  el.dispatchEvent(new Event('input', {{ bubbles: true }}));
  el.dispatchEvent(new Event('change', {{ bubbles: true }}));
}}
const actual = ('value' in el ? el.value : (el.textContent || '')).slice(0, 120);
return JSON.stringify({{ ok: true, x: info.x, y: info.y, w: info.w, h: info.h, actual: actual, url: location.href, title: document.title }});
"#,
        target = target_literal(name),
        value = value_literal(value)
    );
    let val = eval_json(&webview, page_script(&body), Duration::from_secs(6))
        .map_err(|e| ExecError::new("browser", format!("内置浏览器脚本执行失败：{e}")))?
        .ok_or_else(|| ExecError::new("browser", "内置浏览器没有返回结果"))?;
    if !val.get("ok").and_then(|v| v.as_bool()).unwrap_or(false) {
        let title = val.get("title").and_then(|v| v.as_str()).unwrap_or("");
        return Err(ExecError::new(
            "not_found",
            format!("内置浏览器页面「{title}」未找到输入框「{name}」"),
        ));
    }
    std::thread::sleep(Duration::from_millis(180));
    css_rect_to_outcome(&webview, &val)
}

/// 等待页面在按键/输入后稳定（例如回车触发搜索跳转）。
pub fn settle(app: &AppHandle) {
    if let Some(webview) = app.get_webview_window(BROWSER_LABEL) {
        std::thread::sleep(Duration::from_millis(600));
        let _ = wait_until_ready(&webview, Duration::from_secs(8));
        std::thread::sleep(Duration::from_millis(300));
    }
}

/// 把焦点还给内置浏览器窗口（用于随后的物理按键/文本输入）。
pub fn focus_window(app: &AppHandle) -> Result<(), ExecError> {
    let _webview = browser(app)?;
    std::thread::sleep(Duration::from_millis(120));
    Ok(())
}

/// 当前页面焦点元素的矩形，用于给按键/输入步骤截图圈选。
pub fn active_element_outcome(app: &AppHandle) -> Outcome {
    let Ok(webview) = browser(app) else {
        return Outcome { bounds: None, point: None };
    };
    let body = r#"
const el = document.activeElement;
if (!el || el === document.body || el === document.documentElement) return JSON.stringify({ ok: false });
const r = el.getBoundingClientRect();
if (r.width < 2 || r.height < 2) return JSON.stringify({ ok: false });
return JSON.stringify({ ok: true, x: r.left, y: r.top, w: r.width, h: r.height });
"#;
    if let Ok(Some(val)) = eval_json(&webview, page_script(body), Duration::from_millis(1500)) {
        if val.get("ok").and_then(|v| v.as_bool()).unwrap_or(false) {
            if let Ok(outcome) = css_rect_to_outcome(&webview, &val) {
                return outcome;
            }
        }
    }
    viewport_outcome(&webview)
}
