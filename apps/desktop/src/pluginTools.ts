import type { Document, Step } from "./api";
import type { PluginDef } from "./plugins";

export type PluginOutput = {
  filename: string;
  content: string;
  mime: string;
  copyLabel: string;
  formatLabel: string;
  notes: string[];
  summary: string;
};

const STEP_KIND_LABEL: Record<Step["kind"], string> = {
  click: "点击",
  double_click: "双击",
  right_click: "右键",
  key_press: "按键",
  scroll: "滚动",
  type: "输入",
  focus: "定位",
  manual: "操作",
  multi_select: "多选",
  text_select: "选中文字",
  zoom: "缩放",
  drag: "拖动",
};

const SELECTION_STATE_LABEL: Record<string, string> = {
  checked: "已勾选",
  unchecked: "未勾选",
  indeterminate: "部分勾选",
  selected: "已选中",
  deselected: "已取消选中",
};

export function stepKindLabel(kind: Step["kind"]): string {
  return STEP_KIND_LABEL[kind] ?? "操作";
}

export function slugifyFilename(title: string): string {
  const cleaned = String(title || "")
    .replace(/[\\/:*?"<>|\r\n]+/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[ .-]+|[ .-]+$/g, "")
    .slice(0, 60);
  return cleaned || "StepLens 文档";
}

export function escapeHtml(value: string): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function detailLines(step: Step): string[] {
  const d = step.detail;
  if (!d) return [];
  const out: string[] = [];
  if (d.selection && d.selection.length) {
    const parts = d.selection.map((it) => {
      const name = (it.name || "").trim() || "未命名项";
      const role = (it.role || "").trim() ? `（${it.role.trim()}）` : "";
      return `${name}${role}：${SELECTION_STATE_LABEL[it.state] ?? "状态变化"}`;
    });
    out.push(`选择项：${parts.join("、")}`);
  }
  if (d.selectedText && d.selectedText.trim()) {
    out.push(`选中文字：${d.selectedText.trim()}`);
  }
  if (d.zoom) {
    const dir = d.zoom.direction === "in" ? "放大" : d.zoom.direction === "out" ? "缩小" : d.zoom.direction === "reset" ? "重置缩放" : "缩放";
    out.push(`缩放：${dir}`);
  }
  if (d.drag) {
    out.push(
      `拖动：(${d.drag.fromX.toFixed(0)}, ${d.drag.fromY.toFixed(0)}) → (${d.drag.toX.toFixed(0)}, ${d.drag.toY.toFixed(0)})`,
    );
  }
  return out;
}

function visibleSteps(doc: Document): Step[] {
  return (doc.steps || []).filter((s) => !s.hidden);
}

function appInfo(doc: Document): string {
  const app = doc.capture?.appName?.trim();
  return app ? `应用：${app}` : "";
}

export function buildCsdnMarkdown(doc: Document): string {
  const steps = visibleSteps(doc);
  const lines: string[] = [];
  lines.push(`# ${doc.title || "未命名教程"}`, "");
  const meta = [appInfo(doc), `${steps.length} 步`, "由 StepLens 生成"].filter(Boolean);
  lines.push(`> ${meta.join(" · ")}`, "");
  lines.push("本文记录了一套完整的软件操作流程，按步骤配图说明，便于跟随实践。", "");

  steps.forEach((step, i) => {
    const n = i + 1;
    lines.push(`## ${n}. ${step.title?.trim() || `步骤 ${n}`}`, "");
    if (step.kind) lines.push(`**操作类型**：${stepKindLabel(step.kind)}`, "");
    if (step.description?.trim()) lines.push(step.description.trim(), "");
    if (step.key?.trim()) lines.push(`- 快捷键：\`${step.key.trim()}\``, "");
    for (const line of detailLines(step)) lines.push(`- ${line}`);
    if (detailLines(step).length) lines.push("");
    for (const t of step.textAnnotations || []) {
      if (t.text?.trim()) lines.push(`> 标注：${t.text.trim()}`, "");
    }
    if (step.note?.trim()) lines.push(`> 备注：${step.note.trim()}`, "");
    if (step.shot) {
      lines.push(`![步骤 ${n}：${step.title || ""}](shots/${step.shot.file})`, "");
    }
  });

  lines.push("---", "", `*本文由 StepLens 生成 · ${doc.updatedAt || ""}*`, "");
  return lines.join("\n");
}

export function buildSlidesMarkdown(doc: Document): string {
  const steps = visibleSteps(doc);
  const slides: string[] = [];

  slides.push(
    [
      `## 幻灯片 1：封面`,
      "",
      `# ${doc.title || "未命名教程"}`,
      "",
      appInfo(doc) ? `- ${appInfo(doc)}` : "",
      `- 共 ${steps.length} 步`,
      "- 由 StepLens 生成",
    ]
      .filter(Boolean)
      .join("\n"),
  );

  steps.forEach((step, i) => {
    const n = i + 1;
    const bullets: string[] = [];
    bullets.push(`- 操作：${stepKindLabel(step.kind)}`);
    if (step.description?.trim()) bullets.push(`- 说明：${step.description.trim()}`);
    if (step.key?.trim()) bullets.push(`- 快捷键：${step.key.trim()}`);
    for (const line of detailLines(step)) bullets.push(`- ${line}`);
    if (step.shot) bullets.push(`- 截图：shots/${step.shot.file}`);
    slides.push([`## 幻灯片 ${n + 1}：${step.title?.trim() || `步骤 ${n}`}`, "", ...bullets].join("\n"));
  });

  const summary = steps.slice(0, 6).map((s, i) => `${i + 1}. ${s.title || `步骤 ${i + 1}`}`);
  slides.push(
    [
      `## 幻灯片 ${steps.length + 2}：总结`,
      "",
      ...summary.map((s) => `- ${s}`),
      "",
      "- 回顾关键步骤，动手实践一遍",
    ].join("\n"),
  );

  return [`# ${doc.title || "未命名教程"} — 演示大纲`, "", slides.join("\n\n---\n\n"), ""].join("\n");
}

function wechatOverlay(step: Step): string {
  const parts: string[] = [];
  const ann = step.annotation;
  if (ann?.r) {
    const r = ann.r;
    const radius = ann.kind === "ellipse" ? "border-radius:50%;" : "border-radius:8px;";
    parts.push(
      `<div style="position:absolute;left:${(r.x * 100).toFixed(3)}%;top:${(r.y * 100).toFixed(3)}%;width:${(r.w * 100).toFixed(3)}%;height:${(r.h * 100).toFixed(3)}%;border:3px solid #e8452c;box-sizing:border-box;${radius}"></div>`,
    );
  }
  for (const red of step.redactions || []) {
    const r = red.r;
    parts.push(
      `<div style="position:absolute;left:${(r.x * 100).toFixed(3)}%;top:${(r.y * 100).toFixed(3)}%;width:${(r.w * 100).toFixed(3)}%;height:${(r.h * 100).toFixed(3)}%;background:#111;opacity:.92"></div>`,
    );
  }
  for (const t of step.textAnnotations || []) {
    if (!t.text?.trim()) continue;
    parts.push(
      `<span style="position:absolute;left:${(t.x * 100).toFixed(3)}%;top:${(t.y * 100).toFixed(3)}%;font-size:${Math.max(1, Math.min(20, t.size * 100)).toFixed(3)}cqw;color:#fff;background:rgba(20,24,30,.82);padding:2px 6px;border-radius:4px">${escapeHtml(t.text.trim())}</span>`,
    );
  }
  return parts.join("");
}

export function buildWechatHtml(doc: Document): string {
  const steps = visibleSteps(doc);
  const sections: string[] = [];
  steps.forEach((step, i) => {
    const n = i + 1;
    const title = escapeHtml(step.title?.trim() || `步骤 ${n}`);
    const desc = step.description?.trim()
      ? `<p style="margin:0 0 12px;color:#555;font-size:15px;line-height:1.75">${escapeHtml(step.description.trim())}</p>`
      : "";
    const details = detailLines(step);
    const detailHtml = details.length
      ? `<ul style="margin:0 0 12px;padding-left:20px;color:#666;font-size:14px;line-height:1.7">${details
          .map((l) => `<li>${escapeHtml(l)}</li>`)
          .join("")}</ul>`
      : "";
    const textMarks = (step.textAnnotations || [])
      .filter((t) => t.text?.trim())
      .map((t) => `<p style="margin:0 0 8px;color:#1b7568;font-size:13px">标注：${escapeHtml(t.text.trim())}</p>`)
      .join("");
    const shot = step.shot
      ? `<section style="position:relative;margin:0 0 12px;border:1px solid #e6e8ec;border-radius:10px;overflow:hidden;container-type:inline-size"><img src="shots/${escapeHtml(step.shot.file)}" alt="步骤 ${n}" style="display:block;width:100%;height:auto" />${wechatOverlay(step)}</section>`
      : "";
    sections.push(
      `<section style="margin:0 0 28px"><h2 style="margin:0 0 8px;font-size:18px;line-height:1.4;color:#1a1d21"><span style="display:inline-block;min-width:24px;color:#e8452c;font-weight:700">${n}.</span>${title}</h2>${desc}${detailHtml}${textMarks}${shot}</section>`,
    );
  });

  const meta = [appInfo(doc), `${steps.length} 步`].filter(Boolean).join(" · ");
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(doc.title || "未命名教程")}</title>
</head>
<body style="margin:0;background:#ffffff;color:#333;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif">
<section style="max-width:720px;margin:0 auto;padding:24px 18px 40px">
<h1 style="margin:0 0 8px;font-size:24px;line-height:1.35;color:#1a1d21">${escapeHtml(doc.title || "未命名教程")}</h1>
<p style="margin:0 0 24px;color:#888;font-size:13px">${escapeHtml(meta)} · 由 StepLens 生成</p>
${sections.join("\n")}
<p style="margin:28px 0 0;text-align:center;color:#aaa;font-size:12px">由 StepLens 生成 · ${escapeHtml(doc.updatedAt || "")}</p>
</section>
</body>
</html>
`;
}

export function buildPluginOutput(plugin: PluginDef, doc: Document): PluginOutput {
  const slug = slugifyFilename(doc.title);
  const steps = visibleSteps(doc);
  const summary = `${doc.title || "未命名教程"} · ${steps.length} 步`;

  if (plugin.outputKind === "csdn" || plugin.outputKind === "article") {
    return {
      filename: `${slug}${plugin.fileSuffix}`,
      content: buildCsdnMarkdown(doc),
      mime: "text/markdown;charset=utf-8",
      copyLabel: "复制 Markdown",
      formatLabel: plugin.formatLabel,
      notes: plugin.notes,
      summary,
    };
  }
  if (plugin.outputKind === "slides") {
    return {
      filename: `${slug}${plugin.fileSuffix}`,
      content: buildSlidesMarkdown(doc),
      mime: "text/markdown;charset=utf-8",
      copyLabel: "复制大纲 Markdown",
      formatLabel: plugin.formatLabel,
      notes: plugin.notes,
      summary,
    };
  }
  if (plugin.outputKind === "wechat") {
    return {
      filename: `${slug}${plugin.fileSuffix}`,
      content: buildWechatHtml(doc),
      mime: "text/html;charset=utf-8",
      copyLabel: "复制 HTML",
      formatLabel: plugin.formatLabel,
      notes: plugin.notes,
      summary,
    };
  }
  // PDF 插件由调用方通过 export_project 导出，这里返回展示信息。
  return {
    filename: `${slug}${plugin.fileSuffix}`,
    content: "",
    mime: "application/pdf",
    copyLabel: "",
    formatLabel: plugin.formatLabel,
    notes: plugin.notes,
    summary,
  };
}

export function buildPublishGuide(
  plugin: PluginDef,
  doc: Document,
  output: PluginOutput,
): string {
  const publish = plugin.publish;
  const steps = visibleSteps(doc);
  const shotNames = steps
    .map((s) => s.shot?.file)
    .filter((f): f is string => !!f);
  const lines: string[] = [];
  lines.push(`StepLens 发布包说明 — ${plugin.name}`);
  lines.push("");
  lines.push(`文档：${doc.title || "未命名教程"}（${steps.length} 步）`);
  lines.push(`输出格式：${plugin.formatLabel}（${output.filename}）`);
  if (publish) {
    lines.push(`发布平台：${publish.platform}`);
    lines.push(`发布方式：${publish.modeLabel}`);
    lines.push(`平台能力与限制：${publish.capability}`);
    lines.push("");
    lines.push("发布步骤：");
    publish.steps.forEach((step, i) => lines.push(`${i + 1}. ${step}`));
    lines.push("");
    lines.push("需要用户确认 / 授权：");
    lines.push(`- ${publish.confirmText}`);
    lines.push("- 插件不会保存平台 Cookie / AppSecret，也不会自动登录或自动发布。");
    lines.push("");
  }
  lines.push("平台注意事项：");
  plugin.notes.forEach((n) => lines.push(`- ${n}`));
  lines.push("");
  lines.push("包内文件：");
  lines.push(`- ${output.filename}`);
  lines.push(`- 发布说明.txt`);
  if (shotNames.length) {
    lines.push(`- shots/（${shotNames.length} 张截图）`);
    lines.push("");
    lines.push("截图清单：");
    shotNames.forEach((f) => lines.push(`- shots/${f}`));
  } else {
    lines.push("- shots/（当前文档没有截图）");
  }
  lines.push("");
  return lines.join("\n");
}
