import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { api, type BrowserStatus } from "../api";
import Icon from "../components/Icon";
import Logo from "../components/Logo";
import InfoTip from "../components/InfoTip";

type Props = {
  toast: (t: string) => void;
  onClose: () => void;
  width: number;
  onWidthChange: (w: number) => void;
  /// 当前「切换内置浏览器」应用内快捷键的显示文本。
  shortcut?: string;
};

export const BROWSER_QUICK_LINKS: { label: string; desc: string; url: string }[] = [
  { label: "StepLens 官网", desc: "产品介绍、文档与下载", url: "https://lyq.homes/" },
  { label: "GitHub 仓库", desc: "源码、Issue 与 Release", url: "https://github.com/Be-a-Stone/steplens" },
  { label: "Bing", desc: "搜索资料与教程", url: "https://www.bing.com" },
  { label: "示例网站", desc: "example.com", url: "https://example.com" },
];

const IS_PREVIEW =
  typeof window !== "undefined" &&
  !!(window as unknown as { __STEPLENS_PREVIEW__?: boolean }).__STEPLENS_PREVIEW__;

/// 关闭面板后保留上次浏览的网址，重新打开时自动恢复。
let browserMemory = { url: "" };

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function normalizePreviewUrl(raw: string): string {
  const input = raw.trim();
  if (!input) return "";
  if (/^https?:\/\//i.test(input)) return input;
  if (input.includes(".") || input.startsWith("localhost")) return `https://${input}`;
  return `https://www.bing.com/search?q=${encodeURIComponent(input)}`;
}

type PreviewInfo = {
  letter: string;
  title: string;
  heading: string;
  desc: string;
  sections: { title: string; text: string }[];
};

function previewInfo(url: string): PreviewInfo {
  const host = hostOf(url);
  if (host.includes("lyq.homes")) {
    return {
      letter: "S",
      title: "StepLens 官网",
      heading: "在真实操作中，自动产出图文并茂的分步文档",
      desc: "StepLens 记录点击、快捷键与滚动，自动圈出被操作的控件并生成说明，可导出 HTML / Markdown / Word / PDF。",
      sections: [
        { title: "手动录制", text: "新建文档后点击开始录制，边操作边截图，自动圈选控件并生成步骤。" },
        { title: "编辑与导出", text: "改写标题说明、框选打码、文字标注，一键导出多种格式。" },
        { title: "本地优先", text: "文档保存在本机数据目录，可整目录迁移；AI 文案为可选项。" },
      ],
    };
  }
  if (host.includes("github.com")) {
    return {
      letter: "G",
      title: "GitHub · Be-a-Stone/steplens",
      heading: "Be-a-Stone / steplens",
      desc: "StepLens 开源仓库：查看更新日志、Release 资源与 Issue 反馈。",
      sections: [
        { title: "Releases", text: "下载最新 Windows 安装包与 SHA256SUMS.txt 校验清单。" },
        { title: "Issues", text: "反馈问题或建议新功能。" },
        { title: "README", text: "快速开始、技术栈与已知限制说明。" },
      ],
    };
  }
  if (host.includes("bing.com")) {
    return {
      letter: "B",
      title: "Bing 搜索",
      heading: "Bing 搜索",
      desc: `正在内置浏览器中搜索：${url.includes("q=") ? decodeURIComponent(url.split("q=")[1].split("&")[0].replace(/\+/g, " ")) : "网页内容"}`,
      sections: [
        { title: "搜索结果 1", text: "StepLens 官方文档与使用指南（模拟结果）" },
        { title: "搜索结果 2", text: "如何在 Windows 上快速制作图文教程（模拟结果）" },
        { title: "搜索结果 3", text: "StepLens Release 更新说明（模拟结果）" },
      ],
    };
  }
  if (host === "example.com") {
    return {
      letter: "E",
      title: "Example Domain",
      heading: "Example Domain",
      desc: "This domain is for use in illustrative examples in documents.",
      sections: [
        { title: "About", text: "example.com 可自由在示例与文档中引用。" },
        { title: "Learn more", text: "更多示例说明见 IANA 管理页面。" },
      ],
    };
  }
  return {
    letter: (host[0] || "W").toUpperCase(),
    title: host || url,
    heading: host || "新标签页",
    desc: "内置浏览器已在桌面端加载该网页；浏览器预览模式下显示模拟内容。",
    sections: [
      { title: "页面信息", text: `当前地址：${url}` },
      { title: "说明", text: "真实桌面端会在右侧面板内嵌 WebView 渲染网页内容。" },
    ],
  };
}

function GlobeGlyph({ size = 14 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.6 2.6 3.8 5.7 3.8 9s-1.2 6.4-3.8 9c-2.6-2.6-3.8-5.7-3.8-9S9.4 5.6 12 3z" />
    </svg>
  );
}

function PreviewPage({ url, title }: { url: string; title: string }) {
  const info = previewInfo(url);
  return (
    <div className="wb-browser-sim">
      <div className="wb-browser-sim-banner">
        <Icon name="info" size={13} />
        <span>浏览器预览模式：以下为模拟页面；真实桌面端将在此区域嵌入 WebView 加载网页。</span>
      </div>
      <div className="wb-browser-sim-page">
        <div className="wb-browser-sim-top">
          <span className="wb-browser-sim-favicon">{info.letter}</span>
          <div>
            <b>{title || info.title}</b>
            <small>{url}</small>
          </div>
        </div>
        <h2>{info.heading}</h2>
        <p className="wb-browser-sim-desc">{info.desc}</p>
        <div className="wb-browser-sim-sections">
          {info.sections.map((s, i) => (
            <div key={i} className="wb-browser-sim-card">
              <b>{s.title}</b>
              <p>{s.text}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/// 工作台右侧内置浏览器面板：头部与工具栏由 React 渲染，页面区域在桌面端由 Rust 子 Webview 覆盖。
export default function BrowserPanel({ toast, onClose, width, onWidthChange, shortcut }: Props) {
  const [url, setUrl] = useState("");
  const [input, setInput] = useState("");
  const [title, setTitle] = useState("");
  const [loading, setLoading] = useState(false);
  const [previewHistory, setPreviewHistory] = useState<string[]>([]);
  const [previewIndex, setPreviewIndex] = useState(-1);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const loadingTimer = useRef<number | null>(null);

  const syncBounds = useCallback(async () => {
    if (IS_PREVIEW) return;
    const el = viewportRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.width < 20 || r.height < 20) return;
    await api.browserSetBounds(r.left, r.top, r.width, r.height).catch(() => {});
  }, []);

  const applyPreviewUrl = useCallback((next: string) => {
    setUrl(next);
    setInput(next);
    setTitle(previewInfo(next).title);
    browserMemory.url = next;
  }, []);

  const navigate = useCallback(
    async (raw: string) => {
      const target = raw.trim();
      if (!target) return;
      if (IS_PREVIEW) {
        const normalized = normalizePreviewUrl(target);
        if (!normalized) return;
        const nextHistory = [...previewHistory.slice(0, previewIndex + 1), normalized];
        setPreviewHistory(nextHistory);
        setPreviewIndex(nextHistory.length - 1);
        applyPreviewUrl(normalized);
        setLoading(true);
        if (loadingTimer.current) window.clearTimeout(loadingTimer.current);
        loadingTimer.current = window.setTimeout(() => setLoading(false), 320);
        return;
      }
      try {
        setLoading(true);
        await syncBounds();
        const status = await api.browserNavigate(target);
        const nextUrl = status.url || target;
        setUrl(nextUrl);
        setInput(nextUrl);
        setTitle(status.title || "");
        setLoading(!!status.loading);
        browserMemory.url = nextUrl;
        await api.browserShow().catch(() => {});
      } catch (e) {
        setLoading(false);
        toast(`打开网页失败：${e}`);
      }
    },
    [applyPreviewUrl, previewHistory, previewIndex, syncBounds, toast],
  );

  // 挂载：同步视口位置并根据上次会话恢复页面；卸载：关闭子 Webview。
  useEffect(() => {
    if (IS_PREVIEW) return;
    void syncBounds();
    if (browserMemory.url) {
      void navigate(browserMemory.url);
    }
    return () => {
      if (loadingTimer.current) window.clearTimeout(loadingTimer.current);
      void api.browserClose().catch(() => {});
    };
    // 仅在挂载/卸载时执行；navigate 通过闭包读取挂载时的初始状态即可。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 视口尺寸变化（侧栏开关、底部面板、窗口缩放、面板宽度拖拽）时同步子 Webview 边界。
  useEffect(() => {
    if (IS_PREVIEW) return;
    const el = viewportRef.current;
    if (!el) return;
    let raf = 0;
    const schedule = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        void syncBounds();
      });
    };
    const ro = new ResizeObserver(schedule);
    ro.observe(el);
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("resize", schedule);
    };
  }, [syncBounds, width]);

  // 接收子 Webview 的地址 / 标题 / 加载状态变化。
  useEffect(() => {
    if (IS_PREVIEW) return;
    const un = listen<BrowserStatus>("sl://browser-state", (e) => {
      const s = e.payload;
      if (s.url) {
        setUrl(s.url);
        setInput(s.url);
        browserMemory.url = s.url;
      }
      setTitle(s.title || "");
      setLoading(!!s.loading);
    });
    return () => {
      un.then((f) => f()).catch(() => {});
    };
  }, []);

  useEffect(
    () => () => {
      if (loadingTimer.current) window.clearTimeout(loadingTimer.current);
    },
    [],
  );

  const goHome = () => {
    setUrl("");
    setInput("");
    setTitle("");
    setLoading(false);
    browserMemory.url = "";
    if (IS_PREVIEW) {
      setPreviewHistory([]);
      setPreviewIndex(-1);
    } else {
      void api.browserHide().catch(() => {});
    }
  };

  const goBack = () => {
    if (IS_PREVIEW) {
      if (previewIndex > 0) {
        const i = previewIndex - 1;
        setPreviewIndex(i);
        applyPreviewUrl(previewHistory[i]);
      }
      return;
    }
    void api.browserBack().catch((e) => toast(`后退失败：${e}`));
  };

  const goForward = () => {
    if (IS_PREVIEW) {
      if (previewIndex < previewHistory.length - 1) {
        const i = previewIndex + 1;
        setPreviewIndex(i);
        applyPreviewUrl(previewHistory[i]);
      }
      return;
    }
    void api.browserForward().catch((e) => toast(`前进失败：${e}`));
  };

  const reload = () => {
    if (!url) return;
    if (IS_PREVIEW) {
      setLoading(true);
      if (loadingTimer.current) window.clearTimeout(loadingTimer.current);
      loadingTimer.current = window.setTimeout(() => setLoading(false), 260);
      return;
    }
    void api.browserReload().catch((e) => toast(`刷新失败：${e}`));
  };

  const openExternal = () => {
    if (!url) return;
    void api.openExternal(url).catch((e) => toast(`打开系统浏览器失败：${e}`));
  };

  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = width;
    document.body.style.cursor = "col-resize";
    const onMove = (ev: PointerEvent) => {
      const maxW = Math.min(760, window.innerWidth * 0.46);
      const next = Math.max(300, Math.min(maxW, startW - (ev.clientX - startX)));
      onWidthChange(next);
    };
    const onUp = () => {
      document.body.style.cursor = "";
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const canGoBack = IS_PREVIEW ? previewIndex > 0 : !!url;
  const canGoForward = IS_PREVIEW ? previewIndex < previewHistory.length - 1 : !!url;

  return (
    <aside className="wb-browser-panel" style={{ width }} aria-label="内置浏览器面板">
      <div
        className="wb-browser-resizer"
        role="separator"
        aria-orientation="vertical"
        aria-label="调整内置浏览器面板宽度"
        title="拖动调整内置浏览器宽度"
        onPointerDown={startResize}
      />
      <div className="wb-browser-head">
        <button
          type="button"
          className="wb-browser-title"
          title="返回起始页"
          onClick={goHome}
        >
          <GlobeGlyph size={14} />
          <span>内置浏览器</span>
          {title && <em title={title}>{title}</em>}
        </button>
        <div className="wb-browser-head-actions">
          <button
            type="button"
            className="wb-icon-btn"
            title="在系统浏览器中打开"
            aria-label="在系统浏览器中打开"
            disabled={!url}
            onClick={openExternal}
          >
            <Icon name="share" size={13} />
          </button>
          <button
            type="button"
            className="wb-icon-btn"
            title="关闭内置浏览器面板"
            aria-label="关闭内置浏览器面板"
            onClick={onClose}
          >
            <Icon name="close" size={13} />
          </button>
        </div>
      </div>

      <form
        className="wb-browser-toolbar"
        onSubmit={(e) => {
          e.preventDefault();
          void navigate(input);
        }}
      >
        <button
          type="button"
          className="wb-browser-nav"
          title="后退"
          aria-label="后退"
          disabled={!canGoBack}
          onClick={goBack}
        >
          <Icon name="arrowLeft" size={14} />
        </button>
        <button
          type="button"
          className="wb-browser-nav"
          title="前进"
          aria-label="前进"
          disabled={!canGoForward}
          onClick={goForward}
        >
          <Icon name="arrowRight" size={14} />
        </button>
        <button
          type="button"
          className="wb-browser-nav"
          title="刷新"
          aria-label="刷新"
          disabled={!url}
          onClick={reload}
        >
          <Icon name="refresh" size={13} />
        </button>
        <div className="wb-browser-address">
          <GlobeGlyph size={12} />
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            placeholder="输入网址或搜索内容，回车前往"
            spellCheck={false}
            aria-label="内置浏览器地址栏"
          />
        </div>
        <button type="submit" className="wb-browser-go" title="前往">
          前往
        </button>
      </form>

      <div className="wb-browser-viewport" ref={viewportRef}>
        {loading && <div className="wb-browser-progress" aria-hidden="true" />}
        {!url ? (
          <div className="wb-browser-start">
            <div className="wb-browser-start-head">
              <span className="wb-browser-start-logo">
                <Logo size={28} />
              </span>
              <div>
                <b>内置浏览器</b>
                <InfoTip
                  label="内置浏览器使用说明"
                  content={
                    <>
                      <p>嵌入在工作台右侧面板中，不离开 StepLens 即可查阅资料与网页。</p>
                      <p>
                        <b>打开 / 关闭面板</b>：标题栏右侧地球按钮、状态栏「内置浏览器」、命令面板（命令「打开 / 关闭内置浏览器」）
                        {shortcut ? (
                          <>
                            ，或快捷键 <kbd>{shortcut}</kbd>
                          </>
                        ) : null}
                        ；面板右上角 × 关闭，再次打开会恢复上次访问的页面。
                      </p>
                      <p>
                        <b>提示</b>：
                        {IS_PREVIEW
                          ? "当前为浏览器预览模式，网页区域以模拟页面展示；桌面端会在该区域嵌入系统 WebView 加载真实网页。"
                          : "网页在内嵌 WebView 中加载，地址栏可输入网址或搜索词，支持后退、前进、刷新与在系统浏览器中打开。"}
                      </p>
                    </>
                  }
                />
              </div>
            </div>
            <div className="wb-browser-start-search">
              <GlobeGlyph size={14} />
              <span>在上方地址栏输入网址或搜索关键词，按 Enter 前往</span>
            </div>
            <div className="wb-browser-quick">
              {BROWSER_QUICK_LINKS.map((l) => (
                <button
                  key={l.url}
                  type="button"
                  className="wb-browser-quick-item"
                  onClick={() => void navigate(l.url)}
                >
                  <span className="wb-browser-quick-icon">{hostOf(l.url)[0]?.toUpperCase() ?? "W"}</span>
                  <span className="wb-browser-quick-main">
                    <b>{l.label}</b>
                    <small>{l.desc}</small>
                  </span>
                  <em>{hostOf(l.url)}</em>
                </button>
              ))}
            </div>
          </div>
        ) : IS_PREVIEW ? (
          <PreviewPage url={url} title={title} />
        ) : (
          <div className="wb-browser-native-hint">
            <Icon name="monitor" size={18} />
            <span>正在内嵌浏览器中加载 {hostOf(url)}…</span>
          </div>
        )}
      </div>
    </aside>
  );
}
