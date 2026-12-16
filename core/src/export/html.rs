use super::{escape_html, step_number_label};
use crate::domain::{AnnotationType, Document};

/// 生成一个自包含的 HTML 分享页（图片走相对 `shots/` 目录）。
/// 标注与脱敏都用 CSS 百分比定位，保证任意宽度下与截图对齐。
pub fn to_html(doc: &Document) -> String {
    let mut steps = String::new();
    for (n, step) in doc.visible_steps() {
        let title = if step.title.trim().is_empty() {
            format!("步骤 {n}")
        } else {
            step.title.clone()
        };
        let mut layers = String::new();

        if let Some(shot) = &step.shot {
            let mut overlays = String::new();
            if let Some(ann) = &step.annotation {
                overlays.push_str(&overlay(ann, true));
            }
            for ann in &step.manual_annotations {
                overlays.push_str(&overlay(ann, false));
            }
            for red in &step.redactions {
                overlays.push_str(&format!(
                    r#"<div class="redact" style="left:{:.4}%;top:{:.4}%;width:{:.4}%;height:{:.4}%"></div>"#,
                    red.r.x * 100.0,
                    red.r.y * 100.0,
                    red.r.w * 100.0,
                    red.r.h * 100.0
                ));
            }
            for t in &step.text_annotations {
                let text = t.text.trim();
                if text.is_empty() {
                    continue;
                }
                overlays.push_str(&format!(
                    r#"<span class="textmark" style="left:{:.4}%;top:{:.4}%;font-size:{:.3}cqw">{}</span>"#,
                    t.x * 100.0,
                    t.y * 100.0,
                    (t.size * 100.0).clamp(1.0, 20.0),
                    escape_html(text)
                ));
            }
            layers = format!(
                r#"<div class="shot"><img src="shots/{}" alt="步骤 {n}" loading="lazy">{overlays}</div>"#,
                escape_html(&shot.file)
            );
        }

        let desc = if step.description.trim().is_empty() {
            String::new()
        } else {
            format!(r#"<p class="desc">{}</p>"#, escape_html(step.description.trim()))
        };
        let details = step.detail_lines();
        let detail_html = if details.is_empty() {
            String::new()
        } else {
            let items: String = details
                .iter()
                .map(|l| format!("<li>{}</li>", escape_html(l)))
                .collect();
            format!(r#"<ul class="detail">{items}</ul>"#)
        };

        steps.push_str(&format!(
            r#"<li class="step"><div class="num">{n}</div><div class="body"><h2>{}</h2>{desc}{detail_html}{layers}</div></li>"#,
            escape_html(&title)
        ));
    }

    let app = if doc.capture.app_name.is_empty() {
        String::new()
    } else {
        format!(r#"<span class="chip">{}</span>"#, escape_html(&doc.capture.app_name))
    };

    format!(
        r#"<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title}</title>
<style>{css}</style></head>
<body>
<main class="doc">
<header><h1>{title}</h1><div class="meta">{app}<span class="chip">{count}</span></div></header>
<ol class="steps">{steps}</ol>
<footer>由 StepLens 生成 · {updated}</footer>
</main>
</body></html>"#,
        title = escape_html(&doc.title),
        app = app,
        count = step_number_label(doc),
        steps = steps,
        updated = escape_html(&doc.updated_at),
        css = CSS,
    )
}

fn overlay(ann: &crate::domain::Annotation, auto: bool) -> String {
    let radius = match ann.kind {
        AnnotationType::Rect => "10px",
        AnnotationType::Ellipse => "50%",
    };
    let cls = if auto { "mark auto" } else { "mark manual" };
    format!(
        r#"<div class="{cls}" style="left:{x:.4}%;top:{y:.4}%;width:{w:.4}%;height:{h:.4}%;border-radius:{radius}"></div>"#,
        cls = cls,
        x = ann.r.x * 100.0,
        y = ann.r.y * 100.0,
        w = ann.r.w * 100.0,
        h = ann.r.h * 100.0,
        radius = radius,
    )
}

const CSS: &str = r#"
:root{--bg:#f6f7f9;--card:#fff;--ink:#1a1d21;--muted:#6b7280;--accent:#e8452c;--line:#e6e8ec}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 -apple-system,"PingFang SC","Segoe UI",Roboto,sans-serif}
.doc{max-width:880px;margin:0 auto;padding:48px 24px 80px}
header h1{margin:0 0 12px;font-size:34px;letter-spacing:-.02em}
.meta{display:flex;gap:8px;flex-wrap:wrap}
.chip{background:#eef0f3;color:var(--muted);border-radius:999px;padding:3px 12px;font-size:13px}
.steps{list-style:none;margin:36px 0 0;padding:0;display:flex;flex-direction:column;gap:28px}
.step{display:flex;gap:18px;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:20px;box-shadow:0 1px 2px rgba(16,24,40,.04)}
.num{flex:0 0 34px;height:34px;border-radius:50%;background:var(--accent);color:#fff;font-weight:600;display:flex;align-items:center;justify-content:center}
.body{flex:1;min-width:0}
.body h2{margin:2px 0 6px;font-size:19px}
.desc{margin:0 0 14px;color:var(--muted)}
.detail{margin:0 0 14px;padding-left:18px;color:var(--muted);font-size:14px}
.shot{position:relative;border-radius:10px;overflow:hidden;border:1px solid var(--line);background:#fff;container-type:inline-size}
.shot img{display:block;width:100%;height:auto}
.mark{position:absolute;border:3px solid var(--accent);box-shadow:0 0 0 3px rgba(232,69,44,.18);pointer-events:none}
.mark.manual{border-color:#2f6fed;box-shadow:0 0 0 3px rgba(47,111,237,.18)}
.redact{position:absolute;background:#111;filter:blur(1px);opacity:.92}
.textmark{position:absolute;max-width:70%;white-space:pre-wrap;color:#fff;background:rgba(20,24,30,.82);padding:.12em .4em;border-radius:.35em;font-size:14px;line-height:1.35;box-shadow:0 1px 4px rgba(0,0,0,.25)}
footer{margin-top:40px;color:var(--muted);font-size:13px;text-align:center}
@media(max-width:600px){.doc{padding:28px 16px}.step{flex-direction:column}.num{margin-bottom:4px}}
"#;