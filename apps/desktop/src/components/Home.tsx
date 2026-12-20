import { useEffect, useState } from "react";
import {
  api,
  type AutoPlanPreview,
  type PermissionReport,
  type ProjectSummary,
} from "../api";
import SettingsPanel from "./SettingsPanel";
import SettingsNav from "./SettingsNav";
import {
  DEFAULT_SETTINGS_CATEGORY,
  type SettingsCategory,
} from "./settingsCategories";
import AppSidebar from "./AppSidebar";
import Composer, { type ComposerMode } from "./Composer";
import PluginPicker from "./PluginPicker";
import PluginRunner from "./PluginRunner";
import Icon from "./Icon";
import Logo from "./Logo";
import { relTime } from "../format";
import { buildProjectShareText } from "../share";
import type { PluginDef } from "../plugins";
import { useModalClose } from "../useModalClose";
import { AI_AUTOMATION_ENABLED } from "../edition";

type Props = {
  projects: ProjectSummary[];
  perms: PermissionReport | null;
  recordingId: string | null;
  onOpen: (id: string) => void;
  onCreate: (title?: string) => void;
  onDelete: (id: string) => void;
  onRecheck: () => void;
  toast: (t: string) => void;
  railCollapsed: boolean;
  onToggleRail: () => void;
  plugins: PluginDef[];
  onAddPlugin: (p: PluginDef) => void;
  onRemovePlugin: (id: string) => void;
  sidebarWidth: number;
  onSidebarWidthChange: (w: number) => void;
  /// 全局快捷键请求切换工作模式（例如新建 AI 文档快捷键）。
  modeRequest?: { mode: ComposerMode; id: number } | null;
  /// 重新打开首次引导页。
  onOpenOnboarding: () => void;
};

const ACTION_LABEL: Record<string, string> = {
  open_url: "打开网页",
  launch_app: "启动程序",
  wait: "等待",
  type_text: "输入文本",
  press_keys: "按键",
  click_element: "点击控件",
  set_value: "填写输入框",
  download: "下载文件",
};

/// 单项权限状态行：已授权显示绿色对勾，未授权显示「去开启」按钮。
function PermItem({
  label,
  granted,
  optional,
  onFix,
}: {
  label: string;
  granted: boolean;
  optional?: boolean;
  onFix: () => void;
}) {
  return (
    <div className={`perm-item ${granted ? "ok" : ""}`}>
      <span className="perm-dot">
        {granted ? <Icon name="check" size={13} /> : <span className="perm-ring" />}
      </span>
      <div className="perm-item-main">
        <span className="perm-label">{label}</span>
        {optional && <span className="perm-optional">可选 · 未开启不影响点击录制</span>}
      </div>
      <span className="spacer" />
      {granted ? (
        <span className="perm-state">
          <Icon name="check" size={13} /> 已开启
        </span>
      ) : (
        <button className="btn small" onClick={onFix}>
          去开启
        </button>
      )}
    </div>
  );
}

export default function Home({
  projects,
  perms,
  recordingId,
  onOpen,
  onCreate,
  onDelete,
  onRecheck,
  toast,
  railCollapsed,
  onToggleRail,
  plugins,
  onAddPlugin,
  onRemovePlugin,
  sidebarWidth,
  onSidebarWidthChange,
  modeRequest,
  onOpenOnboarding,
}: Props) {
  const [covers, setCovers] = useState<Record<string, string>>({});
  const [confirming, setConfirming] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsCategory, setSettingsCategory] =
    useState<SettingsCategory>(DEFAULT_SETTINGS_CATEGORY);
  const [showPerm, setShowPerm] = useState(false);
  const [showPlugins, setShowPlugins] = useState(false);
  const [activePlugin, setActivePlugin] = useState<PluginDef | null>(null);
  const [mode, setMode] = useState<ComposerMode>("manual");
  const [autoNotice, setAutoNotice] = useState<string | undefined>(undefined);
  const [autoBusy, setAutoBusy] = useState(false);
  const [autoPlanPreview, setAutoPlanPreview] = useState<AutoPlanPreview | null>(null);
  const autoModal = useModalClose(() => setAutoPlanPreview(null));
  // 「AI 自动生成处于测试阶段」提示：5 秒内不可关闭，可选择「下次不提示」并持久化到设置。
  const [aiTestNoticeOpen, setAiTestNoticeOpen] = useState(false);
  const [aiTestLockLeft, setAiTestLockLeft] = useState(5);
  const [aiTestDismissNext, setAiTestDismissNext] = useState(false);
  const [aiTestDismissedPref, setAiTestDismissedPref] = useState(false);
  const [aiTestPendingAutoText, setAiTestPendingAutoText] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .getSettings()
      .then((st) => {
        if (!cancelled) setAiTestDismissedPref(!!st.aiAutoTestDismissed);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!aiTestNoticeOpen) return;
    setAiTestLockLeft(5);
    const timer = window.setInterval(() => {
      setAiTestLockLeft((v) => {
        if (v <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return v - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [aiTestNoticeOpen]);

  const openAiTestNotice = () => {
    setAiTestDismissNext(false);
    setAiTestNoticeOpen(true);
  };

  const closeAiTestNotice = () => {
    if (aiTestLockLeft > 0) return;
    setAiTestNoticeOpen(false);
    if (aiTestDismissNext && !aiTestDismissedPref) {
      setAiTestDismissedPref(true);
      api
        .getSettings()
        .then((st) => api.saveSettings({ ...st, aiAutoTestDismissed: true }))
        .catch((e) => toast(`保存「下次不提示」失败：${e}`));
    }
    const pending = aiTestPendingAutoText;
    setAiTestPendingAutoText(null);
    if (pending !== null) {
      void handleAutoNow(pending);
    }
  };

  // 测试提示弹窗：5 秒锁定结束前拦截 Esc。
  useEffect(() => {
    if (!aiTestNoticeOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (aiTestLockLeft <= 0) closeAiTestNotice();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [aiTestNoticeOpen, aiTestLockLeft, aiTestDismissNext, aiTestDismissedPref]);

  // 全局快捷键触发：关闭设置并切换到请求的工作模式（新建 AI 文档快捷键）。
  useEffect(() => {
    if (!modeRequest || !AI_AUTOMATION_ENABLED) return;
    setShowSettings(false);
    setMode(modeRequest.mode);
    if (modeRequest.mode === "auto" && !aiTestDismissedPref) {
      openAiTestNotice();
    }
    requestAnimationFrame(() => {
      const scroller = document.querySelector(".home-main-scroll");
      if (scroller) scroller.scrollTo({ top: 0, behavior: "smooth" });
      if (modeRequest.mode === "auto") {
        const input = document.querySelector<HTMLTextAreaElement>(".composer-input");
        input?.focus();
      }
    });
  }, [modeRequest]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const entries = await Promise.all(
        projects
          .filter((p) => p.coverShot)
          .map(async (p) => {
            try {
              return [p.id, await api.readShot(p.id, p.coverShot!)] as const;
            } catch {
              return null;
            }
          }),
      );
      if (cancelled) return;
      const next: Record<string, string> = {};
      for (const e of entries) {
        if (e) next[e[0]] = e[1];
      }
      setCovers(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [projects]);

  const permsOk = !!(perms && perms.available && perms.ax && perms.screen);

  const togglePerm = () => {
    onRecheck();
    if (!permsOk) setShowPerm((v) => !v);
  };

  const openPlugin = (p: PluginDef) => {
    setActivePlugin(p);
  };

  const recent = projects.slice(0, 6);
  const [sharingId, setSharingId] = useState<string | null>(null);

  const shareDoc = async (id: string, title: string) => {
    setSharingId(id);
    try {
      const doc = await api.loadProject(id);
      const text = buildProjectShareText(doc);
      await api.copyText(text);
      toast(`已复制「${doc.title || title}」的分享内容，可直接粘贴到 agent 对话`);
    } catch (e) {
      toast(`分享失败：${e}`);
    } finally {
      setSharingId(null);
    }
  };

  // AI 自动生成：先用 LLM 生成计划，再由用户确认后执行。
  // 首次使用（或未勾选「下次不提示」）时先弹出测试阶段提示，关闭后再继续规划。
  const handleAutoNow = async (text: string) => {
    if (!AI_AUTOMATION_ENABLED) return;
    if (!text) {
      setAutoNotice("请先输入要生成的教程需求，例如「生成一个 Java 环境配置教程」。");
      return;
    }
    setAutoBusy(true);
    setAutoNotice(undefined);
    try {
      const preview = await api.planAutoGenerate(text);
      setAutoPlanPreview(preview);
    } catch (e) {
      setAutoNotice(`AI 规划失败：${e}`);
      toast(`AI 规划失败：${e}`);
    } finally {
      setAutoBusy(false);
    }
  };

  const handleAuto = async (text: string) => {
    if (!AI_AUTOMATION_ENABLED) return;
    if (!text) {
      setAutoNotice("请先输入要生成的教程需求，例如「生成一个 Java 环境配置教程」。");
      return;
    }
    if (!aiTestDismissedPref) {
      setAiTestPendingAutoText(text);
      openAiTestNotice();
      return;
    }
    await handleAutoNow(text);
  };

  const confirmAuto = async () => {
    if (!AI_AUTOMATION_ENABLED || !autoPlanPreview) return;
    setAutoBusy(true);
    try {
      autoModal.close();
      const id = await api.runAutoGenerate(autoPlanPreview.plan);
      setAutoNotice("已开始自动执行，文档会逐步生成；执行期间请勿操作鼠标键盘。");
      onOpen(id);
      toast("已开始自动执行…");
    } catch (e) {
      setAutoNotice(`启动自动生成失败：${e}`);
      toast(`启动失败：${e}`);
    } finally {
      setAutoBusy(false);
    }
  };

  const activeMode: ComposerMode = AI_AUTOMATION_ENABLED ? mode : "manual";

  return (
    <div className="screen">
      <div className="home-shell">
        {showSettings ? (
          <SettingsNav
            width={sidebarWidth}
            active={settingsCategory}
            onSelect={setSettingsCategory}
            onClose={() => setShowSettings(false)}
          />
        ) : (
          <AppSidebar
            projects={projects}
            recordingId={recordingId}
            confirming={confirming}
            onConfirmChange={setConfirming}
            onOpen={onOpen}
            onDelete={onDelete}
            onCreate={() => onCreate()}
            onOpenSettings={() => {
              setSettingsCategory(DEFAULT_SETTINGS_CATEGORY);
              setShowSettings(true);
            }}
            permsOk={permsOk}
            onPermClick={togglePerm}
            plugins={plugins}
            pluginsCollapsed={railCollapsed}
            onTogglePlugins={onToggleRail}
            onAddPlugin={() => setShowPlugins(true)}
            onPluginSelect={openPlugin}
            width={sidebarWidth}
          />
        )}

        <div
          className="sidebar-resizer"
          title="拖动调整侧栏宽度（双击复位）"
          onDoubleClick={() => onSidebarWidthChange(290)}
          onPointerDown={(e) => {
            e.preventDefault();
            const startX = e.clientX;
            const startW = sidebarWidth;
            document.body.style.cursor = "col-resize";
            const onMove = (ev: PointerEvent) => {
              const w = Math.max(240, Math.min(460, startW + (ev.clientX - startX)));
              onSidebarWidthChange(w);
            };
            const onUp = () => {
              document.body.style.cursor = "";
              window.removeEventListener("pointermove", onMove);
              window.removeEventListener("pointerup", onUp);
            };
            window.addEventListener("pointermove", onMove);
            window.addEventListener("pointerup", onUp);
          }}
        />

        <main className="home-main">
          <header className="work-topbar">
            <div className="breadcrumb">
              <Icon name={showSettings ? "settings" : "doc"} size={15} />
              <span>StepLens</span>
              <span className="breadcrumb-slash">/</span>
              <strong>{showSettings ? "设置" : "全部文档"}</strong>
            </div>
          </header>
          <div className="home-main-scroll">
          {showSettings ? (
            <SettingsPanel
              category={settingsCategory}
              onClose={() => setShowSettings(false)}
              toast={toast}
              onOpenOnboarding={onOpenOnboarding}
            />
          ) : (
            <div className="home-center">
            <section className="hero">
              <span className="hero-mark">
                <Logo size={52} />
              </span>
              <h1>
                {activeMode === "manual" ? "录制你的操作，自动成文" : "描述需求，AI 自动生成教程"}
              </h1>
              <p>
                {activeMode === "manual"
                  ? "手动录制：新建文档后点击「开始录制」，边操作边截图、自动圈选并生成分步文档。"
                  : "AI 自动生成：输入教程需求，确认计划后自动执行——网页步骤在应用内置浏览器中完成，本机操作由 computer-use 工具驱动，全程逐步截图成文。"}
              </p>
            </section>

            {AI_AUTOMATION_ENABLED && (
              <div className="mode-tabs" role="tablist" aria-label="工作模式">
                <button
                  role="tab"
                  aria-selected={mode === "manual"}
                  className={`mode-tab ${mode === "manual" ? "on" : ""}`}
                  onClick={() => setMode("manual")}
                >
                  <span className="mode-tab-icon">
                    <Icon name="cursor" size={16} />
                  </span>
                  <span className="mode-tab-text">
                    <b>手动录制</b>
                    <small>自己操作，边录边截图</small>
                  </span>
                </button>
                <button
                  role="tab"
                  aria-selected={mode === "auto"}
                  className={`mode-tab ${mode === "auto" ? "on" : ""}`}
                  onClick={() => {
                    setMode("auto");
                    if (!aiTestDismissedPref) openAiTestNotice();
                  }}
                >
                  <span className="mode-tab-icon">
                    <Icon name="sparkles" size={16} />
                  </span>
                  <span className="mode-tab-text">
                    <b>AI 自动生成</b>
                    <small>描述需求，自动完成并成文</small>
                  </span>
                  <span className="mode-badge">预览版</span>
                </button>
              </div>
            )}
            <div className="mode-desc">
              {activeMode === "manual"
                ? "手动录制：新建或打开文档后，在编辑器里点击「开始录制」。"
                : "AI 自动生成：先规划并列出每一步，确认后真实执行并产出分步文档；执行期间请勿操作鼠标键盘。"}
            </div>

            <Composer
              mode={activeMode}
              onCreate={(title) => onCreate(title)}
              onAuto={handleAuto}
              notice={autoNotice}
              busy={autoBusy}
            />

            {perms && !perms.available && (
              <div className="perm-bar">
                <Icon name="warning" size={16} />
                <span>
                  {perms.platform === "windows" ? (
                    <>
                      <strong>录制功能正在适配 Windows。</strong>
                      当前版本可浏览、编辑文档并导出 HTML / Markdown，录制能力将在后续版本提供。
                    </>
                  ) : (
                    <>
                      <strong>捕获助手不可用。</strong>当前构建未编译出 macOS 捕获组件（需要 Xcode
                      命令行工具里的 swiftc），录制功能将无法使用。
                    </>
                  )}
                </span>
              </div>
            )}

            {perms && perms.available && !permsOk && showPerm && (
              <div className="perm-panel">
                <div className="perm-panel-head">
                  <div className="perm-panel-title">
                    <Icon name="warning" size={16} />
                    <strong>需要系统授权</strong>
                    <span>请开启下列权限，授权后点「重新检测」。</span>
                  </div>
                  <div className="perm-panel-actions">
                    <button
                      className="btn small with-icon"
                      onClick={async () => {
                        await api.requestPermissions();
                        toast("已请求屏幕录制与输入监控授权，请在系统提示中允许");
                      }}
                    >
                      <Icon name="check" size={14} />
                      一键请求授权
                    </button>
                    <button
                      className="btn small ghost with-icon"
                      onClick={() => {
                        onRecheck();
                        toast("已重新检测权限");
                      }}
                    >
                      <Icon name="refresh" size={14} />
                      重新检测
                    </button>
                  </div>
                </div>
                <div className="perm-items">
                  <PermItem
                    label="屏幕录制"
                    granted={perms.screen}
                    onFix={() => api.openPermissionPage("screen")}
                  />
                  <PermItem
                    label="辅助功能"
                    granted={perms.ax}
                    onFix={() => api.openPermissionPage("ax")}
                  />
                  <PermItem
                    label="输入监控"
                    granted={perms.input}
                    optional
                    onFix={() => api.openPermissionPage("input")}
                  />
                </div>
              </div>
            )}

            {projects.length === 0 ? (
              <div className="home-empty">
                <Icon name="doc" size={26} />
                <p>还没有文档。输入标题或点击上方「新建文档」，开始第一份记录。</p>
              </div>
            ) : (
              <section className="recent">
                <div className="section-head">
                  <h2>最近文档</h2>
                  <span className="count">{projects.length} 个</span>
                </div>
                <div className="grid recent-grid">
                  {recent.map((p) => (
                    <article key={p.id} className="card" onClick={() => onOpen(p.id)}>
                      <div className="cover">
                        {covers[p.id] ? (
                          <img
                            src={covers[p.id]}
                            alt=""
                            loading="lazy"
                            decoding="async"
                          />
                        ) : (
                          <div className="cover-empty">
                            <Icon name="image" size={24} />
                            <span>暂无截图</span>
                          </div>
                        )}
                        {recordingId === p.id && <span className="cover-rec">● 录制中</span>}
                      </div>
                      <div className="card-body">
                        <div className="card-title" title={p.title}>
                          {p.title}
                        </div>
                        <div className="card-meta">
                          <span className="meta-item">
                            <Icon name="doc" size={13} />
                            {p.stepCount} 步
                          </span>
                          {p.appName && (
                            <span className="meta-item">
                              <Icon name="app" size={13} />
                              {p.appName}
                            </span>
                          )}
                          <span className="meta-item muted">
                            <Icon name="clock" size={13} />
                            {relTime(p.updatedAt)}
                          </span>
                        </div>
                        <div className="card-foot">
                          <button
                            className="open-hint open-link"
                            aria-label={`打开文档：${p.title}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpen(p.id);
                            }}
                          >
                            打开 <Icon name="arrowRight" size={14} />
                          </button>
                          <button
                            className="open-hint open-link card-share"
                            aria-label={`分享文档：${p.title}`}
                            disabled={sharingId === p.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              shareDoc(p.id, p.title);
                            }}
                          >
                            <Icon name="share" size={13} />
                            {sharingId === p.id ? "复制中…" : "分享"}
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            )}
            </div>
          )}
          </div>
        </main>
      </div>

      {AI_AUTOMATION_ENABLED && aiTestNoticeOpen && (
        <div
          className="modal-back"
          role="presentation"
          onClick={() => closeAiTestNotice()}
        >
          <div
            className="modal ai-test-modal"
            role="dialog"
            aria-modal="true"
            aria-label="AI 自动生成测试阶段提示"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-head">
              <span className="modal-icon ai-test-icon">
                <Icon name="sparkles" size={18} />
              </span>
              <div>
                <h3>AI 自动生成处于测试阶段</h3>
                <p>
                  AI 自动生成尚在测试阶段，操作规划与执行结果可能不稳定；执行期间请勿操作鼠标键盘，并在确认计划后再开始执行。
                </p>
              </div>
            </div>
            <div className="ai-test-foot">
              <label className="ai-test-check">
                <input
                  type="checkbox"
                  checked={aiTestDismissNext}
                  onChange={(e) => setAiTestDismissNext(e.target.checked)}
                />
                <span>下次不提示</span>
              </label>
              <button
                type="button"
                className={`btn primary ai-test-close ${aiTestLockLeft > 0 ? "locked" : ""}`}
                disabled={aiTestLockLeft > 0}
                onClick={closeAiTestNotice}
              >
                {aiTestLockLeft > 0 ? `我知道了（${aiTestLockLeft}s）` : "我知道了"}
              </button>
            </div>
          </div>
        </div>
      )}

      {AI_AUTOMATION_ENABLED && autoPlanPreview && (
        <div
          className={`modal-back ${autoModal.closing ? "closing" : ""}`}
          onClick={() => {
            if (!autoBusy) autoModal.close();
          }}
        >
          <div
            className="modal auto-plan-modal"
            role="dialog"
            aria-modal="true"
            aria-label="确认自动执行"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-head">
              <span className="modal-icon">
                <Icon name="sparkles" size={18} />
              </span>
              <div>
                <h3>确认自动执行</h3>
                <p>
                  将按以下计划自动执行并生成文档：网页步骤在内置浏览器中完成，本机步骤由
                  computer-use 工具执行。请确认后开始。
                </p>
              </div>
            </div>

            <div className="auto-plan-title">{autoPlanPreview.plan.title}</div>
            <ol className="auto-plan-steps">
              {autoPlanPreview.plan.steps.map((s, i) => (
                <li key={i}>
                  <span className="auto-step-n">{i + 1}</span>
                  <div className="auto-step-main">
                    <b>{s.title}</b>
                    <small>{ACTION_LABEL[s.action.type] ?? s.action.type}</small>
                  </div>
                </li>
              ))}
            </ol>

            {autoPlanPreview.requiresConfirmation && (
              <div className="auto-risk">
                <Icon name="warning" size={15} />
                <span>计划包含「下载文件 / 启动程序」等高风险操作，将真实影响本机。</span>
              </div>
            )}

            <div className="modal-foot">
              <button className="btn ghost" onClick={autoModal.close} disabled={autoBusy}>
                取消
              </button>
              <button className="btn primary" onClick={confirmAuto} disabled={autoBusy}>
                {autoBusy ? "启动中…" : "确认并开始"}
              </button>
            </div>
          </div>
        </div>
      )}

      {showPlugins && (
        <PluginPicker
          addedIds={plugins.map((p) => p.id)}
          onAdd={onAddPlugin}
          onRemove={onRemovePlugin}
          onClose={() => setShowPlugins(false)}
        />
      )}

      {activePlugin && (
        <PluginRunner
          plugin={activePlugin}
          projects={projects}
          onClose={() => setActivePlugin(null)}
          toast={toast}
        />
      )}
    </div>
  );
}