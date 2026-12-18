// StepLens 网页教程录制弹窗逻辑。
(() => {
  const DOC_KEY = "sl_doc";
  const REC_KEY = "sl_recording";
  const SHOT_PREFIX = "sl_shot_";

  const $ = (id) => document.getElementById(id);
  const statusText = $("statusText");
  const recDot = $("recDot");
  const docTitle = $("docTitle");
  const startBtn = $("startBtn");
  const stopBtn = $("stopBtn");
  const clearBtn = $("clearBtn");
  const hintText = $("hintText");
  const exportZipBtn = $("exportZipBtn");
  const exportHtmlBtn = $("exportHtmlBtn");
  const exportMdBtn = $("exportMdBtn");
  const stepCount = $("stepCount");
  const stepsList = $("stepsList");
  const emptyTip = $("emptyTip");

  let doc = null;
  let recording = false;
  let shots = {};

  function send(msg) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(msg, (res) => {
          if (chrome.runtime.lastError) resolve({ ok: false, error: chrome.runtime.lastError.message });
          else resolve(res || { ok: false });
        });
      } catch (e) {
        resolve({ ok: false, error: String(e) });
      }
    });
  }

  async function load() {
    const data = await chrome.storage.local.get([DOC_KEY, REC_KEY]);
    doc = data[DOC_KEY] || null;
    recording = !!data[REC_KEY];
    shots = {};
    if (doc && doc.steps && doc.steps.length) {
      const keys = doc.steps.map((s) => SHOT_PREFIX + s.id);
      const shotData = await chrome.storage.local.get(keys);
      for (const s of doc.steps) {
        const val = shotData[SHOT_PREFIX + s.id];
        if (val) shots[s.id] = val;
      }
    }
    render();
  }

  function render() {
    statusText.textContent = recording ? "正在录制…" : doc && doc.steps && doc.steps.length ? "已停止（可继续编辑或导出）" : "未开始录制";
    statusText.classList.toggle("live", recording);
    recDot.hidden = !recording;
    startBtn.hidden = recording;
    stopBtn.hidden = !recording;
    startBtn.disabled = recording;
    hintText.textContent = recording
      ? "录制中：请在该网页上正常操作。新打开的页面/跳转也会自动记录，完成后回到这里点击「停止录制」。"
      : "开始录制后在当前网页正常操作，点击、输入、滚动与页面跳转会自动截图记录。";

    if (document.activeElement !== docTitle) {
      docTitle.value = doc ? doc.title || "" : "";
    }

    const steps = (doc && doc.steps) || [];
    stepCount.textContent = String(steps.length);
    stepsList.textContent = "";
    emptyTip.hidden = steps.length > 0;

    steps.forEach((step, index) => {
      const card = document.createElement("div");
      card.className = "step";

      const top = document.createElement("div");
      top.className = "step-top";

      const data = shots[step.id];
      if (data) {
        const img = document.createElement("img");
        img.className = "thumb";
        img.src = data;
        img.alt = "";
        top.appendChild(img);
      } else {
        const ph = document.createElement("div");
        ph.className = "thumb placeholder";
        ph.textContent = "无截图";
        top.appendChild(ph);
      }

      const main = document.createElement("div");
      main.className = "step-main";

      const meta = document.createElement("div");
      meta.className = "step-meta";
      const num = document.createElement("span");
      num.textContent = `#${index + 1}`;
      const kind = document.createElement("span");
      kind.className = "kind";
      kind.textContent = (window.SLExport && SLExport.KIND_LABELS[step.kind]) || step.kind || "操作";
      meta.append(num, kind);
      main.appendChild(meta);

      const titleInput = document.createElement("input");
      titleInput.type = "text";
      titleInput.value = step.title || "";
      titleInput.placeholder = "步骤标题";
      titleInput.addEventListener("change", () => {
        send({ type: "sl-update-step", id: step.id, title: titleInput.value });
      });
      main.appendChild(titleInput);

      const descInput = document.createElement("textarea");
      descInput.rows = 2;
      descInput.value = step.description || "";
      descInput.placeholder = "步骤说明";
      descInput.addEventListener("change", () => {
        send({ type: "sl-update-step", id: step.id, description: descInput.value });
      });
      main.appendChild(descInput);

      top.appendChild(main);

      const del = document.createElement("button");
      del.className = "del";
      del.type = "button";
      del.title = "删除该步骤";
      del.setAttribute("aria-label", "删除该步骤");
      del.textContent = "×";
      del.addEventListener("click", () => send({ type: "sl-delete-step", id: step.id }));
      top.appendChild(del);

      card.appendChild(top);
      stepsList.appendChild(card);
    });

    const disableExport = steps.length === 0;
    exportZipBtn.disabled = disableExport;
    exportHtmlBtn.disabled = disableExport;
    exportMdBtn.disabled = disableExport;
  }

  function download(filename, blobOrBytes, mime) {
    const blob =
      blobOrBytes instanceof Blob
        ? blobOrBytes
        : new Blob([blobOrBytes], { type: mime || "application/octet-stream" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  async function refreshShots() {
    if (!doc || !doc.steps || !doc.steps.length) return {};
    const keys = doc.steps.map((s) => SHOT_PREFIX + s.id);
    const shotData = await chrome.storage.local.get(keys);
    const next = {};
    for (const s of doc.steps) {
      const val = shotData[SHOT_PREFIX + s.id];
      if (val) next[s.id] = val;
    }
    shots = next;
    return next;
  }

  docTitle.addEventListener("change", () => {
    send({ type: "sl-set-title", title: docTitle.value });
  });

  startBtn.addEventListener("click", async () => {
    if (doc && doc.steps && doc.steps.length) {
      if (!confirm("开始新录制会清空当前步骤，是否继续？")) return;
    }
    await send({ type: "sl-start", title: docTitle.value });
  });

  stopBtn.addEventListener("click", async () => {
    await send({ type: "sl-stop" });
  });

  clearBtn.addEventListener("click", async () => {
    if (!doc && !recording) return;
    if (!confirm("确定清空当前录制与所有步骤？")) return;
    await send({ type: "sl-clear" });
    docTitle.value = "";
  });

  exportZipBtn.addEventListener("click", async () => {
    if (!doc) return;
    await refreshShots();
    const { slug, files } = SLExport.buildPackageFiles(doc, shots);
    const zip = SLZip.buildZip(files);
    download(`${slug}-stepslens.zip`, zip, "application/zip");
  });

  exportHtmlBtn.addEventListener("click", async () => {
    if (!doc) return;
    await refreshShots();
    const slug = SLExport.sanitizeName(doc.title);
    download(`${slug}.html`, SLExport.buildHtml(doc, shots), "text/html;charset=utf-8");
  });

  exportMdBtn.addEventListener("click", async () => {
    if (!doc) return;
    await refreshShots();
    const slug = SLExport.sanitizeName(doc.title);
    download(`${slug}.md`, SLExport.buildMarkdown(doc, shots, true), "text/markdown;charset=utf-8");
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes[DOC_KEY] || changes[REC_KEY]) load();
  });

  load();
})();
