// 落地页交互：语言切换、浅/深色主题、GitHub 实时 Star 数、演示窗口步骤预览。
(function () {
  const REPO = "Be-a-Stone/steplens";
  const REPO_URL = `https://github.com/${REPO}`;
  const LANG_KEY = "steplens.landing.lang";
  const THEME_KEY = "steplens.landing.theme";
  const STARS_KEY = "steplens.landing.stars";
  const STARS_TTL = 10 * 60 * 1000;
  const STARS_FETCH_TIMEOUT = 5000;
  const STARS_MAX_RETRIES = 2;
  const STARS_RETRY_DELAY = 8000;

  const safeGet = (key) => {
    try {
      return localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  };
  const safeSet = (key, value) => {
    try {
      localStorage.setItem(key, value);
    } catch (e) {
      /* ignore */
    }
  };

  // 独立 DOM 由 index.html 的内联引导脚本挂载，vendor 组件先于本脚本完成挂载。
  // 注意：之前的「steplens-reference-end 滚动接力」状态机已废弃——
  // CSS 层已让 html/body 始终可滚、参考站容器在自己的 100dvh 内独立 overflow。
  const pageRoot = document.getElementById("steplens-content");
  const nav = document.querySelector(".nav");
  const referenceRoot = document.getElementById("root");
  const appearanceRoot = document.querySelector("#root [data-appearance]");
  if (appearanceRoot && !appearanceRoot.dataset.steplensAppearance) {
    appearanceRoot.dataset.steplensAppearance = appearanceRoot.getAttribute("data-appearance") || "light";
  }

  /* 把参考站导航里的 "Book a call" 按钮替换为 StepLens GitHub 仓库链接。
     chrome 是 React 渲染的，按钮选择器：
       - header a.right.cta （右上角双 pill 按钮：文本 pill + 圆 arrow pill）
       - header a.bar-action （顶部栏的单一 action 按钮）
     React 可能在 patch 之后再次重渲染，所以用 MutationObserver 持续监听。 */
  (function replaceBookACall() {
    const GITHUB_URL = "https://github.com/Be-a-Stone/steplens";
    const GITHUB_LABEL = "steplens";
    const GITHUB_ICON_SVG =
      '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false" fill="currentColor" style="display:inline-block;vertical-align:-2px;margin-right:6px"><path d="M8 0C3.58 0 0 3.58 0 8a8 8 0 0 0 5.47 7.59c.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.55 7.55 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8 8 0 0 0 16 8c0-4.42-3.58-8-8-8Z"/></svg>';

    function patchLink(a) {
      // 改 href 与 aria-label
      if (a.href !== GITHUB_URL) {
        a.href = GITHUB_URL;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.setAttribute("aria-label", GITHUB_LABEL + " on GitHub");
      }
      a.dataset.steplensPatched = "1";

      // 找文本 pill（.cta-pill 不带 .round 的那个）；
      // 找不到的话退化到 <span> 子节点；都没有就直接 innerHTML 替换。
      const textPill = a.querySelector(".cta-pill:not(.round)") || a.querySelector("span");
      const labelSpan = textPill ? textPill.querySelector("span:last-child") : null;
      // 已经是目标文案就跳过（避免无限 Observer 循环）
      if (labelSpan && labelSpan.textContent === GITHUB_LABEL) return;

      if (textPill) {
        textPill.innerHTML = GITHUB_ICON_SVG + "<span>" + GITHUB_LABEL + "</span>";
        textPill.dataset.steplensPatched = "1";
      } else {
        a.innerHTML = GITHUB_ICON_SVG + "<span>" + GITHUB_LABEL + "</span>";
      }
    }

    function scan() {
      const candidates = document.querySelectorAll(
        'a[href*="cal.com"], a[data-steplens-patched="1"]'
      );
      candidates.forEach(patchLink);
    }

    scan();
    // 注意：右上角的 "Book a call" 不在 #root 内，而是在 body 直接子节点上。
    // 所以 MutationObserver 装在 document.body 上。
    let scheduled = false;
    const mo = new MutationObserver(() => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        scan();
      });
    });
    mo.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["href"],
    });
  })();

  /* 把参考站 work 区域的 3 张项目卡替换为 StepLens 的真实 UI 截图。
     卡 1（design-studio，Everytake mock）→ steplens-home.png
     卡 2（cal-discover，img）           → steplens-editor.png
     卡 3（schneider，mock）             → 删除（只保留 2 张真实截图）
     所有卡片 href 改为 GitHub 仓库，caption 文案改为中文。 */
  (function replaceWorkCards() {
    const GITHUB_URL = "https://github.com/Be-a-Stone/steplens";
    const CARDS = [
      {
        match: 'a[href="/work/design-studio"]',
        img: "/assets/steplens-home.png",
        alt: "StepLens 工作台：手动录制 / AI 自动生成双模式",
        tags: ["桌面应用", "工作台"],
        title: "录制你的操作，自动产出分步文档",
        subtitle: "手动录制 + AI 自动生成双模式，边操作边截图、自动圈选控件。",
      },
      {
        match: 'a[href="/work/cal-discover"]',
        img: "/assets/steplens-editor.png",
        alt: "StepLens 编辑器：步骤列表、预览与步骤详情",
        tags: ["编辑器", "多格式导出"],
        title: "改文案、打码，一次导出四种格式",
        subtitle: "支持 HTML、Markdown、Word、PDF 导出，隐藏步骤不会出现。",
      },
    ];
    const REMOVE = ['a[href="/work/schneider"]'];

    function buildCaption(tags, title, subtitle) {
      const tagHtml = tags
        .map(
          (t) =>
            `<span class="sm gray keep-case css-13ruki2 ebi1wwa0" style="--ground: var(--pill-gray); --ground-hover: var(--pill-gray-hover); --ink: var(--pill-gray-ink); --dot: var(--palette-b60);"><span class="css-1h52dri ebi1wwa1">${t}</span></span>`
        )
        .join("");
      return `<span class="caption"><span class="tags">${tagHtml}</span><span class="title">${title}</span><span class="subtitle">${subtitle}</span></span>`;
    }

    function buildCard(card, cfg) {
      if (card.dataset.steplensCard === "1") return;
      card.href = GITHUB_URL;
      card.target = "_blank";
      card.rel = "noopener noreferrer";
      card.setAttribute("aria-label", cfg.title);
      // 保留 <a class="lift">，内部完全重写：img + caption
      card.innerHTML =
        `<span class="card steplens-shot-card">` +
        `<span class="block peek"><span class="window"><span class="browser"><span class="top" aria-hidden="true"></span>` +
        `<span class="screen"><img alt="${cfg.alt}" loading="lazy" decoding="async" src="${cfg.img}" /></span>` +
        `</span></span></span>` +
        `</span>` +
        buildCaption(cfg.tags, cfg.title, cfg.subtitle);
      card.dataset.steplensCard = "1";
    }

    function scan() {
      CARDS.forEach((cfg) => {
        document.querySelectorAll(cfg.match).forEach((el) => buildCard(el, cfg));
      });
      REMOVE.forEach((sel) => {
        document.querySelectorAll(sel).forEach((el) => {
          const li = el.closest("li");
          (li || el).remove();
        });
      });
    }

    scan();
    let scheduled = false;
    const mo = new MutationObserver(() => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        scan();
      });
    });
    mo.observe(document.body, { childList: true, subtree: true });
  })();

  /* 处理参考站「Experiments」实验列表：
     - 删除所有参考站的实验卡内容（图片、视频、标题、链接）
     - 只保留 4 个空占位 <li>，方便后续填入 StepLens 自己的内容 */
  (function replaceExperiments() {
    const KEEP = 4;

    function blankLi(li) {
      if (li.dataset.steplensBlank === "1") return;
      // 清空内容，保留 data-flow / data-in / style 让布局不塌
      li.innerHTML =
        '<a class="lift steplens-blank" href="#" aria-label="占位" onclick="return false">' +
        '<span class="tile" style="background: var(--palette-b10, #f4f4f6); aspect-ratio: 4/3; display:flex; align-items:center; justify-content:center; color: var(--palette-b40); font-size: 13px; letter-spacing: 1px;">敬请期待</span>' +
        '</a>';
      li.dataset.steplensBlank = "1";
    }

    function scan() {
      const ul = document.querySelector('ul.wall[aria-label="Experiments"]');
      if (!ul) return;
      const items = Array.from(ul.querySelectorAll(":scope > li"));
      items.forEach((li, idx) => {
        if (idx < KEEP) blankLi(li);
        else li.remove();
      });
    }

    scan();
    let scheduled = false;
    const mo = new MutationObserver(() => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        scan();
      });
    });
    mo.observe(document.body, { childList: true, subtree: true });
  })();

  /* 把参考站导航里的 Work / About / Writing / Play 换成中文（最多两字）。 */
  (function translateMainNav() {
    const LABELS = {
      Work: "作品",
      About: "关于",
      Writing: "随笔",
      Play: "下载",
    };
    function scan() {
      const links = document.querySelectorAll('nav[aria-label="Main"] a, nav.links a');
      links.forEach((a) => {
        const text = a.textContent.trim();
        if (LABELS[text] && a.dataset.steplensNav !== "1") {
          a.textContent = LABELS[text];
          a.dataset.steplensNav = "1";
        }
      });
    }
    scan();
    let scheduled = false;
    const mo = new MutationObserver(() => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        scan();
      });
    });
    mo.observe(document.body, { childList: true, subtree: true });
  })();

  /* Hero 标题下方的英文介绍文案（p.bio）换成精简中文。
     Hero 标题（h1.title）保留原英文不动。 */
  (function replaceHeroBio() {
    const TEXT = "自动记录点击、快捷键与滚动，自动圈选控件并导出 HTML / Markdown / Word / PDF。纯本地。";
    function patch() {
      const bio = document.querySelector(".hero .copy p.bio, .hero p.bio");
      if (!bio) return;
      if (bio.dataset.steplensBio === "1") return;
      bio.textContent = TEXT;
      bio.dataset.steplensBio = "1";
    }
    patch();
    let scheduled = false;
    const mo = new MutationObserver(() => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        patch();
      });
    });
    mo.observe(document.body, { childList: true, subtree: true });
  })();

  /* 把 #about 区域（参考站的地球 + Poland 标注）改造为「多端展示」。
     隐藏地球 canvas 与原 copy，注入一个 Mac / Windows / Android 三端演示卡。 */
  (function replaceAbout() {
    const SCREENS = [
      { key: "macos", label: "macOS", logo: "apple" },
      { key: "windows", label: "Windows", logo: "windows" },
      { key: "android", label: "Android", logo: "android" },
    ];

    /* 用蓝白像素块在 canvas 上拼出平台 logo。
       与首屏 Hero 的像素风保持一致：低饱和蓝 + 白色棋盘格噪点。 */
    const PALETTE = {
      bg: "#5b9cf0",
      bgDeep: "#3f86e0",
      bgPale: "#8fbdf5",
      blockDark: "#1a202c",
      white: "#ffffff",
      paleWhite: "#e8f0fb",
    };

    function rand(seed) {
      let s = seed >>> 0;
      return function () {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 0x100000000;
      };
    }

    // 平台 logo 的点阵模板：1 表示「实心像素」，0 表示「透明」。
    // 使用更高分辨率让轮廓更精致、贴近官方 logo。
    const LOGOS = {
      // Apple：40×48，更精细的带叶苹果轮廓
      apple: [
        "0000000000000000000000000000000000000000",
        "0000000000000000000000111111000000000000",
        "0000000000000000000011111111000000000000",
        "0000000000000000000111111100000000000000",
        "0000000000000000001111111000000000000000",
        "0000000000000000011111110000000000000000",
        "0000000000000000011111100000000000000000",
        "0000000000000000011111000000000000000000",
        "0000000000000000001110000000000000000000",
        "0000000000000000000000000000000000000000",
        "0000000000000000000000000000000000000000",
        "0000000111111100000000000011111110000000",
        "0000001111111110000000000111111111000000",
        "0000011111111111000000001111111111100000",
        "0000111111111111100000011111111111110000",
        "0001111111111111110000111111111111111000",
        "0011111111111111111001111111111111111100",
        "0011111111111111111111111111111111111100",
        "0111111111111111111111111111111111111110",
        "0111111111111111111111111111111111111110",
        "0111111111111111111111111111111111111110",
        "0111111111111111111111111111111111111110",
        "0111111111111111111111111111111111111000",
        "0111111111111111111111111111111111110000",
        "0111111111111111111111111111111111100000",
        "0111111111111111111111111111111111000000",
        "0111111111111111111111111111111110000000",
        "0111111111111111111111111111111110000000",
        "0111111111111111111111111111111110000000",
        "0111111111111111111111111111111110000000",
        "0111111111111111111111111111111111000000",
        "0111111111111111111111111111111111100000",
        "0111111111111111111111111111111111110000",
        "0111111111111111111111111111111111111000",
        "0111111111111111111111111111111111111110",
        "0011111111111111111111111111111111111110",
        "0011111111111111111111111111111111111110",
        "0001111111111111111111111111111111111100",
        "0000111111111111111111111111111111111000",
        "0000011111111111111111111111111111110000",
        "0000001111111111111111111111111111100000",
        "0000000111111111111111111111111111000000",
        "0000000011111111111111111111111110000000",
        "0000000001111111111111111111111000000000",
        "0000000000111111111111111111100000000000",
        "0000000000011111111111111110000000000000",
        "0000000000001111111111111000000000000000",
        "0000000000000111111110000000000000000000",
        "0000000000000000000000000000000000000000",
      ],
      // Windows：32×32 四格窗口，每格更精细
      windows: [
        "11111111111110011111111111100",
        "11111111111110011111111111100",
        "11111111111110011111111111100",
        "11111111111110011111111111100",
        "11111111111110011111111111100",
        "11111111111110011111111111100",
        "11111111111110011111111111100",
        "11111111111110011111111111100",
        "11111111111110011111111111100",
        "11111111111110011111111111100",
        "11111111111110011111111111100",
        "11111111111110011111111111100",
        "00000000000000000000000000000",
        "00000000000000000000000000000",
        "11111111111110011111111111100",
        "11111111111110011111111111100",
        "11111111111110011111111111100",
        "11111111111110011111111111100",
        "11111111111110011111111111100",
        "11111111111110011111111111100",
        "11111111111110011111111111100",
        "11111111111110011111111111100",
        "11111111111110011111111111100",
        "11111111111110011111111111100",
        "11111111111110011111111111100",
        "11111111111110011111111111100",
        "11111111111110011111111111100",
        "11111111111110011111111111100",
        "11111111111110011111111111100",
        "11111111111110011111111111100",
        "00000000000000000000000000000",
        "00000000000000000000000000000",
      ],
      // Android：40×40 机器人（触角 + 圆头 + 眼睛 + 方正身体 + 双臂 + 腿）
      android: [
        "0000000000000000000000000000000000000000",
        "0000001110000000000000000000000111000000",
        "0000000111000000000000000000011100000000",
        "0000000011100000000000000001110000000000",
        "0000000001110000000000000111000000000000",
        "0000000000111000000000011100000000000000",
        "0000000000011100000001110000000000000000",
        "0000000000001110000111000000000000000000",
        "0000000000000111011100000000000000000000",
        "0000000000000011110000000000000000000000",
        "0000000000001111111100000000000000000000",
        "0000000000111111111110000000000000000000",
        "0000000001111111111111000000000000000000",
        "0000000011111111111111100000000000000000",
        "0000000111111111111111110000000000000000",
        "0000001111111111111111111000000000000000",
        "0000001111111111111111111000000000000000",
        "0000001111111111111111111000000000000000",
        "0000001111111111111111111000000000000000",
        "0000000111111111111111110000000000000000",
        "0000000011111111111111100000000000000000",
        "0000000001111111111111000000000000000000",
        "0000000000000000000000000000000000000000",
        "0000000000000000000000000000000000000000",
        "0000111111111111111111111111111111100000",
        "0001111111111111111111111111111111110000",
        "0011111111111111111111111111111111111000",
        "0111111111111111111111111111111111111100",
        "0111111111111111111111111111111111111100",
        "0111111111111111111111111111111111111100",
        "0111111111111111111111111111111111111100",
        "0111111111111111111111111111111111111100",
        "0011111111111111111111111111111111111000",
        "0001111111111111111111111111111111110000",
        "0000111111111111111111111111111111100000",
        "0000011111111111111111111111111111000000",
        "0000001111111111111111111111111110000000",
        "0000000111111111111111111111111100000000",
        "0000000000000000000000000000000000000000",
        "0000000000000000000000000000000000000000",
      ],
    };

    function drawPixelDevice(canvas, logo) {
      const W = canvas.width;
      const H = canvas.height;
      const ctx = canvas.getContext("2d");
      const PX = Math.max(8, Math.floor(W / 80));
      const cols = Math.ceil(W / PX);
      const rows = Math.ceil(H / PX);

      // 1) 背景：蓝色噪点棋盘
      const r = rand(logo === "apple" ? 42 : logo === "windows" ? 13 : 7);
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const v = r();
          let color;
          if (v < 0.55) color = PALETTE.bg;
          else if (v < 0.72) color = PALETTE.bgDeep;
          else if (v < 0.85) color = PALETTE.bgPale;
          else if (v < 0.93) color = PALETTE.paleWhite;
          else color = PALETTE.white;
          ctx.fillStyle = color;
          ctx.fillRect(x * PX, y * PX, PX, PX);
        }
      }

      // 2) 在背景中央叠加平台 logo（深色像素块）
      const tpl = LOGOS[logo];
      if (!tpl) return;
      const tplRows = tpl.length;
      const tplCols = tpl[0].length;
      // logo 占 canvas 宽度的 32%，保持正方形像素；更小、更透气
      const logoWPx = Math.max(4, Math.floor(W * 0.32 / tplCols));
      const logoW = logoWPx * tplCols;
      const logoH = logoWPx * tplRows;
      const offX = Math.floor((W - logoW) / 2);
      const offY = Math.floor((H - logoH) / 2);

      // 用轻微阴影让 logo 在棋盘背景上更凸显、更精致
      ctx.shadowColor = "rgba(0, 0, 0, 0.18)";
      ctx.shadowBlur = Math.floor(logoWPx * 0.6);
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = Math.floor(logoWPx * 0.3);

      ctx.fillStyle = PALETTE.blockDark;
      for (let y = 0; y < tplRows; y++) {
        const row = tpl[y];
        for (let x = 0; x < tplCols; x++) {
          if (row[x] === "1") {
            ctx.fillRect(offX + x * logoWPx, offY + y * logoWPx, logoWPx, logoWPx);
          }
        }
      }
      // 重置阴影，避免影响后续绘制
      ctx.shadowColor = "transparent";
      ctx.shadowBlur = 0;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
    }

    function buildShowcase() {
      const wrap = document.createElement("div");
      wrap.className = "steplens-showcase";
      // 初始隐藏；滚动驱动（setupScrollDriver）按进入视口的进度逐步淡入
      wrap.style.opacity = "0";
      wrap.innerHTML = `
        <div class="sc-bg" aria-hidden="true">
          ${SCREENS.map(
            (s, i) => `
            <div class="sc-bg-layer sc-bg-${s.key}" data-idx="${i}" style="opacity:${i === 0 ? 1 : 0}">
              <canvas class="sc-bg-canvas" width="1280" height="800"></canvas>
            </div>`
          ).join("")}
          <div class="sc-bg-scrim"></div>
        </div>
        <div class="sc-fg">
          <h2 class="sc-title">一份录制，多端查看</h2>
          <p class="sc-sub">StepLens 同时支持桌面端与移动端。录一次，到处看。</p>
          <div class="sc-dots" role="tablist" aria-label="平台切换">
            ${SCREENS.map(
              (s, i) => `<span class="sc-dot${i === 0 ? " on" : ""}" data-idx="${i}" aria-label="${s.label}"></span>`
            ).join("")}
          </div>
        </div>
      `;
      return wrap;
    }

    function patch() {
      const about = document.querySelector("#about");
      if (!about) return;
      if (about.dataset.steplensAbout === "1") return;
      const sticky = about.querySelector(".sticky");
      if (!sticky) return;
      // 隐藏原地球 canvas 与 copy
      const globe = sticky.querySelector("canvas.globe");
      if (globe) globe.style.display = "none";
      const copy = sticky.querySelector(".copy");
      if (copy) copy.style.display = "none";
      sticky.appendChild(buildShowcase());
      // 用蓝白像素块绘制每张背景 canvas
      const canvases = sticky.querySelectorAll(".sc-bg-canvas");
      canvases.forEach((cv, i) => {
        drawPixelDevice(cv, SCREENS[i].logo);
      });
      about.dataset.steplensAbout = "1";
      setupScrollDriver(about, sticky);
    }

    function setupScrollDriver(about, sticky) {
      const refScroller = document.querySelector('[data-stage="true"]');
      if (!refScroller) return;
      const layers = Array.from(sticky.querySelectorAll(".sc-bg-layer"));
      const dots = Array.from(sticky.querySelectorAll(".sc-dot"));
      if (!layers.length) return;
      const showcase = sticky.querySelector(".steplens-showcase");

      function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

      function apply(progress) {
        // progress ∈ [0, 1]；3 段：0→0.5 是 mac→windows，0.5→1 是 windows→android
        // 把进度映射到 [0, N-1]，N=3
        const N = layers.length;
        const seg = clamp(progress * (N - 1), 0, N - 1);
        layers.forEach((layer, i) => {
          // 每张图的「中心位置」在 i，离中心越远越透明
          const dist = Math.abs(seg - i);
          const opacity = clamp(1 - dist, 0, 1);
          layer.style.opacity = String(opacity);
        });
        const active = Math.round(seg);
        dots.forEach((d, i) => d.classList.toggle("on", i === active));
      }

      /* 滚动驱动的「渐隐显现」：
         - about 区顶部到达视口底部时（scrollTop = aboutTop - vh）开始淡入；
         - about 区顶部滚到视口顶部时（scrollTop = aboutTop）完全显现；
         - 用 smoothstep 让首尾平滑；向上滚动自然反向淡出。
         作用于整个 .steplens-showcase（背景 + 标题文案一起）。 */
      function applyEnterFade() {
        if (!showcase) return;
        const vh = refScroller.clientHeight || window.innerHeight || 1;
        const aboutTop = about.offsetTop;
        const t = clamp((refScroller.scrollTop - (aboutTop - vh)) / vh, 0, 1);
        const eased = t * t * (3 - 2 * t);
        showcase.style.opacity = String(eased);
      }

      function measure() {
        const refTop = refScroller.scrollTop;
        const aboutTop = about.offsetTop;
        // about 的滚动有效行程：scroller 高度 - sticky 高度
        const scroller = about.querySelector(".scroller");
        const range = Math.max(1, (scroller?.scrollHeight || 1) - (sticky?.clientHeight || 0));
        const p = clamp((refTop - aboutTop) / range, 0, 1);
        apply(p);
        applyEnterFade();
      }

      let ticking = false;
      function onScroll() {
        if (ticking) return;
        ticking = true;
        requestAnimationFrame(() => {
          ticking = false;
          measure();
        });
      }

      refScroller.addEventListener("scroll", onScroll, { passive: true });
      window.addEventListener("resize", onScroll, { passive: true });
      measure();
    }

    patch();
    let scheduled = false;
    const mo = new MutationObserver(() => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        patch();
      });
    });
    mo.observe(document.body, { childList: true, subtree: true });
  })();

  /* 把参考站的 community / writing / small-talk 三个英文区域
     替换为 StepLens 的中文内容：功能特性 / 使用场景 / 常见问题。 */
  (function replaceBottomSections() {
    function makeSection(title, subtitle, bodyHtml) {
      return `
        <div class="sl-section">
          <h2 class="sl-title">${title}</h2>
          ${subtitle ? `<p class="sl-sub">${subtitle}</p>` : ""}
          ${bodyHtml}
        </div>
      `;
    }

    // Beyond work → 功能特性
    // img 字段留空：后续有图时把 /assets/xxx.png 填上即可
    const FEATURES = [
      { t: "自动圈选", d: "边操作边截图，自动识别你点过的控件。", img: "" },
      { t: "多格式导出", d: "一键导出 HTML、Markdown、Word、PDF。", img: "" },
      { t: "本地优先", d: "所有数据保存在本机，无需账号、不上云。", img: "" },
      { t: "AI 文案", d: "可选启用 AI 自动生成步骤说明。", img: "" },
      { t: "步骤编辑", d: "标题、说明、打码、框选、文字标注都可改。", img: "" },
      { t: "浏览器扩展", d: "Chrome / Edge 网页录制，操作即教程。", img: "" },
    ];
    const featuresHtml = `
      <ul class="sl-grid sl-grid-3">
        ${FEATURES.map(
          (f) => `
          <li class="sl-cell">
            <div class="sl-thumb" data-empty="${f.img ? "0" : "1"}">
              ${f.img ? `<img src="${f.img}" alt="${f.t}" loading="lazy" decoding="async" />` : ""}
            </div>
            <b>${f.t}</b>
            <span>${f.d}</span>
          </li>`
        ).join("")}
      </ul>
    `;

    // Taste notes → 使用场景
    const SCENARIOS = [
      { t: "新人培训", d: "把常见操作录一遍，新人打开就能跟着做。", img: "/assets/scenario-onboarding.png" },
      { t: "客户支持", d: "把解决步骤发给客户，不用再反复电话指导。", img: "/assets/scenario-support.png" },
      { t: "产品文档", d: "把每个功能的真实操作变成可维护的文档。", img: "/assets/scenario-docs.png" },
      { t: "流程沉淀", d: "把团队内部的工作流程标准化、可复用。", img: "/assets/scenario-workflow.png" },
    ];
    const scenariosHtml = `
      <ul class="sl-grid sl-grid-2 sl-grid-lg">
        ${SCENARIOS.map(
          (s) => `
          <li class="sl-cell sl-cell-lg">
            <div class="sl-thumb" data-empty="${s.img ? "0" : "1"}">
              ${s.img ? `<img src="${s.img}" alt="${s.t}" loading="lazy" decoding="async" />` : ""}
            </div>
            <b>${s.t}</b>
            <span>${s.d}</span>
          </li>`
        ).join("")}
      </ul>
    `;

    // Small talk → 下载 StepLens
    // 链接从 window.STEPLENS_DOWNLOAD_CONFIG 读取，不硬编码。
    const PLATFORMS = [
      {
        key: "windowsInstaller",
        name: "Windows",
        requirement: "Windows 10 / 11 · x64 安装包",
        cta: "下载 Windows",
      },
      {
        key: "macos",
        name: "macOS",
        requirement: "macOS 13+ · Universal DMG（Apple Silicon / Intel）",
        cta: "下载 macOS",
      },
      {
        key: "android",
        name: "Android",
        requirement: "Android 7.0+ · APK",
        cta: "下载 Android",
      },
    ];

    function isValidUrl(url) {
      if (!url || typeof url !== "string") return false;
      const u = url.trim();
      if (!u) return false;
      if (/REPLACE|TODO|PLACEHOLDER/i.test(u)) return false;
      return /^https?:\/\//i.test(u);
    }

    function resolveDownloadUrl(platformKey) {
      const cfg = window.STEPLENS_DOWNLOAD_CONFIG;
      if (!cfg || !Array.isArray(cfg.channels)) return "";
      // 优先找 overrides 里有该平台链接的 channel；否则用 channel.url
      for (const ch of cfg.channels) {
        if (ch.overrides && isValidUrl(ch.overrides[platformKey])) {
          return ch.overrides[platformKey];
        }
      }
      for (const ch of cfg.channels) {
        if (isValidUrl(ch.url)) return ch.url;
      }
      return "";
    }

    const downloadsHtml = `
      <ul class="sl-grid sl-grid-3 sl-dl-grid">
        ${PLATFORMS.map((p) => {
          const url = resolveDownloadUrl(p.key);
          const disabled = !url;
          return `
            <li class="sl-cell sl-cell-lg sl-dl-cell">
              <div class="sl-dl-platform">${p.name}</div>
              <p class="sl-dl-req">${p.requirement}</p>
              ${
                disabled
                  ? `<button type="button" class="sl-dl-btn" disabled aria-disabled="true">待补充</button>`
                  : `<a class="sl-dl-btn" href="${url}" target="_blank" rel="noopener noreferrer">${p.cta}</a>`
              }
            </li>`;
        }).join("")}
      </ul>
    `;

    const SECTIONS = [
      {
        match: ".block.screen.community",
        build: () => makeSection("功能与特性", "把每一次操作，变成清晰的分步文档。", featuresHtml),
      },
      {
        match: "#writing.block.screen.writing",
        build: () => makeSection("使用场景", "从团队到客户，都能找到用法。", scenariosHtml),
      },
      {
        match: "#small-talk.block.talk",
        build: () => makeSection("下载 StepLens", "选择你的平台，立即开始。", downloadsHtml),
      },
    ];

    function patch() {
      SECTIONS.forEach(({ match, build }) => {
        const el = document.querySelector(match);
        if (!el) return;
        if (el.dataset.steplensBottom === "1") return;
        el.innerHTML = build();
        el.dataset.steplensBottom = "1";
      });
    }

    patch();
    let scheduled = false;
    const mo = new MutationObserver(() => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        patch();
      });
    });
    mo.observe(document.body, { childList: true, subtree: true });
  })();

  /* 把主导航的四个链接改为「对应区域锚点 + 动感转场滑行」。
     作品 → #work（Work 区）
     关于 → #about（About 区，一份录制，多端查看）
     随笔 → #writing（使用场景区）
     下载 → #small-talk（下载 StepLens 区）

     点击时的动效编排（在参考站锚点滚动的基础上放大层次与力度）：
     1) 点击项立即高亮（.steplens-nav-active：蓝字 + 下划线弹出）；
     2) 「发射」薄纱：全屏 .sl-jump-veil 做一次 0.65s 的模糊冲击（backdrop blur 9px）；
     3) easeOutExpo 长尾滑行（Lenis 默认曲线），时长随距离 0.56–1.25s；
        每帧实时读取目标位置（页面高度随滚动变化），落点不准则补一段短滑行；
     4) 到达「重击入场」：全屏闪光 + 目标区元素错峰入场（每条 +95ms）：
        translateY(84px) + scale(0.82) + blur(18px) → 归位，840ms；
        About 的背景层单独做 scale(1.28)→1 的压镜效果。
     用户滚轮/触摸接管时立即中止滑行。

     注意：参考站运行时在 document 捕获阶段有全局 click 处理器（内部路由），
     会劫持 <a href="#..."> 的点击并导致页面内容被卸载。
     因此这里仍在 window 捕获阶段拦截（比 document 更早），stopPropagation 阻止它。 */
  (function patchMainNav() {
    const TARGETS = {
      作品: "#work",
      关于: "#about",
      随笔: "#writing",
      下载: "#small-talk",
    };

    // Lenis 默认缓动（easeOutExpo），也是参考站锚点滑行的手感
    const easeOutExpo = (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t));
    // 各种「揭示」动画共用的缓动（参考站 rise 用的曲线）
    const REVEAL_EASE = "cubic-bezier(0.23, 1, 0.32, 1)";

    let glideRaf = 0;
    let glideToken = 0;
    let runningAnims = []; // 到达揭示动画（新一次跳转时取消）
    let pendingTarget = null; // 滑行期间被隐藏、等待入场揭示的目标区

    function prefersReduced() {
      return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    }

    /* 滑行期间把目标区隐藏到「入场动画首帧」状态（sl-jump-pending 类，见 CSS），
       到达后再移除并播揭示动画 —— 避免滑行途中先看到正常内容再刷新。 */
    function clearPending() {
      if (pendingTarget) {
        pendingTarget.classList.remove("sl-jump-pending");
        pendingTarget = null;
      }
    }

    function markPending(target) {
      clearPending();
      target.classList.add("sl-jump-pending");
      pendingTarget = target;
    }

    function cancelReveals() {
      runningAnims.forEach((a) => {
        try {
          a.cancel();
        } catch (_) {}
      });
      runningAnims = [];
    }

    function stopGlide() {
      if (glideRaf) {
        cancelAnimationFrame(glideRaf);
        glideRaf = 0;
      }
      glideToken += 1;
    }

    function onUserScrollIntent() {
      if (glideRaf) {
        stopGlide();
        clearPending();
      }
    }

    function setActiveNav(a) {
      document
        .querySelectorAll(
          'nav[aria-label="Main"] a.steplens-nav-active, nav.links a.steplens-nav-active'
        )
        .forEach((el) => el.classList.remove("steplens-nav-active"));
      if (a) a.classList.add("steplens-nav-active");
    }

    /* 全屏「薄纱」浮层：点击瞬间的模糊冲击（launch）+ 到达时的落地闪光（land）。全局只建一个。 */
    function getVeil() {
      let v = document.querySelector(".sl-jump-veil");
      if (!v) {
        v = document.createElement("div");
        v.className = "sl-jump-veil";
        v.setAttribute("aria-hidden", "true");
        document.body.appendChild(v);
      }
      return v;
    }

    function playVeil(kind) {
      if (prefersReduced()) return;
      const v = getVeil();
      try {
        v.getAnimations().forEach((a) => a.cancel());
        if (kind === "launch") {
          // 点击瞬间：镜头拉近的模糊冲击（约 0.65s 内回落）
          v.animate(
            [
              { opacity: 0, backdropFilter: "blur(0px) saturate(1)" },
              { opacity: 1, backdropFilter: "blur(9px) saturate(1.3)", offset: 0.34 },
              { opacity: 0, backdropFilter: "blur(0px) saturate(1)" },
            ],
            { duration: 650, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
          );
        } else {
          // 到达瞬间：一下「落地闪光」
          v.animate(
            [
              { opacity: 0 },
              { opacity: 0.9, offset: 0.3 },
              { opacity: 0 },
            ],
            { duration: 320, easing: "ease-out" }
          );
        }
      } catch (_) {}
    }

    /* 收集目标区域里要做「错峰入场」的元素 */
    function collectRevealItems(target) {
      const sl = target.querySelector(".sl-section");
      if (sl) {
        const items = [];
        Array.from(sl.children).forEach((k) => {
          if (k.matches("ul, ol")) {
            Array.from(k.children).forEach((li) => items.push(li));
          } else {
            items.push(k);
          }
        });
        return items;
      }
      const showcase = target.querySelector(".steplens-showcase");
      if (showcase) {
        const items = [];
        const bg = showcase.querySelector(".sc-bg");
        if (bg) items.push(bg);
        const fg = showcase.querySelector(".sc-fg");
        if (fg) items.push(...Array.from(fg.children));
        return items;
      }
      const sec = target.querySelector("section");
      if (sec) {
        return Array.from(sec.children).filter((k) => !k.matches(".hidden"));
      }
      return [target];
    }

    /* 到达后的「重击入场」：整片内容从下方冲出、缩放回弹、去模糊，元素错峰时序。 */
    function revealTarget(target) {
      if (!target || prefersReduced()) return;
      // 先移除隐藏类（滑行期间内容处于入场首帧），同一任务内紧接着启动动画，
      // 动画的 backwards 填充会继续保持首帧直到各自的 delay 过去，不会闪烁。
      clearPending();
      cancelReveals();
      playVeil("land");
      const items = collectRevealItems(target).filter((el) => {
        const cs = getComputedStyle(el);
        return cs.display !== "none" && cs.visibility !== "hidden";
      });
      items.forEach((el, i) => {
        try {
          const isBg = el.classList.contains("sc-bg");
          const kf = isBg
            ? [
                { opacity: 0, transform: "scale(1.28)" },
                { opacity: 1, transform: "scale(1)" },
              ]
            : [
                { opacity: 0, transform: "translateY(84px) scale(0.82)", filter: "blur(18px)" },
                { opacity: 1, transform: "translateY(0) scale(1)", filter: "blur(0px)" },
              ];
          const anim = el.animate(kf, {
            duration: isBg ? 920 : 840,
            delay: Math.min(i * 95, 760),
            easing: REVEAL_EASE,
            fill: "backwards",
          });
          runningAnims.push(anim);
        } catch (_) {}
      });
    }

    function scrollToTarget(target) {
      const scroller = document.querySelector('[data-stage="true"]');
      if (!scroller) {
        target.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
      stopGlide();
      cancelReveals();
      const token = glideToken;

      const marginTop = () => parseFloat(getComputedStyle(target).scrollMarginTop) || 0;
      const goal = () => target.getBoundingClientRect().top + scroller.scrollTop - marginTop();

      if (prefersReduced()) {
        scroller.scrollTop = goal();
        revealTarget(target);
        return;
      }

      // 滑行开始前先把目标区隐藏到「入场首帧」，到达后再揭示
      markPending(target);

      let corrections = 0;
      const run = () => {
        if (token !== glideToken) return;
        const startY = scroller.scrollTop;
        const dist = Math.abs(goal() - startY);
        // 首次滑行时长随距离 0.56–1.25s（更干脆）；校正滑行用短时长
        const duration =
          corrections === 0 ? Math.max(560, Math.min(1250, 520 + dist * 0.45)) : 420;
        const t0 = performance.now();
        const tick = (now) => {
          if (token !== glideToken) return;
          const t = Math.min(1, (now - t0) / duration);
          // 每帧实时读取目标位置：滚动过程中参考站区块高度会变化
          scroller.scrollTop = startY + (goal() - startY) * easeOutExpo(t);
          if (t < 1) {
            glideRaf = requestAnimationFrame(tick);
            return;
          }
          glideRaf = 0;
          // 落点不准则再补一段（对应参考站 scrollend 后的二次校正）
          const off = target.getBoundingClientRect().top - marginTop();
          if (Math.abs(off) > 4 && corrections < 6) {
            corrections += 1;
            run();
            return;
          }
          revealTarget(target);
        };
        glideRaf = requestAnimationFrame(tick);
      };
      run();
    }

    let bound = false;
    function bindGlobalClick() {
      if (bound) return;
      bound = true;
      window.addEventListener(
        "click",
        (e) => {
          const t = e.target;
          if (!t || !t.closest) return;
          const a = t.closest('nav[aria-label="Main"] a, nav.links a');
          if (!a) return;
          const sel = TARGETS[(a.textContent || "").trim()];
          if (!sel) return;
          e.preventDefault();
          e.stopPropagation();
          const target = document.querySelector(sel);
          if (!target) return;
          setActiveNav(a);
          playVeil("launch");
          scrollToTarget(target);
        },
        true
      );
      // 用户滚轮 / 触摸接管时，立即中止滑行
      window.addEventListener("wheel", onUserScrollIntent, { passive: true });
      window.addEventListener("touchstart", onUserScrollIntent, { passive: true });
    }

    function patch() {
      bindGlobalClick();
      const links = document.querySelectorAll('nav[aria-label="Main"] a, nav.links a');
      links.forEach((a) => {
        const text = a.textContent.trim();
        const sel = TARGETS[text];
        if (!sel) return;
        if (a.dataset.steplensNavScroll === "1") return;
        a.dataset.steplensNavScroll = "1";
        a.setAttribute("href", sel);
      });
    }

    patch();
    let scheduled = false;
    const mo = new MutationObserver(() => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        patch();
      });
    });
    mo.observe(document.body, { childList: true, subtree: true });
  })();

  /* 页脚处理：保留参考站页脚的视觉结构，仅替换文字与联系方式。
     - 签名：Andreas Kruszakin-Liboska → StepLens
     - 社交链接：LinkedIn / X / Instagram 移除，保留 GitHub + Email + ICP 备案号
     - 导航：Work / About / Writing / Play → 作品 / 关于 / 随笔 / 下载
     - 城市时间：移除 */
  (function replaceFooter() {
    const EMAIL = "19243004532@163.com";
    const GITHUB_URL = "https://github.com/Be-a-Stone/steplens";
    const ICP_TEXT = "浙ICP备2026038122号-2";
    const ICP_URL = "https://beian.miit.gov.cn/";
    const NAV_LABELS = {
      Work: "作品",
      About: "关于",
      Writing: "随笔",
      Play: "下载",
    };

    // SVG 复用参考站现有的图标 path，保持视觉一致
    const GITHUB_SVG =
      '<svg class="site-footer-mark" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 .3a12 12 0 0 0-3.8 23.38c.6.11.82-.26.82-.58v-2.04c-3.34.73-4.04-1.61-4.04-1.61-.55-1.39-1.33-1.76-1.33-1.76-1.09-.74.08-.73.08-.73 1.2.09 1.84 1.24 1.84 1.24 1.07 1.83 2.81 1.3 3.5 1 .1-.78.42-1.31.76-1.61-2.67-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.14-.3-.54-1.52.1-3.18 0 0 1.01-.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.28-1.55 3.29-1.23 3.29-1.23.64 1.66.24 2.88.12 3.18a4.65 4.65 0 0 1 1.23 3.22c0 4.61-2.8 5.63-5.48 5.92.43.37.82 1.1.82 2.22v3.29c0 .32.21.7.82.58A12 12 0 0 0 12 .3Z"/></svg>';
    const EMAIL_SVG =
      '<svg class="site-footer-mark" viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true" focusable="false"><path d="m5.75 4.5h12.5A3.74 3.74 0 0 1 22 8.25v7.5a3.74 3.74 0 0 1-3.75 3.75H5.75A3.74 3.74 0 0 1 2 15.75v-7.5A3.74 3.74 0 0 1 5.75 4.5zm6.11 7.49L6.68 8.38a.75.75 0 0 0-1.17.75.75.75 0 0 0 .31.49l5.18 3.6a1.74 1.74 0 0 0 2 0l5.18-3.6a.75.75 0 0 0-.86-1.24l-5.18 3.61a.25.25 0 0 1-.28 0z" fill-rule="evenodd"/></svg>';
    const ICP_SVG =
      '<svg class="site-footer-mark" viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true" focusable="false"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 2a8 8 0 0 1 0 16 8 8 0 0 1 0-16Zm-1 4h2v6h-2V8Zm0 8h2v2h-2v-2Z"/></svg>';

    function patchSignature(ref) {
      const sig = ref.querySelector(".site-footer-signature");
      if (sig && sig.textContent !== "StepLens") {
        sig.textContent = "StepLens";
      }
    }

    function patchSocials(ref) {
      const socials = ref.querySelector(".site-footer-socials");
      if (!socials || socials.dataset.steplensPatched === "1") return;
      socials.innerHTML = `
        <li class="site-footer-item">
          <a class="site-footer-pill" href="${GITHUB_URL}" target="_blank" rel="noreferrer">
            ${GITHUB_SVG}GitHub
          </a>
        </li>
        <li class="site-footer-item">
          <a class="site-footer-pill" href="mailto:${EMAIL}">
            ${EMAIL_SVG}Email
          </a>
        </li>
        <li class="site-footer-item">
          <a class="site-footer-pill" href="${ICP_URL}" target="_blank" rel="noreferrer">
            ${ICP_SVG}${ICP_TEXT}
          </a>
        </li>
      `;
      socials.dataset.steplensPatched = "1";
    }

    function patchNav(ref) {
      const links = ref.querySelectorAll(".site-footer-site .site-footer-link");
      links.forEach((a) => {
        const text = a.textContent.trim();
        if (NAV_LABELS[text]) a.textContent = NAV_LABELS[text];
      });
    }

    function patchCities(ref) {
      // 城市时间容器：直接移除
      const clocks = ref.querySelector(".site-footer-clocks");
      if (clocks) clocks.remove();
    }

    /* 移除页脚的像素小马 canvas 及其所有相关元素，不占用任何位置。
       用户已取消页脚的纯动物 logo 展示。 */
    function patchHorse(ref) {
      // 把参考站 canvas 直接移除
      const canvas = ref.querySelector("canvas.site-footer-horse");
      if (canvas) canvas.remove();
      // 把之前已创建的 wrapper 也移除（如果存在）
      const wrap = ref.querySelector(".steplens-horse-wrap");
      if (wrap) wrap.remove();
    }

    function patch() {
      const ref = document.querySelector('footer:not(.footer)');
      if (!ref) return;
      // 恢复显示（如果之前被隐藏过）
      if (ref.style.display === "none") ref.style.display = "";
      patchSignature(ref);
      patchSocials(ref);
      patchNav(ref);
      patchCities(ref);
      patchHorse(ref);
    }

    patch();
    let scheduled = false;
    const mo = new MutationObserver(() => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        patch();
      });
    });
    mo.observe(document.body, { childList: true, subtree: true });
  })();

  /* 把页面右侧的「Site of the Day」竖排徽章替换为「猫咪 logo + StepLens」
     竖排组合，点击回到页面顶部。
     文字方向用 writing-mode: vertical-lr（从下往上读）。 */
  (function replaceSideBadge() {
    function patch() {
      // 原徽章选择器：一个指向 awwwards.com 的链接，内部有 SVG
      const a = document.querySelector('a[href*="awwwards.com"]');
      if (!a) return;
      if (a.dataset.steplensBadge === "1") return;
      // 改为「回到顶部」行为：用 #top 锚点 + preventDefault 平滑滚动
      a.href = "#top";
      a.removeAttribute("target");
      a.removeAttribute("rel");
      a.setAttribute("aria-label", "回到顶部");
      a.innerHTML = `
        <span class="steplens-side-badge-inner">
          <img class="steplens-side-badge-logo" src="/assets/steplens-cat-mark.png" alt="" />
          <span class="steplens-side-badge-text">StepLens</span>
        </span>
      `;
      a.addEventListener("click", (e) => {
        e.preventDefault();
        const refScroller = document.querySelector('[data-stage="true"]');
        if (refScroller) {
          refScroller.scrollTo({ top: 0, behavior: "smooth" });
        } else {
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      });
      a.dataset.steplensBadge = "1";
    }

    patch();
    let scheduled = false;
    const mo = new MutationObserver(() => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        patch();
      });
    });
    mo.observe(document.body, { childList: true, subtree: true });
  })();

  if (nav) {
    let navScrolled = false;
    let navRaf = 0;
    const applyNav = () => {
      navRaf = 0;
      const next = window.scrollY > 12;
      if (next !== navScrolled) {
        navScrolled = next;
        nav.classList.toggle("scrolled", next);
      }
    };
    const updateNav = () => {
      if (!navRaf) navRaf = window.requestAnimationFrame(applyNav);
    };
    applyNav();
    window.addEventListener("scroll", updateNav, { passive: true });
  }

  /* ---------------- 平台识别与 Hero 下载下拉 ---------------- */
  function detectPlatform() {
    const navInfo = window.navigator || {};
    const ua = String(navInfo.userAgent || "");
    const platform = String(navInfo.platform || "");
    const uaDataPlatform =
      navInfo.userAgentData && navInfo.userAgentData.platform ? navInfo.userAgentData.platform : "";
    const text = `${ua} ${platform} ${uaDataPlatform}`;
    if (/android/i.test(text)) return "android";
    if (/macintosh|mac os x|macintel|macppc|mac68k|macos|darwin/i.test(text)) return "macos";
    if (/windows nt|win64|win32|wow64|windows/i.test(text)) return "windows";
    return "windows";
  }

  const platformButtons = Array.from(document.querySelectorAll(".actions [data-platform]"));
  const planColumns = Array.from(document.querySelectorAll(".plan-card .plan-col[data-platform]"));

  function applyDetectedPlatform() {
    const platform = detectPlatform();
    document.documentElement.dataset.platform = platform;
    platformButtons.forEach((el) => {
      const matched = el.dataset.platform === platform;
      // 旧手工 .dl 按钮（若存在）继续切换深浅样式
      const dl = el.classList.contains("dl") ? el : el.querySelector(".dl");
      if (dl) {
        dl.classList.toggle("dark", matched);
        dl.classList.toggle("light", !matched);
      }
      // 液态玻璃组件宿主（#winGlassDropdown / #macGlassButton / #androidGlassButton）：
      // data-detected 挂在宿主上，由 styles.css 渲染「本机」角标
      el.setAttribute("data-detected", matched ? "true" : "false");
    });
    planColumns.forEach((col) => {
      const matched = col.dataset.platform === platform;
      col.classList.toggle("is-current", matched);
      col.querySelectorAll(".plan-btn").forEach((btn) => btn.classList.toggle("primary", matched));
    });
  }

  // Windows 版本下拉已改用 @thegw/liquidglass-vue GlassDropdownMenu
  // （vendor/steplens-glass-dropdown.js 自行管理开合与焦点），这里只保留空集合以兼容旧调用点。
  const winDropdowns = [];
  function closeWinMenu() {}

  /* ---------------- 下载途径选择弹窗 ---------------- */
  // 渠道配置集中在 download-config.js 的 window.STEPLENS_DOWNLOAD_CONFIG
  const DOWNLOAD_CONFIG = window.STEPLENS_DOWNLOAD_CONFIG || { version: "", targets: {}, channels: [] };
  const dlModal = document.getElementById("downloadModal") || contentSource.content.getElementById("downloadModal");
  const dlModalTitle = document.getElementById("downloadModalTitle") || contentSource.content.getElementById("downloadModalTitle");
  const dlModalTarget = document.getElementById("downloadModalTarget") || contentSource.content.getElementById("downloadModalTarget");
  const dlModalClose = document.getElementById("downloadModalClose") || contentSource.content.getElementById("downloadModalClose");
  const dlChannelList = document.getElementById("downloadChannelList") || contentSource.content.getElementById("downloadChannelList");
  const dlModalHint = document.getElementById("downloadModalHint") || contentSource.content.getElementById("downloadModalHint");
  let dlModalTargetId = "windowsInstaller";
  let dlModalOpener = null;

  function resolveChannelUrl(channel, targetId) {
    const raw =
      (channel && channel.overrides && channel.overrides[targetId]) ||
      (channel && channel.url) ||
      "";
    const url = String(raw).trim();
    if (!url || /(REPLACE|TODO|PLACEHOLDER)/i.test(url)) return "";
    return /^https?:\/\//i.test(url) ? url : "";
  }

  function channelText(channel, key, lang) {
    if (!channel) return "";
    if (lang === "en" && channel[key + "En"]) return String(channel[key + "En"]);
    return String(channel[key] || "");
  }

  function renderDownloadModal() {
    if (!dlModal) return;
    const lang = currentLang;
    const targetId = dlModalTargetId || "windowsInstaller";
    const targets = DOWNLOAD_CONFIG.targets || {};
    const target = targets[targetId] || {};
    const targetName = (lang === "en" ? target.en : target.zh) || targetId;
    if (dlModalTitle) {
      dlModalTitle.textContent = lang === "en" ? "Choose a download source" : "选择下载途径";
    }
    if (dlModalTarget) {
      dlModalTarget.innerHTML = "";
      const nameEl = document.createElement("span");
      nameEl.className = "dl-target-name";
      nameEl.textContent = targetName;
      dlModalTarget.append(nameEl);
      if (target.file) {
        const sep = document.createElement("span");
        sep.className = "dl-target-sep";
        sep.setAttribute("aria-hidden", "true");
        sep.textContent = "·";
        const fileEl = document.createElement("span");
        fileEl.className = "dl-target-file";
        fileEl.textContent = target.file;
        dlModalTarget.append(sep, fileEl);
      }
    }
    if (dlModalClose) {
      dlModalClose.setAttribute("aria-label", lang === "en" ? "Close" : "关闭");
    }
    if (dlModalHint) {
      dlModalHint.textContent =
        lang === "en"
          ? "Choose a download source to open it in a new tab. Netdisk access codes are shown on the linked sharing page."
          : "点击任一渠道将在新窗口打开对应下载页面；网盘提取码请查看对应分享页面的说明。";
    }
    if (!dlChannelList) return;
    dlChannelList.innerHTML = "";
    const channels = Array.isArray(DOWNLOAD_CONFIG.channels) ? DOWNLOAD_CONFIG.channels : [];
    // 只展示已配置可用链接的渠道，未填写 URL 的渠道不进入弹窗，避免出现一排“待补充”占位。
    const availableChannels = channels.filter((channel) => !!resolveChannelUrl(channel, targetId));
    availableChannels.forEach((channel) => {
      const url = resolveChannelUrl(channel, targetId);
      const item = document.createElement("a");
      item.className = "dl-channel";
      item.dataset.channelId = channel.id || "";
      item.href = url;
      item.target = "_blank";
      item.rel = "noreferrer";
      const mark = document.createElement("span");
      mark.className = "dl-channel-mark";
      mark.textContent = channel.mark || channelText(channel, "name", lang).slice(0, 2) || "↓";
      const body = document.createElement("span");
      body.className = "dl-channel-body";
      const name = document.createElement("b");
      name.textContent = channelText(channel, "name", lang);
      const desc = document.createElement("small");
      desc.textContent = channelText(channel, "desc", lang) || url;
      body.append(name, desc);
      const state = document.createElement("span");
      state.className = "dl-channel-state";
      state.textContent = lang === "en" ? "Open" : "前往下载";
      item.append(mark, body, state);
      dlChannelList.append(item);
    });
    if (!availableChannels.length) {
      const empty = document.createElement("p");
      empty.className = "dl-modal-empty";
      empty.textContent = lang === "en" ? "No download sources configured yet." : "暂未配置下载渠道。";
      dlChannelList.append(empty);
    }
  }

  // .page 在下方语言切换逻辑中已声明，这里直接复用（仅打开弹窗时才会读取）
  function openDownloadModal(targetId, opener) {
    if (!dlModal) return;
    dlModalTargetId = targetId || "windowsInstaller";
    dlModalOpener = opener || null;
    // 从 Windows 版本下拉菜单打开时，菜单随即收起，关闭弹窗后应把焦点还给下拉触发按钮
    if (opener && opener.closest && opener.closest(".dl-menu")) {
      const wrap = opener.closest(".dl-wrap");
      const trigger = wrap && wrap.querySelector(".dl-trigger");
      if (trigger) dlModalOpener = trigger;
    }
    winDropdowns.forEach(closeWinMenu);
    renderDownloadModal();
    dlModal.hidden = false;
    document.body.classList.add("dl-modal-open");
    if (pageRoot) pageRoot.inert = true;
    const referenceRoot = document.getElementById("root");
    if (referenceRoot) referenceRoot.inert = true;
    window.requestAnimationFrame(() => {
      if (dlModalClose) dlModalClose.focus();
    });
  }

  function closeDownloadModal() {
    if (!dlModal || dlModal.hidden) return;
    dlModal.hidden = true;
    document.body.classList.remove("dl-modal-open");
    if (pageRoot) pageRoot.inert = false;
    const referenceRoot = document.getElementById("root");
    if (referenceRoot) referenceRoot.inert = false;
    if (dlModalOpener && typeof dlModalOpener.focus === "function") dlModalOpener.focus();
  }

  if (dlModal) {
    dlModal.addEventListener("click", (e) => {
      if (e.target === dlModal) closeDownloadModal();
    });
    if (dlModalClose) dlModalClose.addEventListener("click", closeDownloadModal);
    document.addEventListener("keydown", (e) => {
      if (dlModal.hidden) return;
      if (e.key === "Escape") {
        e.preventDefault();
        closeDownloadModal();
        return;
      }
      if (e.key !== "Tab") return;
      // 把 Tab 焦点约束在弹窗内部，关闭后由 closeDownloadModal 归还给触发按钮
      const focusables = Array.from(
        dlModal.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'),
      ).filter((el) => el.offsetParent !== null);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (e.shiftKey) {
        if (active === first || !dlModal.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last || !dlModal.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    });
  }

  // 所有下载入口统一拦截：不再直接跳转 GitHub 直链，而是打开下载途径选择弹窗。
  document.addEventListener("click", (e) => {
    const trigger = e.target.closest("[data-dl-target]");
    if (!trigger) return;
    e.preventDefault();
    openDownloadModal(trigger.getAttribute("data-dl-target"), trigger);
  });

  /* ---------------- 演示窗口：步骤切换 ---------------- */
  const STEPS = {
    1: {
      zh: { title: "点击「导出」", desc: "在右上角工具栏找到导出按钮。", label: "注意这里" },
      en: {
        title: "Click “Export”",
        desc: "Find the Export button in the top-right toolbar.",
        label: "Look here",
      },
    },
    2: {
      zh: { title: "选择报表周期", desc: "在弹窗中选择本月报表。", label: "选择本月" },
      en: {
        title: "Choose report period",
        desc: "Choose this month's report in the dialog.",
        label: "This month",
      },
    },
    3: {
      zh: { title: "按下 Ctrl+S", desc: "使用快捷键保存当前文档。", label: "Ctrl+S 保存" },
      en: {
        title: "Press Ctrl+S",
        desc: "Save the current document with a shortcut.",
        label: "Ctrl+S save",
      },
    },
    4: {
      zh: { title: "滚动页面", desc: "向下滚动查看其余内容。", label: "继续下滑" },
      en: {
        title: "Scroll the page",
        desc: "Scroll down to see the rest of the content.",
        label: "Keep scrolling",
      },
    },
  };

  const stepButtons = Array.from(document.querySelectorAll(".sl-desk .step-item[data-step]"));
  const shot = document.querySelector(".sl-desk .shot-wrap");
  const badge = document.querySelector(".sl-desk .step-index");
  const headingTitle = document.querySelector(".sl-desk .canvas-sub");
  const titleInput = document.querySelector(".sl-desk [data-detail-title]");
  const descInput = document.querySelector(".sl-desk [data-detail-desc]");
  const overlayText = document.querySelector(".sl-desk .ov-text");
  const detailNumber = document.querySelector(".sl-desk .detail-number");

  // 站点固定中文（hero 区域保留英文文案由参考站 chrome 自己处理）。
  // 不再读取 localStorage 也不提供中英切换。
  let currentLang = "zh";
  let currentStep = 1;

  function renderStep(step) {
    const data = STEPS[step] && STEPS[step][currentLang];
    if (!data) return;
    currentStep = step;
    stepButtons.forEach((btn) => {
      const active = btn.dataset.step === String(step);
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", String(active));
    });
    if (shot) shot.dataset.step = String(step);
    if (badge) badge.textContent = currentLang === "en" ? `Step ${step}` : `步骤 ${step}`;
    if (headingTitle) headingTitle.textContent = data.title;
    if (titleInput) titleInput.value = data.title;
    if (descInput) descInput.value = data.desc;
    if (overlayText) overlayText.textContent = data.label;
    if (detailNumber) {
      detailNumber.textContent = `${String(step).padStart(2, "0")} / ${String(stepButtons.length).padStart(2, "0")}`;
    }
  }

  stepButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const step = Number(btn.dataset.step);
      if (step) renderStep(step);
    });
  });

  /* ---------------- 展示区：桌面端 / Android 端切换 ---------------- */
  const stageEl = pageRoot.querySelector(".stage");
  const stageSwitchButtons = Array.from(document.querySelectorAll(".stage-switch-btn"));
  const stagePanels = Array.from(document.querySelectorAll("[data-stage-panel]"));
  const STAGE_VIEWS = ["desktop", "android"];
  let currentStageView = "desktop";

  function renderStageView(view) {
    if (!STAGE_VIEWS.includes(view)) return;
    currentStageView = view;
    if (stageEl) stageEl.setAttribute("data-stage-view", view);
    stageSwitchButtons.forEach((btn) => {
      const active = btn.getAttribute("data-stage-target") === view;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    stagePanels.forEach((panel) => {
      panel.hidden = panel.getAttribute("data-stage-panel") !== view;
    });
  }

  stageSwitchButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      renderStageView(btn.getAttribute("data-stage-target") || "desktop");
    });
  });


  /* ---------------- 桌面端界面交互 ---------------- */
  const mockToolButtons = Array.from(document.querySelectorAll(".sl-desk [data-mock-tool]"));
  const mockExportStatus = document.querySelector(".sl-desk .toast");
  let mockExportTimer = 0;

  mockToolButtons.forEach((el) => {
    const activate = () => {
      const tool = el.getAttribute("data-mock-tool");
      if (tool === "export") {
        if (mockExportStatus) {
          mockExportStatus.hidden = false;
          mockExportStatus.textContent = currentLang === "en" ? "Exported" : "已导出";
          window.clearTimeout(mockExportTimer);
          mockExportTimer = window.setTimeout(() => {
            mockExportStatus.hidden = true;
          }, 1400);
        }
        return;
      }
      mockToolButtons.forEach((btn) => {
        if (btn.getAttribute("data-mock-tool") === "export") return;
        btn.classList.toggle("on", btn === el);
      });
    };
    el.addEventListener("click", activate);
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        activate();
      }
    });
  });

  /* ---------------- Android 端界面交互 ---------------- */
  const androidModeButtons = Array.from(document.querySelectorAll(".sl-phone [data-android-mode]"));
  const androidTabButtons = Array.from(document.querySelectorAll(".sl-phone [data-android-tab]"));
  const androidViews = Array.from(document.querySelectorAll(".sl-phone [data-android-view]"));
  const androidCopyNodes = Array.from(document.querySelectorAll(".sl-phone [data-android-copy]"));
  const androidInputEcho = document.querySelector(".sl-phone .composer-input .android-input-echo");
  const androidComposer = document.querySelector(".sl-phone .composer");

  function renderAndroidMode(mode) {
    if (mode !== "manual" && mode !== "auto") return;
    androidModeButtons.forEach((btn) => {
      const active = btn.getAttribute("data-android-mode") === mode;
      btn.classList.toggle("on", active);
      btn.setAttribute("aria-selected", String(active));
    });
    androidCopyNodes.forEach((node) => {
      node.hidden = node.getAttribute("data-android-copy") !== mode;
    });
    if (androidComposer) androidComposer.classList.toggle("auto", mode === "auto");
    const inputPlaceholders = document.querySelectorAll(".sl-phone .composer-input [data-android-copy]");
    if (androidInputEcho) {
      androidInputEcho.hidden = true;
      androidInputEcho.textContent = "";
    }
    inputPlaceholders.forEach((node) => {
      node.hidden = node.getAttribute("data-android-copy") !== mode;
    });
  }

  function renderAndroidTab(tab) {
    if (tab !== "home" && tab !== "settings") return;
    androidTabButtons.forEach((btn) => {
      const active = btn.getAttribute("data-android-tab") === tab;
      btn.classList.toggle("on", active);
      btn.setAttribute("aria-selected", String(active));
    });
    androidViews.forEach((view) => {
      view.hidden = view.getAttribute("data-android-view") !== tab;
    });
  }

  androidModeButtons.forEach((btn) => {
    btn.addEventListener("click", () => renderAndroidMode(btn.getAttribute("data-android-mode") || "manual"));
  });
  androidTabButtons.forEach((btn) => {
    btn.addEventListener("click", () => renderAndroidTab(btn.getAttribute("data-android-tab") || "home"));
  });
  document.querySelectorAll("[data-android-suggestion]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const input = document.querySelector(".sl-phone .composer-input");
      if (!input || !androidInputEcho) return;
      androidInputEcho.textContent = (btn.textContent || "").trim();
      androidInputEcho.hidden = false;
      input.querySelectorAll("[data-android-copy]").forEach((node) => {
        node.hidden = true;
      });
    });
  });

  /* ---------------- 界面文案（中 / 英） ---------------- */
  const UI = {
    zh: {
      title: "StepLens — 把每一次操作，变成清晰的分步文档",
      desc: "StepLens 在你正常操作软件时安静地记录每一次点击，自动圈出被点中的控件并生成说明文字；支持导出 HTML、Markdown、Word 与 PDF。纯本地操作。",
      brandAria: "StepLens 首页",
      repoLabel: `GitHub 仓库：${REPO_URL}`,
      switchLang: "切换语言",
      langTitle: "切换中文 / English",
      themeToDark: "切换深色主题",
      themeToLight: "切换浅色主题",
      themeTitle: "切换浅色 / 深色主题",
      starsLoading: "正在获取 GitHub Star 数…",
      starsAria: "GitHub Star 数：",
      starsUnavailable: "GitHub Star 数暂不可用",
      starsError: "Star 数暂时无法获取，可点击前往 GitHub 查看",
      starsFallback: "暂不可用",
      winMenuLabel: "选择 Windows 版本",
      themeColor: "#2c5a68",
    },
    en: {
      title: "StepLens — Turn every interaction into a clear step-by-step guide",
      desc: "StepLens quietly records clicks, shortcuts and scrolling while you work, highlights the control you used and writes the description. Export to HTML, Markdown, Word or PDF. Fully local.",
      brandAria: "StepLens home",
      repoLabel: `GitHub repository: ${REPO_URL}`,
      switchLang: "Switch language",
      langTitle: "Switch 中文 / English",
      themeToDark: "Switch to dark theme",
      themeToLight: "Switch to light theme",
      themeTitle: "Toggle light / dark theme",
      starsLoading: "Loading GitHub stars…",
      starsAria: "GitHub stars: ",
      starsUnavailable: "GitHub stars unavailable",
      starsError: "Star count is temporarily unavailable — click to view on GitHub",
      starsFallback: "Unavailable",
      winMenuLabel: "Choose Windows version",
      themeColor: "#070c10",
    },
  };

  // 静态文案字典：中文原文（空白归一化后的整节点文本） -> English
  const EN_TEXT = {
    "把每一次操作，": "Turn every interaction,",
    "变成清晰的分步文档": "into a clear step-by-step guide",
    "纯本地运行": "Runs fully local",
    "Rust 核心": "Rust core",
    "4 种导出格式": "4 export formats",
    "无需账号": "No account needed",
    "当前设备": "This device",
    "基于控件外框定位": "Sized from real control bounds",
    "快速滚动归并为一步": "Rapid scrolls merge into one step",
    "预览版": "Preview",
    "Beta 版": "Beta",
    "下载": "Download",
    "正常操作软件时安静记录点击、快捷键与滚动，自动圈出被点中的控件并生成说明文字。":
      "Quietly records clicks, shortcuts and scrolling while you work, highlighting the control you used and writing the description.",
    "Rust 纯本地操作，文档与截图留在本机，可导出 HTML、Markdown、Word 与 PDF。":
      "Rust 100% local: documents and screenshots stay on your machine. Export to HTML, Markdown, Word or PDF.",
    "下载 · x64 安装包": "Download · x64 installer",
    "下载 · 选择版本": "Download · choose version",
    "安装包": "Installer",
    "便携版": "Portable",
    "推荐": "Recommended",
    "本机": "This device",
    "免安装": "No install",
    "Beta 版 · DMG · Universal": "Beta · DMG · Universal",
    "免安装 · 直接运行": "Portable · no install",
    "Windows 便携版": "Windows portable",
    "Beta 版 · release 签名": "Beta · release-signed",
    "下载 · release 签名": "Download · release-signed",
    "Release 说明": "Release notes",
    "更新日志": "Changelog",
    "README · macOS 源码构建": "README · build for macOS",
    "看看它长什么样": "See it in action",
    "开始录制后主窗口安静收起，只保留置顶悬浮窗（状态 + 停止）。停止后回到编辑器：自动圈选控件、合并连续滚动，并生成标题与说明。":
      "Start recording and the main window tucks away, leaving only a floating status/stop bar. When you stop, you are back in the editor: controls are highlighted automatically, rapid scrolls merge into one step, and titles and descriptions are generated.",
    "如何导出月度报表 — StepLens": "How to export monthly reports — StepLens",
    "如何导出月度报表": "How to export monthly reports",
    "4 步": "4 steps",
    "1 点击「导出」": "1 Click “Export”",
    "2 选择报表周期": "2 Choose report period",
    "3 按下 Ctrl+S": "3 Press Ctrl+S",
    "4 滚动页面": "4 Scroll the page",
    "在右上角工具栏找到导出按钮。": "Find the Export button in the top-right toolbar.",
    "在弹窗中选择本月报表。": "Choose this month's report in the dialog.",
    "使用快捷键保存当前文档。": "Save the current document with a shortcut.",
    "向下滚动查看其余内容。": "Scroll down to see the rest of the content.",
    "自动圈选 · 纯本地操作": "Auto highlight · Fully local",
    "标注来自控件外框；文档与截图保存在本机，不经过云端。":
      "Highlights come from control bounds; documents and screenshots stay on this device.",
    "步骤 1": "Step 1",
    "点击「导出」": "Click “Export”",
    "框选": "Box",
    "打码": "Redact",
    "文字": "Text",
    "导出": "Export",
    "月度报表": "Monthly report",
    "注意这里": "Look here",
    "步骤标题": "Step title",
    "说明文字": "Description",
    "分步文档助手": "Step-by-step docs",
    "录制你的操作，": "Record your actions,",
    "自动成文": "we write the guide",
    "边操作边截图，自动圈选并生成步骤。":
      "Captures as you work, highlights controls and turns them into steps.",
    "手动录制": "Manual recording",
    "自己操作，边录边截图": "Work as usual, we capture",
    "4 步 · Numbers · 刚刚": "4 steps · Numbers · just now",
    "文档": "Docs",
    "产品文档": "Product docs",
    "设置": "Settings",
    "点击左侧步骤，切换查看每一步在编辑器里的状态":
      "Click a step on the left to preview it in the editor",
    "快，而且每一步都清晰": "Fast, and clear at every step",
    "从录屏到成稿，少一点等待、多一点清晰；每一步都有迹可循，文档与截图始终留在本机。":
      "From screen to guide with less waiting and more clarity—every step is traceable, and your documents and screenshots stay on your device.",
    "自动圈选": "Auto highlight",
    "点到哪里，就圈到哪里": "Highlight exactly what you click",
    "点击、双击、右键、快捷键与滚动都会被记录；圈选来自系统无障碍树 / UI Automation 的控件外框，圆心落在被点中的控件上。 遇到容器级控件会退回固定小圆，编辑器里可用滑杆调整大小。":
      "Clicks, double-clicks, right-clicks, shortcuts and scrolling are all captured. Highlights use the control bounds from the accessibility tree / UI Automation, centered on the clicked control. Oversized container controls fall back to a small fixed circle, adjustable with a slider in the editor.",
    "自动椭圆": "Auto ellipse",
    "可调大小": "Resizable",
    "圆形 / 方形": "Circle / square",
    "连续滚动合并": "Coalesced scrolling",
    "多格式导出": "Multi-format export",
    "一份内容，四种交付": "One story, four formats",
    "同一份步骤、说明与叠加标注，可导出 HTML 分享页、Markdown、Word（.docx）或 PDF；截图上的圈选、打码与文字会一并合成， 截图同时复制到所选目录的":
      "The same steps, descriptions and overlays export to an HTML page, Markdown, Word (.docx) or PDF; highlights, redactions and text are baked into the screenshots, and screenshots are copied to the",
    "文件夹。": "folder in your chosen directory.",
    "编辑与标注": "Editing & markup",
    "该强调的强调，该隐藏的隐藏": "Emphasize what matters, hide what doesn't",
    "手动框选、打码遮挡、可拖动文字标注，修改后自动保存；步骤可拖拽排序、隐藏或删除，隐藏的步骤不会出现在导出里。":
      "Manual boxes, redactions and draggable text callouts save automatically. Drag to reorder steps, hide or delete them—hidden steps never appear in exports.",
    "框选标注": "Box callout",
    "打码遮挡": "Redact",
    "文字标注": "Text callout",
    "清除标注": "Clear marks",
    "AI 文案": "AI copy",
    "标题与说明，也可以交给 AI": "Let AI polish titles and descriptions",
    "支持可配置的 OpenAI 兼容接口（默认 DeepSeek）：可「优化全文」覆盖文档标题与全部文案，或「在原基础上优化」保留原意润色； 未启用或调用失败时回退本地规则文案，不中断。":
      "Works with any configurable OpenAI-compatible API (DeepSeek by default). Choose “Rewrite all” to replace the document title and every description, or “Refine” to polish while keeping the original meaning. If disabled or the request fails, it falls back to local rule-based copy without interrupting you.",
    "纯本地操作": "Fully local",
    "你的操作，只留在你的电脑": "Your work stays on your machine",
    "文档就是本地的一个文件夹：": "A document is just a local folder: ",
    "加": "plus",
    "截图目录。Rust 共享核心，录制、脱敏、编排与导出都在本机完成，整个目录可以直接迁移；只有你主动启用 AI 文案时才会请求所配置的接口。":
      "screenshots. The shared Rust core handles recording, redaction, editing and export locally, and the whole folder is portable. Only when you enable AI copy does it call the configured endpoint.",
    "0 云端": "0 cloud",
    "默认无需联网": "Offline by default",
    "轻量低内存": "Lightweight",
    "桌面 + 移动": "Desktop + mobile",
    "录完在电脑，查看在手机": "Record on desktop, review on mobile",
    "Android Beta 版支持无障碍屏幕录制并自动生成步骤与截图，可浏览、编辑与快速发送文档； 支持无障碍、Shizuku、Root、悬浮窗四项权限的真实状态检测与首次启动引导，导出界面当前为演示。":
      "The Android Beta records clicks with Accessibility and MediaProjection to generate steps and screenshots automatically, and lets you browse, edit and share documents. It includes real status checks and first-launch guidance for Accessibility, Shizuku, Root and Overlay permissions; export is currently a UI demo.",
    "无障碍服务": "Accessibility",
    "悬浮窗": "Overlay",
    "AI 自动生成 · Windows 预览": "AI auto-generate · Windows preview",
    "描述需求，自动完成并成文": "Describe the tutorial, let it run and write",
    "在首页切到「AI 自动生成」，描述教程需求，由 LLM 规划受约束的操作计划；确认后在 Windows 上真实执行并逐步截图成文。 下载、启动程序等高风险动作会标注，需要先配置 AI Key；macOS 暂不支持自动执行。":
      "Switch to AI Generate on the home screen and describe the tutorial. The LLM plans a constrained action sequence; after you confirm, it actually runs on Windows and captures each step into a document. Risky actions like downloads or launching apps are flagged. Requires an AI key; not supported on macOS yet.",
    "规划 → 确认 → 执行": "Plan → Confirm → Run",
    "高风险标注": "Risky actions flagged",
    "需 API Key": "API key required",
    "使用流程": "Workflow",
    "录制、编辑、导出": "Record, edit, export",
    "点击「开始录制」后主窗口收起，悬浮窗显示录制状态与停止按钮；停止后回到编辑器调整标题、说明与标注，选好格式一键导出。":
      "Press Start recording and the main window tucks away; a floating bar shows status and Stop. After stopping, adjust titles, descriptions and callouts in the editor, then pick a format and export.",
    "开始录制，正常操作": "Start recording and work normally",
    "回到编辑器打磨细节": "Polish details in the editor",
    "选择格式，一键导出": "Pick a format and export",
    "现在，就把操作变成文档": "Turn your actions into docs now",
    "1.0.0-beta.2 Beta 版 · 0.1.0–0.9.0 为测试版 · 1.0.0-preview.N 为预览版":
      "1.0.0-beta.2 Beta · 0.1.0–0.9.0 were test builds · 1.0.0-preview.N were previews",
    "查看完整 Release 说明": "View full release notes",
    "GitHub 源码与 README": "GitHub source & README",
    "© 2026 StepLens · 纯本地操作": "© 2026 StepLens · Fully local",
    "1.0.0-beta.2 Beta 版": "1.0.0-beta.2 Beta",
    "在真实操作中，自动产出图文并茂的分步文档。":
      "Turn real work into clear, illustrated step-by-step guides.",
    "产品": "Product",
    "资源": "Resources",
    "项目": "Project",
    "功能特性": "Features",
    "Windows 安装包": "Windows installer",
    "GitHub 仓库": "GitHub repository",
    "Release 说明": "Release notes",
    "更新日志": "Changelog",
    "README 文档": "README",
    "源码与 Issue": "Source & issues",
    "全部 Releases": "All releases",
    "macOS 源码构建": "Build for macOS",
    "回到顶部": "Back to top",
    "免费": "Free",
    "安装版与免安装便携版": "Installer and portable builds",
    "应用内自动检查更新与安装": "In-app update checks and automatic install",
    "全部功能本地运行，纯本地操作": "Every feature runs locally, fully local",
    "录制、自动圈选、悬浮球与屏幕标注": "Recording, auto-highlight, floating ball and screen annotation",
    "多选、选中文字、缩放等操作识别增强": "Richer action capture: multi-select, text selection, zoom and more",
    "AI 文案、AI 自动生成与内置浏览器": "AI copy, AI auto-generate and built-in browser",
    "HTML / Markdown / Word / PDF 导出": "Export to HTML / Markdown / Word / PDF",
    "或下载便携版（免安装）": "Or get the portable build (no install)",
    "macOS 13+ · Apple Silicon / Intel": "macOS 13+ · Apple Silicon / Intel",
    "DMG · Universal Beta 版": "DMG · Universal Beta",
    "录制 → 自动圈选 → 编辑 → 导出": "Record → auto-highlight → edit → export",
    "纯本地操作，文档与截图留在本机": "Fully local: documents and screenshots stay on your device",
    "录制、悬浮球、屏幕标注与操作识别增强": "Recording, floating ball, screen annotation and richer action capture",
    "AI 文案与多格式导出": "AI copy and multi-format export",
    "AI 自动生成暂不支持 macOS": "AI auto-generate is not available on macOS yet",
    "下载 macOS": "Download macOS",
    "Beta 版 · 1.0.0-beta.2": "Beta · 1.0.0-beta.2",
    "Android Beta 版 · release 签名": "Android Beta · release-signed",
    "Android 7.0+ · release 签名": "Android 7.0+ · release-signed",
    "APK · 移动端 Beta": "APK · mobile Beta",
    "APK · 1.0.0-beta.2": "APK · 1.0.0-beta.2",
    "浏览、编辑示例文档": "Browse and edit sample documents",
    "体验导出界面": "Try the export flow",
    "无障碍 / Shizuku / Root / 悬浮窗检测": "Accessibility / Shizuku / Root / overlay checks",
    "首次启动权限引导": "First-launch permission guide",
    "屏幕录制并自动生成步骤与圈选": "Screen recording with auto-generated steps and highlights",
    "浏览、编辑与快速发送文档": "Browse, edit and share documents",
    "Shizuku 授权与首次启动权限引导": "Shizuku permission and first-launch guidance",
    "导出界面演示（真实文件导出接入中）": "Export flow demo (real file export coming soon)",
    "权限设置与后台录制": "Permissions & background recording",
    "无障碍服务、悬浮窗、后台录制": "Accessibility, overlay, background recording",
    "下载 Windows": "Download Windows",
    "下载 Android APK": "Download Android APK",
    "两种新方式，也能生成 StepLens 教程": "Two more ways to create StepLens tutorials",
    "除了桌面端录制，还可以用 Agent Skill 在任意电脑制作教程，或用浏览器扩展更方便地录制网页操作。":
      "Besides desktop recording, use the Agent Skill to create tutorials on any computer, or the browser extension to record web operations more easily.",
    "Agent Skill": "Agent Skill",
    "Chrome / Edge": "Chrome / Edge",
    "在另一台电脑上，让 Agent 制作教程": "Let an agent create tutorials on another computer",
    "下载安装 StepLens 教程制作 Skill 后，只要目标电脑有 Python 3，Agent 就能采集步骤与截图并生成 StepLens 兼容项目、HTML 与 Markdown 教程；不安装 StepLens 也能直接产出可分享的文档。":
      "Install the StepLens tutorial Skill and any computer with Python 3 can let an agent capture steps and screenshots and generate a StepLens-compatible project, HTML and Markdown tutorials—no StepLens install required to produce shareable docs.",
    "安装方法：解压后将 steplens-tutorial 文件夹复制到 ~/.claude/skills/（Windows 为 %USERPROFILE%\\.claude\\skills\\），或放到项目的 .claude/skills/ 目录。":
      "Install: unzip, then copy the steplens-tutorial folder into ~/.claude/skills/ (Windows: %USERPROFILE%\\.claude\\skills\\) or your project's .claude/skills/ directory.",
    "下载 Skill (.zip)": "Download Skill (.zip)",
    "查看使用文档": "View docs",
    "浏览器扩展": "Browser extension",
    "网页操作，录完直接成教程": "Record web operations straight into a tutorial",
    "Chrome / Edge 扩展自动记录网页点击、输入、滚动与页面跳转并逐步截图；导出的教程包同时包含 HTML、Markdown 和可直接放入 StepLens 桌面端的项目文件。":
      "The Chrome / Edge extension records web clicks, typing, scrolling and navigation with screenshots. The exported package includes HTML, Markdown and project files ready for the StepLens desktop app.",
    "加载方法：解压后在 chrome://extensions 或 edge://extensions 开启「开发者模式」，点击「加载已解压的扩展程序」并选择 steplens-browser-extension 目录。":
      "Load: unzip, open chrome://extensions or edge://extensions, enable Developer mode, click “Load unpacked” and select the steplens-browser-extension folder.",
    "下载浏览器扩展 (.zip)": "Download browser extension (.zip)",
    "Agent Skill 下载": "Agent Skill download",
    "浏览器扩展下载": "Browser extension download",
    "扩展与工具": "Extensions & tools",
    "把 StepLens 接入你的 Agent 与浏览器": "Connect StepLens to your agent and browser",
    "把指令发给 Agent，自动安装并开始制作教程": "Send the command to your agent to auto-install and start creating tutorials",
    "复制指令即安装": "Copy to install",
    "Python 3 标准库": "Python 3 stdlib",
    "StepLens 兼容项目": "StepLens-compatible project",
    "HTML / Markdown": "HTML / Markdown",
    "复制下方指令，发送给 Agent 即可自动安装": "Copy the command below and send it to your agent to install automatically",
    "复制安装指令": "Copy install command",
    "请安装 StepLens 教程制作 Skill： 1. 下载 https://lyq.homes/downloads/steplens-skill.zip 2. 解压并把 steplens-tutorial 文件夹复制到 ~/.claude/skills/（Windows 为 %USERPROFILE%\\.claude\\skills\\；或当前项目的 .claude/skills/） 3. 确认 steplens-tutorial/SKILL.md 存在并可读取，然后告诉我安装完成": "Please install the StepLens tutorial Skill:\n1. Download https://lyq.homes/downloads/steplens-skill.zip\n2. Unzip and copy the steplens-tutorial folder into ~/.claude/skills/ (on Windows: %USERPROFILE%\\.claude\\skills\\; or the current project's .claude/skills/)\n3. Confirm steplens-tutorial/SKILL.md exists and is readable, then tell me the installation is complete",
    "复制后直接粘贴给 Claude Code 或其他支持 SKILL.md 的 Agent，它会自动下载、解压并安装到 skills 目录。": "Paste it to Claude Code or any agent that supports SKILL.md; it will download, unzip and install into the skills folder automatically.",
    "查看 Skill 文档 →": "View Skill docs →",
    "适用于 Chrome / Edge 的 Manifest V3 扩展：打开要演示的网页后点一下开始，正常点击、输入、滚动或跳转都会被自动记录并截图；停止后即可编辑步骤并导出教程包。": "A Manifest V3 extension for Chrome / Edge: open the page to demonstrate, click start, and normal clicks, typing, scrolling or navigation are recorded with screenshots. Stop to edit steps and export a tutorial package.",
    "点击 / 输入 / 滚动 / 跳转": "Click / type / scroll / navigate",
    "逐步截图与高亮": "Step screenshots & highlights",
    "弹窗编辑步骤": "Edit steps in popup",
    "本机存储不上传": "Stored locally, never uploaded",
    "安装步骤": "Installation",
    "下载并解压": "Download and unzip",
    "打开": "Open",
    "或": "or",
    "开启右上角「开发者模式」，点击「加载已解压的扩展程序」，选择": "Turn on Developer mode in the top-right corner, click “Load unpacked”, and select",
    "文件夹": "folder",
    "把 StepLens 图标固定到浏览器工具栏": "Pin the StepLens icon to the browser toolbar",
    "打开要录制的网页，点击工具栏中的 StepLens 扩展图标": "Open the page to record and click the StepLens extension icon in the toolbar",
    "填写教程标题并点击「开始录制」，正常操作网页": "Enter a tutorial title, click Start recording and use the page normally",
    "回到弹窗点击「停止录制」，修改标题、说明或删除步骤": "Return to the popup, click Stop recording, then edit titles, descriptions or delete steps",
    "点击「导出教程包 (.zip)」，获得 HTML、Markdown、": "Click Export tutorial package (.zip) to get HTML, Markdown,",
    "与 StepLens 兼容项目": "and a StepLens-compatible project",
    "在 StepLens 中继续编辑：": "Continue editing in StepLens:",
    "解压教程包，把": "Unzip the package and copy",
    "文件夹复制到桌面端项目目录（Windows": "into the desktop projects folder (Windows",
    "，macOS": ", macOS",
    "），重新打开 StepLens 即可继续编辑、打码与导出 Word / PDF。": ") and reopen StepLens to edit, redact and export Word / PDF.",
    "查看扩展文档 →": "View extension docs →",
    "从录屏到成稿，再到快速发布准备；每一步都有迹可循，文档与截图始终留在本机。": "From screen capture to polished docs and quick publishing prep—every step is traceable, and documents and screenshots stay on your device.",
    "插件生成的发布包也只保存在本机，不保存平台 Cookie / AppSecret，不自动登录或发布。": "Publish packages produced by plugins also stay on your device: no platform cookies or AppSecrets are stored, and no login or publishing is automated.",
    "AI 自动生成 · Windows 安装版": "AI auto-generate · Windows installer",
    "在安装版首页切到「AI 自动生成」，描述教程需求，由 LLM 规划受约束的操作计划；确认后在 Windows 上真实执行并逐步截图成文。 下载、启动程序等高风险动作会标注，需要先配置 AI Key；便携版不包含 AI 自动操控，macOS 暂不支持自动执行。": "Switch to AI Generate on the installer build's home screen and describe the tutorial. The LLM plans a constrained action sequence; after you confirm, it actually runs on Windows and captures each step into a document. Risky actions like downloads or launching apps are flagged. Requires an AI key; the portable build does not include AI auto-control, and macOS is not supported yet.",
    "仅安装版提供": "Installer build only",
    "插件与快速发布": "Plugins & quick publishing",
    "录完教程，一键准备发布宣传": "Turn a finished tutorial into publish-ready content",
    "首页侧栏「插件」提供 CSDN、微信公众号、知乎、掘金与 PDF / 演示大纲插件：选择文档即可预览并生成发布包与 shots/ 截图；勾选确认后一键复制正文并打开平台编辑器（公众号打开本地 HTML 预览），由你登录、上传截图并手动确认发布。": "The Plugins area in the sidebar includes CSDN, WeChat Official Accounts, Zhihu, Juejin, PDF and slide outline plugins. Pick a document to preview and generate a publish package with shots/ screenshots; after confirming, one click copies the content and opens the platform editor (or opens a local HTML preview for WeChat). You log in, upload screenshots and confirm publishing manually.",
    "选择文档，预览发布包": "Choose a document and preview the package",
    "勾选确认，一键复制 / 打开预览": "Confirm, then copy / open preview in one click",
    "登录平台上传截图并确认发布": "Log in, upload screenshots and confirm publish",
    "复制指令给 Agent，自动安装并制作教程": "Send a command to your agent to install and create tutorials",
    "把官网提供的安装指令发给 Claude Code 或其他支持 SKILL.md 的 Agent，自动下载 steplens-skill.zip 并安装到 skills 目录。目标电脑只需 Python 3，即使不安装 StepLens 也能采集步骤与截图，生成 StepLens 兼容项目、HTML 与 Markdown 教程。": "Send the install command from this website to Claude Code or any agent that supports SKILL.md; it downloads steplens-skill.zip and installs it into the skills folder automatically. The target machine only needs Python 3 and can capture steps and screenshots—and generate a StepLens-compatible project, HTML and Markdown tutorials—without StepLens installed.",
    "适用于 Chrome / Edge 的 Manifest V3 扩展：打开网页点击开始录制，正常点击、输入、滚动、快捷键与页面跳转都会被记录并逐步截图；在弹窗中编辑标题、说明或删除步骤，导出教程包（HTML、Markdown、shots/ 与 StepLens 兼容项目），也可放入桌面端继续编辑。步骤与截图仅保存在本机浏览器。": "A Manifest V3 extension for Chrome / Edge: open a web page and click start recording; clicks, typing, scrolling, shortcuts and navigation are captured with screenshots. Edit titles, descriptions or delete steps in the popup, then export a tutorial package (HTML, Markdown, shots/ and a StepLens-compatible project) or open it in the desktop app to keep editing. Steps and screenshots stay only in your local browser.",
    "桌面端 UI": "Desktop UI",
    "Android 端 UI": "Android UI",
    "在展示区滚动鼠标滚轮切换": "Scroll over the showcase to switch",
    "在展示区滚动鼠标滚轮切换界面；桌面端可点击左侧步骤查看状态": "Scroll over the showcase to switch UI views; on desktop, click a step on the left to preview it",
    "本地预览": "Local preview",
    "Android 端支持屏幕录制、浏览与编辑文档；桌面端录制后也可在手机上查看。": "The Android app supports screen recording, browsing and editing documents; tutorials recorded on desktop can also be viewed on your phone.",
    "边操作边截图": "Capture as you operate",
    "AI 自动生成": "AI auto-generate",
    "描述需求成文": "Describe and generate",
    "描述要录制的操作，或输入文档标题…": "Describe the operation to record, or enter a document title…",
    "留空将使用默认标题": "Leave blank to use the default title",
    "+ 新建文档": "+ New document",
    "新建客户并填写资料": "Create a customer and fill in details",
    "配置系统通知": "Configure system notifications",
    "最近文档": "Recent documents",
    "1 个": "1",
    "权限": "Permissions",
    "Android 端": "Android",
    "移动端原生触控界面": "Native touch UI for mobile",
    "单列布局与底部导航，适配 Android 无障碍屏幕录制与 MediaProjection 截图：在手机上新建文档并授权后即可录制，也可查看桌面端同步的文档。": "Single-column layout and bottom navigation, built for Android Accessibility screen recording and MediaProjection screenshots: create a document on your phone, grant permissions and record, or review documents synced from desktop.",
    "手动录制与 AI 自动生成预览模式切换": "Switch between manual recording and AI auto-generate preview",
    "最近文档卡片：步骤数、应用名与时间": "Recent document cards: step count, app name and time",
    "无障碍 / Shizuku / Root / 悬浮窗权限引导": "Accessibility / Shizuku / Root / overlay permission guidance",
    "无障碍录制": "Accessibility recording",
    "文档浏览与编辑": "Browse and edit documents",
    "快速分享": "Quick share",
    "浅色 / 深色主题": "Light / dark theme",
    "悬停展示区可在左侧切换桌面端 / Android 端界面；桌面端可点击步骤查看状态": "Hover over the showcase to switch between Desktop UI and Android UI on the left; on desktop, click a step to preview it",
    "安静记录点击、快捷键与滚动，自动圈选控件并生成可导出的图文步骤。纯本地，支持 HTML、Markdown、Word 与 PDF。": "Quietly record clicks, shortcuts and scrolling, highlight controls automatically and turn them into exportable illustrated steps. Fully local, with HTML, Markdown, Word and PDF export.",
    "开始录制后主窗口收起并显示悬浮条；停止后回到编辑器自动圈选、合并滚动并生成说明。": "Starting recording tucks the main window away and shows a floating bar; stopping returns to the editor with automatic highlights, merged scrolling and generated descriptions.",
    "移动端触控界面": "Touch UI for mobile",
    "单列布局与底部导航，支持无障碍屏幕录制、文档浏览与编辑。": "Single-column layout and bottom navigation, with Accessibility screen recording, document browsing and editing.",
    "文档编辑": "Document editing",
    "悬停展示区可在左侧切换桌面端 / Android 端界面": "Hover over the showcase to switch between Desktop UI and Android UI on the left",
    "从录制、编辑到发布准备，核心功能一页看清。": "From recording and editing to publish prep—the core features at a glance.",
    "自动圈选与识别": "Auto highlight & recognition",
    "记录点击、输入、滚动与快捷键，自动圈选控件，并识别多选、选中文字、缩放与拖动。": "Records clicks, typing, scrolling and shortcuts, highlights controls automatically, and recognizes multi-select, text selection, zoom and drag.",
    "多选与选字": "Multi-select & text selection",
    "编辑与导出": "Edit & export",
    "改文案、打码，一次导出": "Edit copy, redact and export once",
    "编辑器可调整标题说明、框选打码与文字标注；导出 HTML、Markdown、Word 或 PDF，隐藏步骤不会出现。": "Adjust titles and descriptions, box callouts, redactions and text marks in the editor; export to HTML, Markdown, Word or PDF. Hidden steps are excluded.",
    "框选 / 打码 / 文字": "Box / redact / text",
    "插件与扩展": "Plugins & extensions",
    "从教程到发布，一条链路": "From tutorial to publish in one flow",
    "内置 CSDN、微信公众号、知乎、掘金与 PDF / 演示大纲插件，一键准备发布包并打开编辑器；另提供 Agent Skill 与浏览器扩展。": "Built-in CSDN, WeChat Official Accounts, Zhihu, Juejin, PDF and slide outline plugins prepare a publish package and open the editor in one click; an Agent Skill and browser extension are also available.",
    "发布包 + 编辑器": "Publish package + editor",
    "不自动登录 / 发布": "No auto login / publish",
    "安装版 + 便携版通用": "Installer + portable",
    "本地优先 · 可选 AI": "Local first · optional AI",
    "数据留在本机，AI 按需启用": "Data stays local, AI is opt-in",
    "文档是本地文件夹（": "A document is a local folder (",
    "），默认无需联网；AI 文案按需调用，Windows 安装版支持 AI 自动生成，便携版不包含 AI 自动操控。": "), offline by default; AI copy is opt-in, AI auto-generate is available in the Windows installer build, and the portable build excludes AI auto-control.",
    "Rust 核心": "Rust core",
    "不保存平台凭据": "No platform credentials stored",
    "下载 StepLens": "Download StepLens",
    "1.0.0-beta.2 Beta 版 · 免费 · 纯本地操作": "1.0.0-beta.2 Beta · Free · Fully local",
    "安装版完整功能 · 便携版不含 AI 自动操控": "Full installer · portable excludes AI auto-control",
    "录制、自动圈选与操作识别": "Recording, auto highlight and action recognition",
    "多格式导出 HTML / Markdown / Word / PDF": "Export to HTML / Markdown / Word / PDF",
    "AI 文案；AI 自动生成仅安装版": "AI copy; AI auto-generate in installer only",
    "录制、编辑、标注与多格式导出": "Recording, editing, markup and multi-format export",
    "纯本地操作，目录可直接迁移": "Fully local; folders are portable",
    "AI 文案；暂不支持 AI 自动生成": "AI copy; AI auto-generate not supported yet",
    "无障碍屏幕录制并生成步骤": "Accessibility screen recording with generated steps",
    "权限检测与首次启动引导": "Permission checks and first-launch guidance",
    "Agent Skill 与浏览器扩展": "Agent Skill & browser extension",
    "在任意电脑用 Agent 制作教程，或在浏览器里直接录制网页操作。": "Create tutorials on any computer with an agent, or record web operations directly in your browser.",
    "复制安装指令发给 Agent 自动安装；目标电脑只需 Python 3，即可采集步骤并生成 StepLens 兼容项目、HTML 与 Markdown 教程。": "Send the install command to your agent to install automatically; the target machine only needs Python 3 to capture steps and generate a StepLens-compatible project, HTML and Markdown tutorials.",
    "粘贴给 Claude Code 或其他支持 SKILL.md 的 Agent，即会自动下载并安装到 skills 目录。": "Paste it to Claude Code or any agent that supports SKILL.md to download and install into the skills folder automatically.",
    "Chrome / Edge Manifest V3 扩展：记录网页点击、输入、滚动与跳转并逐步截图，弹窗编辑后导出教程包或放入 StepLens 继续编辑。": "Chrome / Edge Manifest V3 extension: records web clicks, typing, scrolling and navigation with screenshots; edit steps in the popup, then export a tutorial package or open it in StepLens.",
    "，开启「开发者模式」并点击「加载已解压的扩展程序」": ", enable Developer mode and click “Load unpacked”",
    "选择": "Select",
    "文件夹，固定 StepLens 图标到工具栏": "folder, then pin the StepLens icon to the toolbar",
    "打开网页，点击扩展图标填写标题并开始录制": "Open a web page, click the extension icon, enter a title and start recording",
    "正常操作网页，完成后回到弹窗停止录制并编辑步骤": "Use the page normally, then return to the popup to stop and edit steps",
    "导出教程包（HTML、Markdown、": "Export tutorial package (HTML, Markdown,",
    "与 StepLens 项目）": "and StepLens project)",
    "本机存储：": "Stored locally:",
    "导出包可解压查看，或把": "Unzip the package to view it, or copy",
    "放入桌面端继续编辑；步骤与截图不会上传。": "into the desktop app to keep editing; steps and screenshots are never uploaded.",
    "把真实操作变成清晰的分步文档。": "Turn real actions into clear step-by-step guides.",
    "描述需求，AI 自动生成教程": "Describe the tutorial, let AI generate",
    "输入要生成的教程需求，由产品自动完成并成文（预览版）。": "Enter your tutorial request and let StepLens complete it and write the guide (preview).",
    "输入要生成的教程，例如：生成一个 Java 环境配置教程…": "Describe the tutorial to generate, e.g. Set up a Java development environment…",
    "仅界面预览 · 不执行操控": "UI preview only · no automation",
    "✦ 生成教程": "✦ Generate tutorial",
    "生成一个 Java 环境配置教程": "Generate a Java environment setup tutorial",
    "外观、悬浮窗、快捷键与权限": "Appearance, overlay, shortcuts and permissions",
    "外观 / 主题": "Appearance / theme",
    "跟随系统": "Follow system",
    "录制时显示悬浮球": "Show floating ball while recording",
    "全局快捷键": "Global shortcuts",
    "开始 / 结束录制": "Start / stop recording",
    "权限设置": "Permissions",
    "无障碍 / Shizuku / 悬浮窗": "Accessibility / Shizuku / overlay",
    "单列布局与底部导航，可在手动录制 / AI 自动生成预览间切换，并查看设置页与建议词。": "Single-column layout and bottom navigation; switch between manual recording and AI auto-generate preview, and open settings or tap suggestions.",
    "已导出": "Exported",
    "全部文档": "All documents",
    "步骤列表": "Steps",
    "拖动可排序": "Drag to reorder",
    "开始录制": "Start recording",
    "AI 优化": "AI optimize",
    "选择报表周期": "Choose report period",
    "按下 Ctrl+S": "Press Ctrl+S",
    "滚动页面": "Scroll the page",
    "步骤详情": "Step details",
    "自动圈选大小": "Highlight size",
    "按截图宽度百分比；调整自动保存": "Percentage of screenshot width; saved automatically",
    "主窗口 > 工具栏": "Main window > Toolbar",
    "最近文档": "Recent documents",
    "1 个": "1 item",
    "本地演示": "Local demo",
    "边操作边截图": "Capture as you work",
    "描述需求成文": "Describe and generate",
    "AI 自动生成": "AI auto-generate",
    "新建文档": "New document",
    "生成教程": "Generate tutorial",
    "刚刚": "Just now",
    "新建客户并填写资料": "Create a customer and fill in details",
    "配置系统通知": "Configure system notifications",
    "录制你的操作，自动成文": "Record your actions, automatically written up",
    "Android 端支持屏幕录制、浏览与编辑文档；桌面端录制后也可在手机上查看。":
      "The Android app supports screen recording and browsing/editing documents; desktop recordings can also be viewed on your phone.",
    "描述要录制的操作，或输入文档标题…": "Describe the operation to record, or enter a document title…",
    "留空将使用默认标题": "Leave blank to use the default title",
    "外观、标注与权限": "Appearance, markup and permissions",
    "无障碍服务、Shizuku、Root、悬浮窗": "Accessibility service, Shizuku, Root, overlay",
    "启动引导": "Setup guide",
    "重新查看首次启动的权限引导": "Review the first-launch permission guide",
    "浅色、深色或跟随系统": "Light, dark or follow system",
    "自动圈选形状": "Auto highlight shape",
    "自动圈出控件时的默认外形": "Default shape for automatic control highlights",
    "关于": "About",
    "当前版本与项目支持": "Current version and project support",
    "配置保存在本机，主题与外观改动即时生效。":
      "Settings are stored locally; theme and appearance changes apply immediately.",
  };

  // 收集文本节点，保留原始中文以便来回切换。
  const textEntries = [];
  const EXCLUDE_SELECTOR =
    ".repo-stars, .sl-desk .step-index, .sl-desk .canvas-sub, .sl-desk .field input, .sl-desk .field textarea, .sl-desk .ov-text";
  if (pageRoot) {
    const walker = document.createTreeWalker(pageRoot, NodeFilter.SHOW_TEXT, null);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const raw = node.nodeValue || "";
      const key = raw.replace(/\s+/g, " ").trim();
      if (!key) continue;
      const parent = node.parentElement;
      if (parent && parent.closest(EXCLUDE_SELECTOR)) continue;
      const leading = raw.match(/^\s*/)[0];
      const trailing = raw.match(/\s*$/)[0];
      textEntries.push({ node, key, raw, leading, trailing });
    }
  }

  function applyText(lang) {
    textEntries.forEach(({ node, key, raw, leading, trailing }) => {
      if (lang === "en" && Object.prototype.hasOwnProperty.call(EN_TEXT, key)) {
        node.nodeValue = `${leading}${EN_TEXT[key]}${trailing}`;
      } else {
        node.nodeValue = raw;
      }
    });
  }

  /* ---------------- 主题切换 ---------------- */
  let currentTheme = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
  const themeToggle = document.getElementById("themeToggle");
  const themeMeta = document.querySelector('meta[name="theme-color"]');

  function updateThemeUi() {
    const ui = UI[currentLang];
    if (themeMeta) themeMeta.setAttribute("content", ui.themeColor);
    if (themeToggle) {
      themeToggle.title = ui.themeTitle;
      themeToggle.setAttribute("aria-label", currentTheme === "dark" ? ui.themeToLight : ui.themeToDark);
      themeToggle.setAttribute("aria-pressed", String(currentTheme === "dark"));
    }
  }

  function applyTheme(theme) {
    currentTheme = theme === "dark" ? "dark" : "light";
    document.documentElement.dataset.theme = currentTheme;
    const appearanceRoot = document.querySelector("#root [data-appearance]");
    const initialAppearance = (appearanceRoot && appearanceRoot.dataset.steplensAppearance) || "light";
    const appearance = currentTheme === "dark" ? "dark" : initialAppearance;
    if (appearanceRoot) appearanceRoot.dataset.appearance = appearance;
    // 参考站画布缓存调色板，仅在 <html> 的 data-theme-id 变化时重绘。
    document.documentElement.dataset.themeId = appearance;
    // StepLens 区块与参考站共用同一套 --palette-*，因此同步同一个 appearance。
    document.querySelectorAll("#steplens-content, .steplens-nav, .dl-modal").forEach((el) => {
      el.dataset.appearance = appearance;
    });
    safeSet(THEME_KEY, currentTheme);
    updateThemeUi();
  }

  const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
  let themeRevealToken = 0;
  let themeRevealBusy = false;

  function themeTransitionAllowed() {
    if (typeof document.startViewTransition !== "function") return false;
    if (window.matchMedia && window.matchMedia(REDUCED_MOTION_QUERY).matches) return false;
    return true;
  }

  function clearThemeReveal() {
    const root = document.documentElement;
    root.classList.remove("theme-revealing");
    root.style.removeProperty("--theme-reveal-x");
    root.style.removeProperty("--theme-reveal-y");
    root.style.removeProperty("--theme-reveal-radius");
    root.style.removeProperty("--theme-reveal-feather");
  }

  function toggleThemeWithReveal() {
    const next = currentTheme === "dark" ? "light" : "dark";
    if (!themeTransitionAllowed()) {
      clearThemeReveal();
      applyTheme(next);
      return;
    }
    // 过渡进行中忽略重复点击，避免打断视图过渡导致遮罩残留
    if (themeRevealBusy) return;

    const rect = themeToggle.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    // 羽化边：外扩一层柔和透明渐隐带，让新主题边缘柔滑过渡
    const feather = Math.min(Math.max(radius * 0.22, 48), 220);
    const root = document.documentElement;
    root.style.setProperty("--theme-reveal-x", `${x}px`);
    root.style.setProperty("--theme-reveal-y", `${y}px`);
    root.style.setProperty("--theme-reveal-radius", `${radius}px`);
    root.style.setProperty("--theme-reveal-feather", `${feather}px`);
    root.classList.add("theme-revealing");

    themeRevealBusy = true;
    const token = ++themeRevealToken;
    const transition = document.startViewTransition(() => applyTheme(next));
    const finish = () => {
      if (token !== themeRevealToken) return;
      themeRevealBusy = false;
      clearThemeReveal();
    };
    transition.finished.then(finish, finish);
  }

  if (themeToggle) {
    themeToggle.addEventListener("click", toggleThemeWithReveal);
  }

  /* ---------------- GitHub Star 数 ---------------- */
  const repoLink = document.getElementById("repoLink");
  const repoStars = document.getElementById("repoStars");
  const repoStarsCount = document.getElementById("repoStarsCount");
  let starState = { status: "loading", count: null };
  let starInFlight = false;
  let starRetryTimer = null;
  let starRetryCount = 0;

  const formatStars = (n) => {
    if (n >= 10000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k`;
    if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k`;
    return String(n);
  };

  function parseStarCount(raw) {
    if (typeof raw === "number") {
      return Number.isFinite(raw) && raw >= 0 ? Math.round(raw) : null;
    }
    if (typeof raw !== "string") return null;
    const match = raw.trim().match(/^([\d.]+)\s*([km])?$/i);
    if (!match) return null;
    const value = Number(match[1]);
    if (!Number.isFinite(value) || value < 0) return null;
    const suffix = (match[2] || "").toLowerCase();
    const multiplier = suffix === "k" ? 1000 : suffix === "m" ? 1000000 : 1;
    return Math.round(value * multiplier);
  }

  function readCachedStars() {
    try {
      const cached = JSON.parse(safeGet(STARS_KEY) || "null");
      if (
        cached &&
        typeof cached.count === "number" &&
        Number.isFinite(cached.count) &&
        cached.count >= 0 &&
        typeof cached.ts === "number" &&
        Number.isFinite(cached.ts)
      ) {
        return cached;
      }
    } catch (e) {
      /* ignore cache parse errors */
    }
    return null;
  }

  function updateRepoUi() {
    const ui = UI[currentLang];
    if (repoLink) {
      repoLink.title = REPO_URL;
      repoLink.setAttribute("aria-label", ui.repoLabel);
    }
    if (!repoStars || !repoStarsCount) return;
    repoStars.classList.remove("loading", "unavailable");
    if (starState.status === "ok") {
      repoStarsCount.textContent = formatStars(starState.count);
      repoStars.setAttribute("aria-busy", "false");
      repoStars.title = `${ui.starsAria}${starState.count}`;
      repoStars.setAttribute("aria-label", `${ui.starsAria}${starState.count}`);
    } else if (starState.status === "loading") {
      repoStarsCount.textContent = "…";
      repoStars.classList.add("loading");
      repoStars.setAttribute("aria-busy", "true");
      repoStars.title = ui.starsLoading;
      repoStars.setAttribute("aria-label", ui.starsLoading);
    } else {
      repoStarsCount.textContent = ui.starsFallback;
      repoStars.classList.add("unavailable");
      repoStars.setAttribute("aria-busy", "false");
      repoStars.title = ui.starsError;
      repoStars.setAttribute("aria-label", ui.starsUnavailable);
    }
  }

  // 多数据源并发请求：任一成功即采用，避免单一接口限流/超时导致徽标空白。
  const STAR_SOURCES = [
    {
      name: "github",
      url: `https://api.github.com/repos/${REPO}`,
      parse: (data) => parseStarCount(data && data.stargazers_count),
    },
    {
      name: "ungh",
      url: `https://ungh.cc/repos/${REPO}`,
      parse: (data) => parseStarCount(data && data.repo && data.repo.stars),
    },
    {
      name: "shields",
      url: `https://img.shields.io/github/stars/${REPO}.json`,
      parse: (data) => parseStarCount(data && (data.value != null ? data.value : data.message)),
    },
  ];

  function fetchStarsFromSource(source, controller) {
    return fetch(source.url, {
      headers: { Accept: "application/json" },
      signal: controller.signal,
      cache: "no-store",
    })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        const count = source.parse(data);
        if (count === null) throw new Error("invalid payload");
        return count;
      });
  }

  function scheduleStarRetry() {
    if (starRetryCount >= STARS_MAX_RETRIES) return;
    starRetryCount += 1;
    clearTimeout(starRetryTimer);
    starRetryTimer = setTimeout(loadStars, STARS_RETRY_DELAY * starRetryCount);
  }

  async function loadStars() {
    if (starInFlight) return;
    starInFlight = true;
    clearTimeout(starRetryTimer);
    starRetryTimer = null;

    const cached = readCachedStars();
    if (cached) {
      // 过期缓存也先展示，后台静默刷新；刷新失败时保留旧值，不退回占位符。
      starState = { status: "ok", count: cached.count };
      updateRepoUi();
      if (Date.now() - cached.ts < STARS_TTL) {
        starInFlight = false;
        return;
      }
    }

    const controllers = [];
    const timers = [];
    try {
      const count = await new Promise((resolve, reject) => {
        let pending = STAR_SOURCES.length;
        let settled = false;
        STAR_SOURCES.forEach((source) => {
          const controller = new AbortController();
          controllers.push(controller);
          const timer = setTimeout(() => controller.abort(), STARS_FETCH_TIMEOUT);
          timers.push(timer);
          fetchStarsFromSource(source, controller)
            .then((value) => {
              clearTimeout(timer);
              if (settled) return;
              settled = true;
              resolve(value);
            })
            .catch((err) => {
              clearTimeout(timer);
              pending -= 1;
              if (!settled && pending === 0) reject(err);
            });
        });
      });
      starRetryCount = 0;
      starState = { status: "ok", count };
      safeSet(STARS_KEY, JSON.stringify({ count, ts: Date.now() }));
    } catch (e) {
      if (cached) {
        starState = { status: "ok", count: cached.count };
      } else {
        starState = { status: "error", count: null };
      }
      scheduleStarRetry();
    } finally {
      timers.forEach(clearTimeout);
      controllers.forEach((controller) => controller.abort());
      updateRepoUi();
      starInFlight = false;
    }
  }

  /* ---------------- 语言切换 ---------------- */
  const langToggle = document.getElementById("langToggle");
  const langOpts = Array.from(document.querySelectorAll(".lang-opt"));
  const brandLink = nav.querySelector(".brand");
  const metaDesc = document.querySelector('meta[name="description"]');

  function applyLanguage(lang) {
    // 站点固定中文，忽略传入的 lang 参数。
    currentLang = "zh";
    document.documentElement.lang = "zh-CN";
    const ui = UI[currentLang];
    document.title = ui.title;
    if (metaDesc) metaDesc.setAttribute("content", ui.desc);
    if (brandLink) brandLink.setAttribute("aria-label", ui.brandAria);
    winDropdowns.forEach(({ btn, menu }) => {
      if (menu) menu.setAttribute("aria-label", ui.winMenuLabel);
      if (btn) btn.title = ui.winMenuLabel;
    });
    if (langToggle) {
      langToggle.setAttribute("aria-label", ui.switchLang);
      langToggle.title = ui.langTitle;
    }
    langOpts.forEach((el) => el.classList.toggle("on", el.dataset.lang === currentLang));
    applyText(currentLang);
    stageSwitchButtons.forEach((btn) => {
      const target = btn.getAttribute("data-stage-target");
      const label =
        target === "android"
          ? currentLang === "en"
            ? "Switch to Android UI"
            : "切换到 Android 端 UI"
          : currentLang === "en"
            ? "Switch to Desktop UI"
            : "切换到桌面端 UI";
      btn.setAttribute("aria-label", label);
      btn.title = label;
    });
    renderStep(currentStep);
    if (dlModal && !dlModal.hidden) renderDownloadModal();
    updateThemeUi();
    updateRepoUi();
  }

  // 隐藏所有中英文切换入口。
  if (langToggle) langToggle.style.display = "none";
  document.querySelectorAll(".lang-btn, .lang-opt").forEach((el) => {
    el.style.display = "none";
  });


  /* ---------------- 一键复制安装指令 ---------------- */
  function fallbackCopy(text) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "-9999px";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (e) {
      ok = false;
    }
    ta.remove();
    return ok;
  }

  const copyButtons = Array.from(document.querySelectorAll("[data-copy-target]"));
  const copyTimers = new WeakMap();
  copyButtons.forEach((btn) => {
    btn.addEventListener("click", async () => {
      const targetId = btn.getAttribute("data-copy-target");
      const target = targetId ? document.getElementById(targetId) : null;
      const text = target ? String(target.textContent || "").trim() : "";
      if (!text) return;
      let ok = false;
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(text);
          ok = true;
        }
      } catch (e) {
        ok = false;
      }
      if (!ok) ok = fallbackCopy(text);
      if (!ok) return;
      const label = btn.querySelector(".copy-btn-label") || btn;
      btn.classList.add("copied");
      const labelNode = label.firstChild;
      if (labelNode && labelNode.nodeType === Node.TEXT_NODE) {
        labelNode.nodeValue = currentLang === "en" ? "Copied!" : "已复制";
      } else {
        label.textContent = currentLang === "en" ? "Copied!" : "已复制";
      }
      const prevTimer = copyTimers.get(btn);
      if (prevTimer) clearTimeout(prevTimer);
      const timer = setTimeout(() => {
        btn.classList.remove("copied");
        applyText(currentLang);
      }, 1800);
      copyTimers.set(btn, timer);
    });
  });

  /* ---------------- 初始化 ---------------- */
  pageRoot.hidden = false;
  updateScrollBoundary();
  applyDetectedPlatform();
  renderStageView("desktop");
  renderAndroidMode("manual");
  renderAndroidTab("home");
  applyText(currentLang);
  renderStep(1);
  applyTheme(currentTheme);
  applyLanguage(currentLang);
  loadStars();
})();
