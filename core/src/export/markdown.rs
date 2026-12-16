use super::step_number_label;
use crate::domain::Document;

pub fn to_markdown(doc: &Document) -> String {
    let mut out = String::new();
    out.push_str(&format!("# {}\n\n", doc.title));
    let meta_bits = [
        (!doc.capture.app_name.is_empty()).then(|| format!("应用：{}", doc.capture.app_name)),
        Some(step_number_label(doc)),
    ];
    let meta: Vec<String> = meta_bits.into_iter().flatten().collect();
    if !meta.is_empty() {
        out.push_str(&format!("_{}_\n\n", meta.join(" · ")));
    }

    for (n, step) in doc.visible_steps() {
        let title = if step.title.trim().is_empty() {
            format!("步骤 {n}")
        } else {
            step.title.trim().to_string()
        };
        out.push_str(&format!("## {n}. {title}\n\n"));
        if !step.description.trim().is_empty() {
            out.push_str(&format!("{}\n\n", step.description.trim()));
        }
        let details = step.detail_lines();
        if !details.is_empty() {
            for line in details {
                out.push_str(&format!("- {line}\n"));
            }
            out.push('\n');
        }
        for t in &step.text_annotations {
            let text = t.text.replace(['\r', '\n'], " ");
            let text = text.trim();
            if !text.is_empty() {
                out.push_str(&format!("> 标注：{}\n\n", text));
            }
        }
        if let Some(shot) = &step.shot {
            out.push_str(&format!("![步骤 {n}](shots/{})\n\n", shot.file));
        }
    }

    out.push_str(&format!("---\n\n由 StepLens 生成 · {}\n", doc.updated_at));
    out
}