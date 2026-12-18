// StepLens 网页教程录制：页面内容脚本，捕获点击、输入、滚动、快捷键与页面跳转。
(() => {
  if (window.top !== window) return;

  let recording = false;
  let lastPageUrl = "";
  let pageTimer = 0;
  let lastReportedY = window.scrollY;
  let scrollTimer = 0;

  function sendEvent(event) {
    if (!recording) return;
    try {
      chrome.runtime.sendMessage({ type: "sl-event", event }).catch(() => {});
    } catch (e) {
      /* 扩展更新后上下文可能失效，忽略 */
    }
  }

  function clamp01(v) {
    return Math.max(0, Math.min(1, v));
  }

  function normBounds(el) {
    if (!el || !el.getBoundingClientRect) return null;
    let r;
    try {
      r = el.getBoundingClientRect();
    } catch (e) {
      return null;
    }
    const vw = window.innerWidth || 1;
    const vh = window.innerHeight || 1;
    if (r.width < 1 || r.height < 1) return null;
    const x = clamp01(r.left / vw);
    const y = clamp01(r.top / vh);
    const w = clamp01(r.width / vw);
    const h = clamp01(r.height / vh);
    // 裁掉超出视口部分
    const x2 = clamp01((r.left + r.width) / vw);
    const y2 = clamp01((r.top + r.height) / vh);
    if (x2 - x <= 0 || y2 - y <= 0) return null;
    return {
      x: Number(x.toFixed(4)),
      y: Number(y.toFixed(4)),
      w: Number((x2 - x).toFixed(4)),
      h: Number((y2 - y).toFixed(4)),
    };
  }

  function cleanText(text) {
    return String(text || "").replace(/\s+/g, " ").trim().slice(0, 80);
  }

  function roleOf(el) {
    const tag = (el.tagName || "").toLowerCase();
    const explicit = el.getAttribute && el.getAttribute("role");
    if (explicit) return explicit;
    if (tag === "a") return "link";
    if (tag === "button") return "button";
    if (tag === "select") return "combobox";
    if (tag === "textarea") return "textbox";
    if (el.isContentEditable) return "textbox";
    if (tag === "input") {
      const type = (el.type || "text").toLowerCase();
      if (type === "checkbox") return "checkbox";
      if (type === "radio") return "radio";
      if (type === "submit" || type === "button" || type === "reset") return "button";
      if (type === "search") return "searchbox";
      return "textbox";
    }
    return tag || "element";
  }

  function labelOf(el) {
    const parts = [];
    const add = (v) => {
      const t = cleanText(v);
      if (t && !parts.includes(t)) parts.push(t);
    };
    try {
      add(el.getAttribute && el.getAttribute("aria-label"));
      add(el.getAttribute && el.getAttribute("title"));
      add(el.getAttribute && el.getAttribute("placeholder"));
      add(el.getAttribute && el.getAttribute("alt"));
      if (el.labels) {
        for (const l of el.labels) add(l.innerText || l.textContent);
      }
      const tag = (el.tagName || "").toLowerCase();
      const type = (el.type || "").toLowerCase();
      if (tag === "input" && ["submit", "button", "reset"].includes(type)) add(el.value);
      if (tag === "a" || tag === "button" || el.getAttribute("role")) {
        add(el.innerText || el.textContent);
      }
      if (el.getAttribute && el.getAttribute("name")) add(el.getAttribute("name"));
      if (!parts.length) add(el.innerText || el.textContent);
      if (!parts.length && el.id) add(el.id);
    } catch (e) {
      /* ignore */
    }
    return parts[0] || "";
  }

  function pathOf(el) {
    const parts = [];
    let cur = el;
    let depth = 0;
    while (cur && cur.nodeType === 1 && depth < 4) {
      const tag = cur.tagName.toLowerCase();
      let part = tag;
      if (cur.id) {
        part += `#${cur.id}`;
      } else if (cur.classList && cur.classList.length) {
        part += `.${String(cur.classList[0]).replace(/[^a-zA-Z0-9_-]/g, "")}`;
      }
      parts.unshift(part);
      cur = cur.parentElement;
      depth += 1;
    }
    return parts.join(" > ");
  }

  function describeTarget(el) {
    if (!el || !el.tagName) return { role: "", name: "", description: "", path: "" };
    const description =
      cleanText(el.getAttribute && (el.getAttribute("placeholder") || el.getAttribute("title"))) || "";
    return {
      role: roleOf(el),
      name: labelOf(el),
      description,
      path: pathOf(el),
    };
  }

  function interactiveTarget(raw) {
    if (!raw) return null;
    const el = raw.nodeType === 1 ? raw : raw.parentElement;
    if (!el) return null;
    const hit = el.closest
      ? el.closest(
          'a,button,input,select,textarea,label,summary,[role="button"],[role="link"],[role="tab"],[role="menuitem"],[role="checkbox"],[role="radio"],[role="combobox"],[role="textbox"],[contenteditable="true"],[onclick]',
        )
      : null;
    return hit || el;
  }

  function baseEvent(kind, el, targetEl) {
    const target = describeTarget(targetEl || el);
    const anchor = el && el.closest ? el.closest("a[href]") : null;
    if (anchor && anchor.href) {
      try {
        const u = new URL(anchor.href, location.href);
        target.href = `${u.hostname}${u.pathname}`.slice(0, 120);
      } catch (e) {
        /* ignore */
      }
    }
    return {
      kind,
      url: location.href,
      pageTitle: document.title,
      viewport: { w: window.innerWidth, h: window.innerHeight },
      bounds: normBounds(el),
      target,
    };
  }

  function emitPage(force) {
    if (!recording) return;
    if (document.visibilityState === "hidden") return;
    const url = location.href;
    if (!force && url === lastPageUrl) return;
    lastPageUrl = url;
    sendEvent({
      kind: "page",
      url,
      pageTitle: document.title,
      viewport: { w: window.innerWidth, h: window.innerHeight },
    });
  }

  function isTypingField(el) {
    if (!el) return false;
    const tag = (el.tagName || "").toLowerCase();
    return tag === "input" || tag === "textarea" || tag === "select" || el.isContentEditable;
  }

  document.addEventListener(
    "click",
    (e) => {
      if (!recording) return;
      if (e.button !== 0) return;
      if (e.detail > 1) return; // 双击由 dblclick 处理，避免重复
      const el = interactiveTarget(e.target);
      if (!el) return;
      sendEvent(baseEvent("click", el, el));
    },
    true,
  );

  document.addEventListener(
    "dblclick",
    (e) => {
      if (!recording) return;
      const el = interactiveTarget(e.target);
      if (!el) return;
      sendEvent(baseEvent("double_click", el, el));
    },
    true,
  );

  document.addEventListener(
    "contextmenu",
    (e) => {
      if (!recording) return;
      const el = interactiveTarget(e.target);
      if (!el) return;
      sendEvent(baseEvent("right_click", el, el));
    },
    true,
  );

  document.addEventListener(
    "change",
    (e) => {
      if (!recording) return;
      const el = e.target;
      if (!el) return;
      const tag = (el.tagName || "").toLowerCase();
      if (tag === "input") {
        const type = (el.type || "text").toLowerCase();
        if (["checkbox", "radio", "submit", "button", "reset", "file", "hidden", "range", "color"].includes(type)) {
          return;
        }
        const ev = baseEvent("type", el, el);
        if (type === "password") {
          ev.sensitive = true;
          ev.value = "";
        } else {
          ev.value = String(el.value || "").slice(0, 160);
        }
        sendEvent(ev);
        return;
      }
      if (tag === "select") {
        const ev = baseEvent("select", el, el);
        const opt = el.options && el.selectedIndex >= 0 ? el.options[el.selectedIndex] : null;
        ev.value = opt ? opt.textContent.trim() : String(el.value || "");
        sendEvent(ev);
        return;
      }
      if (tag === "textarea" || el.isContentEditable) {
        const ev = baseEvent("type", el, el);
        ev.value = String(el.isContentEditable ? el.innerText : el.value || "").slice(0, 160);
        sendEvent(ev);
      }
    },
    true,
  );

  document.addEventListener(
    "keydown",
    (e) => {
      if (!recording || e.repeat || e.isComposing) return;
      const mods = [];
      if (e.ctrlKey) mods.push("Ctrl");
      if (e.metaKey) mods.push("Meta");
      if (e.altKey) mods.push("Alt");
      if (e.shiftKey) mods.push("Shift");
      if (!mods.length) return;
      if (["Control", "Meta", "Alt", "Shift"].includes(e.key)) return;
      // 输入框中的复制/粘贴/撤销不单独成步，避免干扰输入步骤。
      if (isTypingField(e.target) && ["c", "v", "x", "a", "z", "y"].includes(String(e.key).toLowerCase())) {
        return;
      }
      const key = e.key.length === 1 ? e.key.toUpperCase() : e.key;
      const keys = [...mods, key].join(" + ");
      sendEvent({
        kind: "key_press",
        keys,
        url: location.href,
        pageTitle: document.title,
        viewport: { w: window.innerWidth, h: window.innerHeight },
      });
    },
    true,
  );

  window.addEventListener(
    "scroll",
    () => {
      if (!recording) return;
      if (scrollTimer) clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => {
        scrollTimer = 0;
        const toY = window.scrollY || document.documentElement.scrollTop || 0;
        if (Math.abs(toY - lastReportedY) < 50) return;
        const fromY = lastReportedY;
        lastReportedY = toY;
        sendEvent({
          kind: "scroll",
          fromY,
          toY,
          url: location.href,
          pageTitle: document.title,
          viewport: { w: window.innerWidth, h: window.innerHeight },
        });
      }, 480);
    },
    { passive: true, capture: true },
  );

  function startPageWatch() {
    lastReportedY = window.scrollY || document.documentElement.scrollTop || 0;
    emitPage(true);
    if (pageTimer) clearInterval(pageTimer);
    pageTimer = setInterval(() => {
      if (!recording) return;
      if (location.href !== lastPageUrl) emitPage(false);
    }, 600);
  }

  function stopPageWatch() {
    if (pageTimer) {
      clearInterval(pageTimer);
      pageTimer = 0;
    }
    if (scrollTimer) {
      clearTimeout(scrollTimer);
      scrollTimer = 0;
    }
  }

  function setRecording(value) {
    const next = !!value;
    if (next === recording) return;
    recording = next;
    if (recording) {
      lastPageUrl = "";
      startPageWatch();
    } else {
      stopPageWatch();
    }
  }

  chrome.storage.local
    .get("sl_recording")
    .then((data) => {
      setRecording(!!data.sl_recording);
    })
    .catch(() => {});

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes.sl_recording) return;
    setRecording(!!changes.sl_recording.newValue);
  });

  window.addEventListener("popstate", () => emitPage(false));
  window.addEventListener("hashchange", () => emitPage(false));
  document.addEventListener("visibilitychange", () => {
    if (recording && document.visibilityState === "visible") emitPage(false);
  });
})();
