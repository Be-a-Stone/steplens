//! 文档导出：Markdown 与独立 HTML 分享页。
//!
//! 两者都只依赖文档里的相对路径，不假设存储位置。

mod html;
mod markdown;

pub use html::to_html;
pub use markdown::to_markdown;

use crate::domain::Document;

fn escape_html(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(c),
        }
    }
    out
}

fn step_number_label(doc: &Document) -> String {
    format!("{} 个步骤", doc.visible_steps().count())
}