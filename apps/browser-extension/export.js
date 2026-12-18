// 导出构建：StepLens 兼容项目、单文件 HTML 与 Markdown。
(function (global) {
  const KIND_LABELS = {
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

  function esc(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function sanitizeName(raw) {
    const s = String(raw || "").replace(/[\\/:*?"<>|\r\n]+/g, "-").replace(/^[ .-]+|[ .-]+$/g, "").slice(0, 60);
    return s || "tutorial";
  }

  function extFromDataUrl(dataUrl) {
    if (!dataUrl) return ".jpg";
    if (dataUrl.startsWith("data:image/png")) return ".png";
    if (dataUrl.startsWith("data:image/webp")) return ".webp";
    return ".jpg";
  }

  function dataUrlToBytes(dataUrl) {
    const comma = dataUrl.indexOf(",");
    if (comma < 0) return new Uint8Array();
    const meta = dataUrl.slice(0, comma);
    const body = dataUrl.slice(comma + 1);
    if (meta.includes(";base64")) {
      const bin = atob(body);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    return new TextEncoder().encode(decodeURIComponent(body));
  }

  function shotFileFor(index, shots, step) {
    const data = shots && shots[step.id];
    if (!data) return null;
    return `step-${pad2(index + 1)}${extFromDataUrl(data)}`;
  }

  function buildStepLensDoc(doc, shots) {
    const steps = (doc.steps || []).map((s, i) => {
      const data = shots && shots[s.id];
      const file = shotFileFor(i, shots, s);
      const shot = file
        ? {
            file,
            screenIndex: 0,
            scaleFactor: 1.0,
            frameBounds: {
              x: 0,
              y: 0,
              w: (s.viewport && s.viewport.w) || 0,
              h: (s.viewport && s.viewport.h) || 0,
            },
            mode: "current",
          }
        : null;
      const ann = s.annotation && s.annotation.r
        ? {
            id: s.annotation.id || `auto-${s.id}`,
            kind: s.annotation.kind === "ellipse" ? "ellipse" : "rect",
            r: s.annotation.r,
            confidence: typeof s.annotation.confidence === "number" ? s.annotation.confidence : 1.0,
          }
        : null;
      const target = s.target
        ? {
            role: String(s.target.role || ""),
            name: String(s.target.name || ""),
            description: String(s.target.description || ""),
            path: String(s.target.path || ""),
            bounds: null,
          }
        : null;
      return {
        id: String(s.id || `step-${i + 1}`),
        kind: KIND_LABELS[s.kind] ? s.kind : "manual",
        title: String(s.title || `步骤 ${i + 1}`),
        description: String(s.description || ""),
        key: s.key || null,
        shot,
        target,
        annotation: ann,
        manualAnnotations: [],
        textAnnotations: [],
        redactions: [],
        note: "",
        hidden: false,
        tMs: Number(s.tMs || 0),
        detail: null,
      };
    });
    const firstPage = (doc.steps || []).map((s) => s.pageTitle).find(Boolean) || "";
    return {
      schemaVersion: 1,
      id: String(doc.id),
      title: String(doc.title || "网页操作教程"),
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
      capture: {
        appName: String(doc.appName || "浏览器"),
        bundleId: "",
        windowTitle: firstPage,
      },
      screens: [],
      steps,
    };
  }

  const HTML_CSS = `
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
.kind{display:inline-block;margin-left:8px;padding:1px 8px;border-radius:999px;background:#eef0f3;color:var(--muted);font-size:12px;font-weight:500;vertical-align:middle}
.desc{margin:0 0 14px;color:var(--muted)}
.shot{position:relative;border-radius:10px;overflow:hidden;border:1px solid var(--line);background:#fff;container-type:inline-size}
.shot img{display:block;width:100%;height:auto}
.mark{position:absolute;border:3px solid var(--accent);box-shadow:0 0 0 3px rgba(232,69,44,.18);pointer-events:none}
.mark.ellipse{border-radius:50%}
footer{margin-top:40px;color:var(--muted);font-size:13px;text-align:center}
`;

  function buildHtml(doc, shots) {
    const steps = doc.steps || [];
    const parts = [];
    steps.forEach((s, i) => {
      const n = i + 1;
      const data = shots && shots[s.id];
      let shotHtml = "";
      if (data) {
        let overlays = "";
        if (s.annotation && s.annotation.r) {
          const r = s.annotation.r;
          const radius = s.annotation.kind === "ellipse" ? "border-radius:50%;" : "border-radius:10px;";
          overlays = `<div class="mark${s.annotation.kind === "ellipse" ? " ellipse" : ""}" style="left:${(r.x * 100).toFixed(4)}%;top:${(r.y * 100).toFixed(4)}%;width:${(r.w * 100).toFixed(4)}%;height:${(r.h * 100).toFixed(4)}%;${radius}"></div>`;
        }
        shotHtml = `<div class="shot"><img src="${esc(data)}" alt="步骤 ${n}" loading="lazy">${overlays}</div>`;
      }
      const desc = s.description ? `<p class="desc">${esc(s.description)}</p>` : "";
      const kind = KIND_LABELS[s.kind] || s.kind || "操作";
      parts.push(
        `<li class="step"><div class="num">${n}</div><div class="body"><h2>${esc(s.title || `步骤 ${n}`)}<span class="kind">${esc(kind)}</span></h2>${desc}${shotHtml}</div></li>`,
      );
    });
    const app = doc.appName ? `<span class="chip">${esc(doc.appName)}</span>` : "";
    return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(doc.title)}</title>
<style>${HTML_CSS}</style></head>
<body>
<main class="doc">
<header><h1>${esc(doc.title)}</h1><div class="meta">${app}<span class="chip">${steps.length} 步</span></div></header>
<ol class="steps">${parts.join("")}</ol>
<footer>由 StepLens 浏览器扩展生成 · ${esc(doc.updatedAt || "")}</footer>
</main>
</body></html>
`;
  }

  function buildMarkdown(doc, shots, embedImages) {
    const lines = [`# ${doc.title || "网页操作教程"}`, ""];
    const bits = [];
    if (doc.appName) bits.push(`应用：${doc.appName}`);
    bits.push(`${(doc.steps || []).length} 步`);
    lines.push(`_${bits.join(" · ")}_`, "");
    (doc.steps || []).forEach((s, i) => {
      const n = i + 1;
      lines.push(`## ${n}. ${s.title || `步骤 ${n}`}`, "");
      if (s.description) lines.push(s.description, "");
      const data = shots && shots[s.id];
      if (data) {
        const target = embedImages ? data : `shots/${shotFileFor(i, shots, s)}`;
        lines.push(`![步骤 ${n}](${target})`, "");
      }
    });
    lines.push("---", "", `由 StepLens 浏览器扩展生成 · ${doc.updatedAt || ""}`, "");
    return lines.join("\n");
  }

  function buildPackageFiles(doc, shots) {
    const encoder = new TextEncoder();
    const slug = sanitizeName(doc.title);
    const files = [];
    files.push({ name: `${slug}.html`, data: encoder.encode(buildHtml(doc, shots)) });
    files.push({ name: `${slug}.md`, data: encoder.encode(buildMarkdown(doc, shots, false)) });

    const seenNames = new Set();
    (doc.steps || []).forEach((s, i) => {
      const data = shots && shots[s.id];
      if (!data) return;
      const file = shotFileFor(i, shots, s);
      if (!file || seenNames.has(file)) return;
      seenNames.add(file);
      files.push({ name: `shots/${file}`, data: dataUrlToBytes(data) });
    });

    const projectDoc = buildStepLensDoc(doc, shots);
    const projectRoot = `StepLens-project/${projectDoc.id}`;
    files.push({
      name: `${projectRoot}/document.json`,
      data: encoder.encode(JSON.stringify(projectDoc, null, 2)),
    });
    const seenProjectShots = new Set();
    (projectDoc.steps || []).forEach((step) => {
      if (!step.shot) return;
      const file = step.shot.file;
      if (seenProjectShots.has(file)) return;
      seenProjectShots.add(file);
      const srcStep = (doc.steps || []).find((s) => s.id === step.id);
      const data = srcStep && shots && shots[srcStep.id];
      if (data) {
        files.push({ name: `${projectRoot}/shots/${file}`, data: dataUrlToBytes(data) });
      }
    });

    const readme = [
      "StepLens 浏览器扩展导出包",
      "",
      `1. 直接阅读：打开 ${slug}.html 或 ${slug}.md（HTML 已内嵌截图，可单独分享）。`,
      `2. 在 StepLens 桌面端中继续编辑：将 ${projectRoot} 整个文件夹复制到 StepLens 项目目录：`,
      "   - Windows: %APPDATA%\\StepLens\\projects\\",
      "   - macOS: ~/Library/Application Support/StepLens/projects/",
      `   即把 ${projectDoc.id} 文件夹放到 projects 目录下，重新打开 StepLens 即可看到该教程。`,
      "",
      `文档 ID：${projectDoc.id}`,
      `标题：${projectDoc.title}`,
      `步骤数：${projectDoc.steps.length}`,
      "",
    ].join("\n");
    files.push({ name: "README.txt", data: encoder.encode(readme) });
    return { slug, files, projectDoc };
  }

  global.SLExport = {
    KIND_LABELS,
    esc,
    sanitizeName,
    dataUrlToBytes,
    buildStepLensDoc,
    buildHtml,
    buildMarkdown,
    buildPackageFiles,
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
