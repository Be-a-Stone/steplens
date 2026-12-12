import { useEffect, useState } from "react";
import { api, type PermissionReport, type ProjectSummary } from "../api";
import SettingsPanel from "./SettingsPanel";
import AppSidebar from "./AppSidebar";
import Composer, { type ComposerMode } from "./Composer";
import PluginPicker from "./PluginPicker";
import Icon from "./Icon";
import Logo from "./Logo";
import { relTime } from "../format";
import type { PluginDef } from "../plugins";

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
}: Props) {
  const [covers, setCovers] = useState<Record<string, string>>({});
  const [confirming, setConfirming] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showPerm, setShowPerm] = useState(false);
  const [showPlugins, setShowPlugins] = useState(false);
  const [mode, setMode] = useState<ComposerMode>("manual");
  const [autoNotice, setAutoNotice] = useState<string | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const next: Record<string, string> = {};
      for (const p of projects) {
        if (!p.coverShot) continue;
        try {
          next[p.id] = await api.readShot(p.id, p.coverShot);
        } catch {
          /* 封面失败忽略 */
        }
      }
      if (!cancelled) setCovers(next);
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
    toast(`插件「${p.name}」即将上线，本轮为界面占位`);
  };

  const recent = projects.slice(0, 6);

  // AI 自动生成：本轮仅 UI 占位，不执行真实自动化。
  const handleAuto = (text: string) => {
    if (!text) {
      setAutoNotice("请先输入要生成的教程需求，例如「生成一个 Java 环境配置教程」。");
      return;
    }
    setAutoNotice(
      `AI 自动生成功能正在开发中，本轮仅界面预览，不会自动操控或下载。\n已记录需求：「${text}」`,
    );
    toast("AI 自动生成即将上线，当前为界面预览");
  };

  return (
    <div className="screen">
      <div className="home-shell">
        <AppSidebar
          projects={projects}
          recordingId={recordingId}
          confirming={confirming}
          onConfirmChange={setConfirming}
          onOpen={onOpen}
          onDelete={onDelete}
          onCreate={() => onCreate()}
          onOpenSettings={() => setShowSettings(true)}
          permsOk={permsOk}
          onPermClick={togglePerm}
          plugins={plugins}
          pluginsCollapsed={railCollapsed}
          onTogglePlugins={onToggleRail}
          onAddPlugin={() => setShowPlugins(true)}
          onPluginSelect={openPlugin}
        />

        <main className="home-main">
          <div className="home-center">
            <section className="hero">
              <span className="hero-mark">
                <Logo size={56} />
              </span>
              <h1>
                {mode === "manual" ? "录制你的操作，自动成文" : "描述需求，AI 自动生成教程"}
              </h1>
              <p>
                {mode === "manual"
                  ? "手动录制：新建文档后点击「开始录制」，边操作边截图、自动圈选并生成分步文档。"
                  : "AI 自动生成：输入要生成的教程需求，由产品自动操控并记录（预览版，尚未实现自动化）。"}
              </p>
            </section>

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
                onClick={() => setMode("auto")}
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
            <div className="mode-desc">
              {mode === "manual"
                ? "手动录制：新建或打开文档后，在编辑器里点击「开始录制」。"
                : "AI 自动生成：本轮仅 UI 占位，点击「生成教程」只会给出提示，不会执行自动操控或下载。"}
            </div>

            <Composer
              mode={mode}
              onCreate={(title) => onCreate(title)}
              onAuto={handleAuto}
              notice={autoNotice}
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
                          <img src={covers[p.id]} alt="" />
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
                          <span className="open-hint">
                            打开 <Icon name="arrowRight" size={14} />
                          </span>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            )}
          </div>
        </main>
      </div>

      {showPlugins && (
        <PluginPicker
          addedIds={plugins.map((p) => p.id)}
          onAdd={onAddPlugin}
          onClose={() => setShowPlugins(false)}
        />
      )}

      {showSettings && (
        <SettingsPanel onClose={() => setShowSettings(false)} toast={toast} />
      )}
    </div>
  );
}