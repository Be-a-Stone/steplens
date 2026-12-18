// StepLens 网页教程录制：后台服务，负责截图、合并步骤并写入 chrome.storage.local。

const DOC_KEY = "sl_doc";
const REC_KEY = "sl_recording";
const SHOT_PREFIX = "sl_shot_";

let queue = Promise.resolve();
function enqueue(task) {
  queue = queue.then(task, task);
  return queue;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function nowIso() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

function randomId() {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function getDoc() {
  const data = await chrome.storage.local.get(DOC_KEY);
  return data[DOC_KEY] || null;
}

async function saveDoc(doc) {
  doc.updatedAt = nowIso();
  await chrome.storage.local.set({ [DOC_KEY]: doc });
}

async function isRecording() {
  const data = await chrome.storage.local.get(REC_KEY);
  return !!data[REC_KEY];
}

async function captureShot(windowId) {
  try {
    const opts = { format: "jpeg", quality: 82 };
    if (typeof windowId === "number") return await chrome.tabs.captureVisibleTab(windowId, opts);
    return await chrome.tabs.captureVisibleTab(opts);
  } catch (e) {
    return null;
  }
}

function validRect(r) {
  if (!r || typeof r !== "object") return null;
  const x = Number(r.x), y = Number(r.y), w = Number(r.w), h = Number(r.h);
  if (![x, y, w, h].every((v) => Number.isFinite(v))) return null;
  if (w <= 0 || h <= 0) return null;
  const clamp = (v) => Math.max(0, Math.min(1, v));
  return { x: clamp(x), y: clamp(y), w: clamp(w), h: clamp(h) };
}

function cleanName(name) {
  return String(name || "").replace(/\s+/g, " ").trim().slice(0, 80);
}

function targetName(ev) {
  return cleanName(ev.target && ev.target.name) || "页面元素";
}

function describeStep(ev, doc) {
  const kind = String(ev.kind || "manual");
  const t = ev.target || {};
  const name = targetName(ev);
  const pageTitle = cleanName(ev.pageTitle);
  const url = String(ev.url || "");
  const host = (() => {
    try { return new URL(url).hostname; } catch (e) { return ""; }
  })();

  if (kind === "page") {
    const label = pageTitle || host || "新页面";
    return {
      kind: "manual",
      title: `打开网页：${label}`,
      description: url,
    };
  }
  if (kind === "click") {
    let desc = "";
    if (t.role === "link" && t.href) desc = `打开链接：${t.href}`;
    else desc = `在「${pageTitle || host || "页面"}」中点击该控件。`;
    return { kind: "click", title: `点击「${name}」`, description: desc };
  }
  if (kind === "double_click") {
    return { kind: "double_click", title: `双击「${name}」`, description: `在「${pageTitle || host || "页面"}」中双击该控件。` };
  }
  if (kind === "right_click") {
    return { kind: "right_click", title: `右键「${name}」`, description: `在「${pageTitle || host || "页面"}」中右键点击该控件。` };
  }
  if (kind === "type" || kind === "select") {
    const isSelect = kind === "select";
    const title = isSelect ? `选择「${name}」` : `在「${name}」输入`;
    let desc;
    if (ev.sensitive) desc = "已输入内容（已隐藏，不在教程中显示）。";
    else if (isSelect) desc = `选择选项：${String(ev.value || "").slice(0, 120)}`;
    else desc = `输入内容：${String(ev.value || "").slice(0, 160)}`;
    return { kind: "type", title, description: desc };
  }
  if (kind === "scroll") {
    const dir = (ev.toY || 0) >= (ev.fromY || 0) ? "向下" : "向上";
    return {
      kind: "scroll",
      title: `${dir}滚动页面`,
      description: `页面位置从 ${Math.round(ev.fromY || 0)}px 滚动到 ${Math.round(ev.toY || 0)}px。`,
    };
  }
  if (kind === "key_press") {
    return {
      kind: "key_press",
      title: `按下 ${ev.keys || "快捷键"}`,
      description: `在「${pageTitle || host || "页面"}」中按下快捷键 ${ev.keys || ""}。`,
    };
  }
  return {
    kind: "manual",
    title: cleanName(ev.title) || "操作",
    description: String(ev.description || ""),
  };
}

async function addStep(ev, tab, opts = {}) {
  const doc = await getDoc();
  if (!doc || !(await isRecording())) return null;

  // 页面跳转去重：同一 URL 连续上报只记录一次。
  if (ev.kind === "page") {
    const url = String(ev.url || "");
    if (!url || url === doc.lastPageUrl) return null;
    doc.lastPageUrl = url;
  }

  // 双击：如果上一步是同一目标的单击，直接升级为双击，避免产生重复步骤。
  if (ev.kind === "double_click" && doc.steps && doc.steps.length) {
    const last = doc.steps[doc.steps.length - 1];
    const lastTarget = last.target && last.target.name;
    const sameTarget = cleanName(lastTarget) === targetName(ev);
    if (last.kind === "click" && sameTarget && Date.now() - (last.timestamp || 0) < 1200) {
      last.kind = "double_click";
      last.title = `双击「${targetName(ev)}」`;
      last.description = `在「${cleanName(ev.pageTitle) || "页面"}」中双击该控件。`;
      last.timestamp = Date.now();
      await saveDoc(doc);
      return last;
    }
  }

  if (ev.kind === "page" || opts.delayMs) {
    await sleep(opts.delayMs || 0);
  }

  const shotData = opts.screenshot === false ? null : await captureShot(tab && tab.windowId);
  const id = `s-${Date.now().toString(36)}-${randomId().slice(0, 6)}`;
  const info = describeStep(ev, doc);
  const rect = validRect(ev.bounds);
  const step = {
    id,
    kind: info.kind,
    title: info.title,
    description: info.description,
    key: ev.kind === "key_press" ? String(ev.keys || "") : null,
    url: String(ev.url || ""),
    pageTitle: cleanName(ev.pageTitle),
    timestamp: Date.now(),
    tMs: Math.max(0, Date.now() - (doc.startedAt || Date.now())),
    viewport: ev.viewport && ev.viewport.w ? ev.viewport : null,
    target: ev.target
      ? {
          role: String(ev.target.role || ""),
          name: cleanName(ev.target.name),
          description: String(ev.target.description || ""),
          path: String(ev.target.path || ""),
        }
      : null,
    annotation: rect
      ? { id: `auto-${id}`, kind: "rect", r: rect, confidence: 1.0 }
      : null,
    hasShot: !!shotData,
  };
  if (shotData) {
    await chrome.storage.local.set({ [SHOT_PREFIX + id]: shotData });
  } else {
    step.hasShot = false;
  }
  doc.steps = doc.steps || [];
  doc.steps.push(step);
  await saveDoc(doc);
  return step;
}

async function clearShots() {
  try {
    const all = await chrome.storage.local.get(null);
    const keys = Object.keys(all).filter((k) => k.startsWith(SHOT_PREFIX));
    if (keys.length) await chrome.storage.local.remove(keys);
  } catch (e) {
    /* ignore */
  }
}

async function startRecording(title) {
  await clearShots();
  const now = nowIso();
  const doc = {
    id: `web-${Date.now().toString(36)}-${randomId().slice(0, 8)}`,
    title: cleanName(title) || "网页操作教程",
    createdAt: now,
    updatedAt: now,
    startedAt: Date.now(),
    appName: "浏览器",
    lastPageUrl: "",
    steps: [],
  };
  await chrome.storage.local.set({ [DOC_KEY]: doc, [REC_KEY]: true });
  return doc;
}

async function stopRecording() {
  await chrome.storage.local.set({ [REC_KEY]: false });
  return await getDoc();
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const type = msg && msg.type;
  if (type === "sl-event") {
    const tab = sender.tab || {};
    enqueue(() => addStep(msg.event || {}, tab, { delayMs: msg.event && msg.event.kind === "page" ? 320 : 0 }))
      .then((step) => sendResponse({ ok: true, step }))
      .catch((e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
  if (type === "sl-start") {
    enqueue(() => startRecording(msg.title))
      .then((doc) => sendResponse({ ok: true, doc }))
      .catch((e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
  if (type === "sl-stop") {
    enqueue(() => stopRecording())
      .then((doc) => sendResponse({ ok: true, doc }))
      .catch((e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
  if (type === "sl-set-title") {
    enqueue(async () => {
      const doc = await getDoc();
      if (doc) {
        doc.title = cleanName(msg.title) || "网页操作教程";
        await saveDoc(doc);
      }
      return doc;
    })
      .then((doc) => sendResponse({ ok: true, doc }))
      .catch((e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
  if (type === "sl-update-step") {
    enqueue(async () => {
      const doc = await getDoc();
      if (doc && doc.steps) {
        const step = doc.steps.find((s) => s.id === msg.id);
        if (step) {
          if (typeof msg.title === "string") step.title = msg.title;
          if (typeof msg.description === "string") step.description = msg.description;
          await saveDoc(doc);
        }
      }
      return doc;
    })
      .then((doc) => sendResponse({ ok: true, doc }))
      .catch((e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
  if (type === "sl-delete-step") {
    enqueue(async () => {
      const doc = await getDoc();
      if (doc && doc.steps) {
        doc.steps = doc.steps.filter((s) => s.id !== msg.id);
        await chrome.storage.local.remove(SHOT_PREFIX + msg.id);
        await saveDoc(doc);
      }
      return doc;
    })
      .then((doc) => sendResponse({ ok: true, doc }))
      .catch((e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
  if (type === "sl-clear") {
    enqueue(async () => {
      await clearShots();
      await chrome.storage.local.set({ [DOC_KEY]: null, [REC_KEY]: false });
      return null;
    })
      .then(() => sendResponse({ ok: true }))
      .catch((e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
  return false;
});
