import type { Document, Step } from "./api";

const KIND_LABEL: Record<Step["kind"], string> = {
  click: "点击",
  double_click: "双击",
  right_click: "右键点击",
  key_press: "快捷键",
  scroll: "滚动",
  type: "输入",
  focus: "聚焦",
  manual: "操作步骤",
};

/// 生成适合直接粘贴到任意 agent 对话中的操作分享文本：保留步骤顺序、操作类型、
/// 目标控件与说明，便于 agent 快速理解并按步骤复现操作。
export function buildProjectShareText(doc: Document): string {
  const steps = doc.steps.filter((s) => !s.hidden);
  const app = doc.capture.appName?.trim() || "未记录";
  const windowTitle = doc.capture.windowTitle?.trim();
  const lines: string[] = [
    `# StepLens 操作分享：${doc.title}`,
    "",
    "以下是一份由 StepLens 记录的操作流程，请作为 agent 按顺序理解并执行：",
    "",
    `- 文档标题：${doc.title}`,
    `- 应用：${app}${windowTitle ? `（窗口：${windowTitle}）` : ""}`,
    `- 步骤数量：${steps.length}`,
    "",
    "## 操作步骤",
    "",
  ];

  if (steps.length === 0) {
    lines.push("（该文档暂无可见步骤）");
  } else {
    steps.forEach((step, index) => {
      const title = step.title?.trim() || "未命名步骤";
      const kind = KIND_LABEL[step.kind] ?? step.kind;
      lines.push(`${index + 1}. ${title}（${kind}）`);
      if (step.description?.trim()) {
        lines.push(`   - 说明：${step.description.trim()}`);
      }
      if (step.key?.trim()) {
        lines.push(`   - 按键/组合：${step.key.trim()}`);
      }
      const target = step.target;
      if (target && (target.name || target.role || target.path)) {
        const parts: string[] = [];
        if (target.name?.trim()) parts.push(`控件「${target.name.trim()}」`);
        if (target.role?.trim()) parts.push(`类型 ${target.role.trim()}`);
        if (target.path?.trim()) parts.push(`位置 ${target.path.trim()}`);
        lines.push(`   - 目标：${parts.join("；")}`);
      }
      if (step.note?.trim()) {
        lines.push(`   - 备注：${step.note.trim()}`);
      }
      lines.push("");
    });
  }

  lines.push(
    "## 执行提示",
    "",
    "- 请严格按以上步骤顺序操作；每一步先确认目标控件或位置可见后再执行。",
    "- 若出现窗口切换，请先确认已切换到对应应用窗口，再继续后续步骤。",
    "- 若某一步与实际界面不一致，请先说明差异并向用户确认，不要盲目尝试。",
  );
  return lines.join("\n");
}
