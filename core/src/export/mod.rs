//! 文档导出：Markdown、独立 HTML 分享页、Word（.docx）与 PDF。
//!
//! HTML / Markdown 只依赖文档里的相对路径；docx / pdf 需要读取截图原始
//! 字节来合成标注图层，因此接收一个按文件名加载截图的回调，核心层仍不
//! 假设存储位置。

mod docx;
mod html;
mod markdown;
mod pdf;
mod render;

pub use docx::to_docx;
pub use html::to_html;
pub use markdown::to_markdown;
pub use pdf::to_pdf;

/// docx / pdf 导出过程中的错误。
#[derive(Debug, thiserror::Error)]
pub enum ExportError {
    #[error("生成 Word 文档失败：{0}")]
    Docx(String),
    #[error("生成 PDF 失败：{0}")]
    Pdf(String),
}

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