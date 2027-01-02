//! 内置浏览器：在主窗口内创建子 Webview，嵌入工作台右侧面板。
//!
//! 前端负责测量右侧面板视口并调用 `browser_set_bounds` 同步位置与尺寸；
//! 本模块维护子 Webview 的创建 / 导航 / 前进后退 / 刷新 / 显隐 / 关闭，
//! 并通过 `sl://browser-state` 事件把当前网址、标题与加载状态回传给主界面。

use std::sync::Mutex;

use serde::Serialize;
use tauri::webview::{NewWindowResponse, PageLoadEvent, WebviewBuilder};
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, WebviewUrl};

const LABEL: &str = "builtin-browser";

/// 子 Webview 覆盖在右侧面板视口区域，外部页面无法使用 Tauri API。
const LINK_SCRIPT: &str = r#"(function () {
  try {
    window.open = function (u) {
      if (u) window.location.href = String(u);
      return null;
    };
    document.addEventListener(
      "click",
      function (e) {
        var el = e.target;
        var a = el && el.closest ? el.closest("a[href]") : null;
        if (!a) return;
        if (a.target === "_blank" || e.ctrlKey || e.metaKey || e.shiftKey) {
          e.preventDefault();
          window.location.href = a.href;
        }
      },
      true,
    );
  } catch (err) {}
})();"#;

struct BrowserState {
    /// 面板视口相对主窗口内容区的逻辑坐标与尺寸（CSS 像素）。
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    url: String,
    title: String,
    loading: bool,
}

static STATE: Mutex<BrowserState> = Mutex::new(BrowserState {
    x: 320.0,
    y: 100.0,
    width: 440.0,
    height: 620.0,
    url: String::new(),
    title: String::new(),
    loading: false,
});

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct BrowserStatus {
    pub open: bool,
    pub url: String,
    pub title: String,
    pub loading: bool,
}

fn snapshot(app: &AppHandle) -> BrowserStatus {
    let st = STATE.lock().unwrap();
    BrowserStatus {
        open: app.get_webview(LABEL).is_some(),
        url: st.url.clone(),
        title: st.title.clone(),
        loading: st.loading,
    }
}

fn emit_status(app: &AppHandle) {
    let status = snapshot(app);
    let _ = app.emit("sl://browser-state", status);
}

/// 把用户输入整理成可访问的 http/https 网址；非网址内容转为 Bing 搜索。
fn normalize_url(raw: &str) -> Result<tauri::Url, String> {
    let input = raw.trim();
    if input.is_empty() {
        return Err("请输入网址或搜索内容".into());
    }
    let candidate = if input.contains("://") {
        input.to_string()
    } else if input.contains('.') || input.starts_with("localhost") || input.starts_with('[') {
        format!("https://{input}")
    } else {
        let mut url = tauri::Url::parse("https://www.bing.com/search")
            .map_err(|e| format!("无法构造搜索链接：{e}"))?;
        url.query_pairs_mut().append_pair("q", input);
        return Ok(url);
    };
    let url = tauri::Url::parse(&candidate).map_err(|_| format!("无法识别的网址：{raw}"))?;
    match url.scheme() {
        "http" | "https" => Ok(url),
        _ => Err("内置浏览器仅支持 http / https 网址".into()),
    }
}

fn ensure_webview(app: &AppHandle, url: tauri::Url) -> Result<(), String> {
    if let Some(wv) = app.get_webview(LABEL) {
        return wv.navigate(url).map_err(|e| format!("导航失败：{e}"));
    }
    let window = app
        .get_window("main")
        .ok_or_else(|| "未找到主窗口，无法创建内置浏览器".to_string())?;
    let (x, y, width, height) = {
        let st = STATE.lock().unwrap();
        (st.x, st.y, st.width.max(80.0), st.height.max(80.0))
    };
    let app_title = app.clone();
    let app_load = app.clone();
    let mut builder = WebviewBuilder::new(LABEL, WebviewUrl::External(url))
        .focused(true)
        .initialization_script(LINK_SCRIPT)
        .on_navigation(|u| matches!(u.scheme(), "http" | "https" | "about"))
        .on_new_window(|_url, _features| NewWindowResponse::Deny)
        .on_document_title_changed(move |_wv, title| {
            {
                let mut st = STATE.lock().unwrap();
                st.title = title;
            }
            emit_status(&app_title);
        })
        .on_page_load(move |_wv, payload| {
            {
                let mut st = STATE.lock().unwrap();
                let url = payload.url().to_string();
                if !url.is_empty() && url != "about:blank" {
                    st.url = url;
                }
                st.loading = matches!(payload.event(), PageLoadEvent::Started);
            }
            emit_status(&app_load);
        });
    if let Some(dir) = crate::webview_data_dir() {
        builder = builder.data_directory(dir.join("browser"));
    }
    window
        .add_child(
            builder,
            LogicalPosition::new(x, y),
            LogicalSize::new(width, height),
        )
        .map_err(|e| format!("创建内置浏览器失败：{e}"))?;
    Ok(())
}

#[tauri::command]
pub fn browser_status(app: AppHandle) -> BrowserStatus {
    snapshot(&app)
}

#[tauri::command]
pub fn browser_navigate(app: AppHandle, url: String) -> Result<BrowserStatus, String> {
    let parsed = normalize_url(&url)?;
    {
        let mut st = STATE.lock().unwrap();
        st.url = parsed.to_string();
        st.loading = true;
    }
    if let Err(e) = ensure_webview(&app, parsed) {
        let mut st = STATE.lock().unwrap();
        st.loading = false;
        drop(st);
        emit_status(&app);
        return Err(e);
    }
    let status = snapshot(&app);
    let _ = app.emit("sl://browser-state", status.clone());
    Ok(status)
}

#[tauri::command]
pub fn browser_back(app: AppHandle) -> Result<(), String> {
    if let Some(wv) = app.get_webview(LABEL) {
        wv.eval("history.back()")
            .map_err(|e| format!("后退失败：{e}"))?;
    }
    Ok(())
}

#[tauri::command]
pub fn browser_forward(app: AppHandle) -> Result<(), String> {
    if let Some(wv) = app.get_webview(LABEL) {
        wv.eval("history.forward()")
            .map_err(|e| format!("前进失败：{e}"))?;
    }
    Ok(())
}

#[tauri::command]
pub fn browser_reload(app: AppHandle) -> Result<(), String> {
    if let Some(wv) = app.get_webview(LABEL) {
        wv.reload().map_err(|e| format!("刷新失败：{e}"))?;
    }
    Ok(())
}

#[tauri::command]
pub fn browser_set_bounds(
    app: AppHandle,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> Result<(), String> {
    let (w, h) = (width.max(1.0), height.max(1.0));
    {
        let mut st = STATE.lock().unwrap();
        st.x = x;
        st.y = y;
        st.width = w;
        st.height = h;
    }
    if let Some(wv) = app.get_webview(LABEL) {
        wv.set_position(LogicalPosition::new(x, y))
            .map_err(|e| format!("调整内置浏览器位置失败：{e}"))?;
        wv.set_size(LogicalSize::new(w, h))
            .map_err(|e| format!("调整内置浏览器尺寸失败：{e}"))?;
    }
    Ok(())
}

#[tauri::command]
pub fn browser_show(app: AppHandle) -> Result<(), String> {
    if let Some(wv) = app.get_webview(LABEL) {
        wv.show().map_err(|e| format!("显示内置浏览器失败：{e}"))?;
    }
    Ok(())
}

#[tauri::command]
pub fn browser_hide(app: AppHandle) -> Result<(), String> {
    if let Some(wv) = app.get_webview(LABEL) {
        wv.hide().map_err(|e| format!("隐藏内置浏览器失败：{e}"))?;
    }
    Ok(())
}

#[tauri::command]
pub fn browser_close(app: AppHandle) -> Result<BrowserStatus, String> {
    if let Some(wv) = app.get_webview(LABEL) {
        let _ = wv.close();
    }
    {
        let mut st = STATE.lock().unwrap();
        st.loading = false;
        st.title.clear();
    }
    let status = snapshot(&app);
    let _ = app.emit("sl://browser-state", status.clone());
    Ok(status)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_url_accepts_urls_and_keywords() {
        assert_eq!(normalize_url("example.com").unwrap().as_str(), "https://example.com/");
        assert_eq!(
            normalize_url("https://lyq.homes/docs").unwrap().as_str(),
            "https://lyq.homes/docs"
        );
        let search = normalize_url("StepLens 教程").unwrap();
        assert!(search.as_str().starts_with("https://www.bing.com/search?q="));
        assert!(search.as_str().contains("StepLens"));
        assert!(normalize_url("   ").is_err());
        assert!(normalize_url("file:///C:/Windows/win.ini").is_err());
    }
}
