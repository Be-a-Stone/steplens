import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  api,
  type AppHotkeySettings,
  type GitStatus,
  type PermissionReport,
  type ProjectSummary,
  type Settings,
} from "../api";
import type { PluginDef } from "../plugins";
import { relTime } from "../format";
import Icon, { type IconName } from "../components/Icon";
import Logo from "../components/Logo";
import { prettyHotkey } from "../components/HotkeyRecorder";
import { defaultAppHotkeys, eventMatchesAppHotkey } from "../appHotkeys";
import {
  SETTINGS_CATEGORIES,
  categoryMeta,
  type SettingsCategory,
} from "../components/settingsCategories";
import GitView from "./GitView";
import BrowserPanel from "./BrowserPanel";
import InfoTip from "../components/InfoTip";

export type WorkbenchTabKind = "welcome" | "settings" | "doc";

export type WorkbenchTab = {
  id: string;
  kind: WorkbenchTabKind;
  title: string;
  docId?: string;
};

export type PrimaryView = "workspace" | "git" | "record" | "plugins" | "settings";
export type PanelTab = "problems" | "output" | "plan";

export type OutputLogLine = {
  id: number;
  time: string;
  text: string;
  level?: "info" | "warn" | "success";
};

type Props = {
  tabs: WorkbenchTab[];
  activeTab: WorkbenchTab | undefined;
  activeDocId: string | null;
  projects: ProjectSummary[];
  perms: PermissionReport | null;
  recordingId: string | null;
  plugins: PluginDef[];
  appSettings: Settings | null;
  appHotkeys: AppHotkeySettings;
  appVersion: string;
  theme: string;
  primaryView: PrimaryView;
  sidebarOpen: boolean;
  panelOpen: boolean;
  browserOpen: boolean;
  panelTab: PanelTab;
  outputLog: OutputLogLine[];
  settingsCategory: SettingsCategory;
  children: ReactNode;
  overlays?: ReactNode;
  onSelectTab: (id: string) => void;
  onCloseTab: (id: string) => void;
  onOpenWelcome: () => void;
  onOpenProject: (id: string) => void;
  onDeleteProject: (id: string) => void;
  onNewDoc: (title?: string) => void | Promise<void>;
  onOpenSettings: (category?: SettingsCategory) => void;
  onSelectSettingsCategory: (category: SettingsCategory) => void;
  onOpenOnboarding: () => void;
  onOpenPlugin: (plugin: PluginDef) => void;
  onOpenPluginPicker: () => void;
  onToggleTheme: () => void;
  onSetPrimaryView: (view: PrimaryView) => void;
  onToggleSidebar: () => void;
  onTogglePanel: () => void;
  onToggleBrowser: () => void;
  onToggleRecording: () => void;
  onToast: (text: string) => void;
  onSetPanelTab: (tab: PanelTab) => void;
  onStartRecording: (id: string) => void | Promise<void>;
  onStopRecording: () => void | Promise<void>;
  onLog?: (text: string, level?: OutputLogLine["level"]) => void;
};

type PaletteMode = "commands" | "quick";

type PaletteItem = {
  id: string;
  label: string;
  group: string;
  icon: IconName;
  shortcut?: string;
  keywords?: string;
  disabled?: boolean;
  run: () => void | Promise<void>;
};

function SearchGlyph({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.2-3.2" />
    </svg>
  );
}

function MenuGlyph({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M4 6h16M4 12h16M4 18h16" />
    </svg>
  );
}

function GlobeGlyph({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.6 2.6 3.8 5.7 3.8 9s-1.2 6.4-3.8 9c-2.6-2.6-3.8-5.7-3.8-9S9.4 5.6 12 3z" />
    </svg>
  );
}

function SidebarGlyph({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="16" rx="1.5" />
      <path d="M9 4v16" />
    </svg>
  );
}

function PanelGlyph({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="16" rx="1.5" />
      <path d="M3 15h18" />
    </svg>
  );
}

function SunGlyph({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
  );
}

function MoonGlyph({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
      <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z" />
    </svg>
  );
}

function tabIcon(kind: WorkbenchTabKind): IconName {
  if (kind === "settings") return "settings";
  if (kind === "doc") return "doc";
  return "star";
}

function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  if (m >= 60) {
    const h = Math.floor(m / 60);
    return `${h}:${String(m % 60).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function WorkbenchTitleBar({
  theme,
  appHotkeys,
  browserOpen,
  panelOpen,
  onOpenPalette,
  onOpenWelcome,
  onNewDoc,
  onOpenSettings,
  onOpenOnboarding,
  onToggleSidebar,
  onTogglePanel,
  onToggleBrowser,
  onToggleTheme,
}: {
  theme: string;
  appHotkeys: AppHotkeySettings;
  browserOpen: boolean;
  panelOpen: boolean;
  onOpenPalette: (mode: PaletteMode) => void;
  onOpenWelcome: () => void;
  onNewDoc: () => void;
  onOpenSettings: () => void;
  onOpenOnboarding: () => void;
  onToggleSidebar: () => void;
  onTogglePanel: () => void;
  onToggleBrowser: () => void;
  onToggleTheme: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const isWindowsOS =
    typeof navigator !== "undefined" && /Windows/i.test(navigator.userAgent);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [menuOpen]);

  const windowApi = () => {
    try {
      return getCurrentWindow();
    } catch {
      return null;
    }
  };
  const minimizeWindow = () => {
    windowApi()?.minimize().catch(() => {});
  };
  const toggleMaximizeWindow = () => {
    windowApi()?.toggleMaximize().catch(() => {});
  };
  const closeWindow = () => {
    windowApi()?.close().catch(() => {});
  };

  const menuAction = (fn: () => void) => () => {
    setMenuOpen(false);
    fn();
  };

  return (
    <header className={`wb-titlebar ${isWindowsOS ? "win" : "mac"}`}>
      <div className="wb-title-left">
        <span className="wb-brand" data-tauri-drag-region>
          <Logo size={16} />
          <span>StepLens</span>
        </span>
        <div className="wb-menu-wrap" ref={menuRef}>
          <button
            type="button"
            className="wb-icon-btn"
            title="工作台菜单"
            aria-label="工作台菜单"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((v) => !v)}
          >
            <MenuGlyph />
          </button>
          {menuOpen && (
            <div className="wb-menu" role="menu">
              <button role="menuitem" onClick={menuAction(onNewDoc)}>
                新建文档 <span>{prettyHotkey(appHotkeys.newDoc) || "未设置"}</span>
              </button>
              <button role="menuitem" onClick={menuAction(onOpenWelcome)}>
                欢迎页 <span>{prettyHotkey(appHotkeys.openWelcome)}</span>
              </button>
              <button role="menuitem" onClick={menuAction(onOpenSettings)}>
                设置 <span>{prettyHotkey(appHotkeys.openSettings)}</span>
              </button>
              <button role="menuitem" onClick={menuAction(onToggleBrowser)}>
                {browserOpen ? "关闭内置浏览器" : "打开内置浏览器"}{" "}
                <span>{prettyHotkey(appHotkeys.toggleBrowser)}</span>
              </button>
              <button role="menuitem" onClick={menuAction(() => onOpenPalette("commands"))}>
                命令面板 <span>{prettyHotkey(appHotkeys.commandPalette)}</span>
              </button>
              <div className="wb-menu-sep" />
              <button role="menuitem" onClick={menuAction(onOpenOnboarding)}>
                首次使用引导
              </button>
            </div>
          )}
        </div>
      </div>

      <span
        className="wb-title-drag"
        data-tauri-drag-region
        onDoubleClick={toggleMaximizeWindow}
      />

      <button
        type="button"
        className="wb-command-center"
        title={`搜索文档或运行命令 (${prettyHotkey(appHotkeys.commandPalette)})`}
        onClick={() => onOpenPalette("commands")}
      >
        <SearchGlyph size={13} />
        <span className="wb-command-center-text">搜索文档或运行命令…</span>
        <kbd>{prettyHotkey(appHotkeys.commandPalette)}</kbd>
      </button>

      <span
        className="wb-title-drag"
        data-tauri-drag-region
        onDoubleClick={toggleMaximizeWindow}
      />

      <div className="wb-title-actions">
        <button
          type="button"
          className={`wb-icon-btn ${browserOpen ? "active" : ""}`}
          title={`${browserOpen ? "关闭" : "打开"}内置浏览器 (${
            prettyHotkey(appHotkeys.toggleBrowser) || "未设置"
          })`}
          aria-label="切换内置浏览器面板"
          aria-pressed={browserOpen}
          onClick={onToggleBrowser}
        >
          <GlobeGlyph />
        </button>
        <button
          type="button"
          className="wb-icon-btn"
          title={`切换主侧栏 (${prettyHotkey(appHotkeys.toggleSidebar) || "未设置"})`}
          aria-label="切换主侧栏"
          onClick={onToggleSidebar}
        >
          <SidebarGlyph />
        </button>
        <button
          type="button"
          className={`wb-icon-btn ${panelOpen ? "active" : ""}`}
          title={`切换底部面板 (${prettyHotkey(appHotkeys.togglePanel) || "未设置"})`}
          aria-label="切换底部面板"
          onClick={onTogglePanel}
        >
          <PanelGlyph />
        </button>
        <button
          type="button"
          className="wb-icon-btn"
          title="切换浅色 / 深色主题"
          aria-label="切换浅色 / 深色主题"
          onClick={onToggleTheme}
        >
          {theme === "dark" ? <SunGlyph /> : <MoonGlyph />}
        </button>
      </div>

      {isWindowsOS && (
        <div className="wb-window-controls">
          <button
            type="button"
            className="wb-win-btn"
            title="最小化"
            aria-label="最小化窗口"
            onClick={minimizeWindow}
          >
            <Icon name="minus" size={15} />
          </button>
          <button
            type="button"
            className="wb-win-btn"
            title="最大化 / 还原"
            aria-label="最大化或还原窗口"
            onClick={toggleMaximizeWindow}
          >
            <Icon name="square" size={13} />
          </button>
          <button
            type="button"
            className="wb-win-btn close"
            title="关闭"
            aria-label="关闭窗口"
            onClick={closeWindow}
          >
            <Icon name="close" size={15} />
          </button>
        </div>
      )}
    </header>
  );
}

function WorkbenchSidebar({
  view,
  projects,
  activeDocId,
  plugins,
  perms,
  recordingId,
  appSettings,
  settingsCategory,
  onOpenProject,
  onDeleteProject,
  onNewDoc,
  onStartRecording,
  onStopRecording,
  onOpenPlugin,
  onOpenPluginPicker,
  onSelectSettingsCategory,
  onOpenWelcome,
}: {
  view: PrimaryView;
  projects: ProjectSummary[];
  activeDocId: string | null;
  plugins: PluginDef[];
  perms: PermissionReport | null;
  recordingId: string | null;
  appSettings: Settings | null;
  settingsCategory: SettingsCategory;
  onOpenProject: (id: string) => void;
  onDeleteProject: (id: string) => void;
  onNewDoc: (title?: string) => void | Promise<void>;
  onStartRecording: (id: string) => void | Promise<void>;
  onStopRecording: () => void | Promise<void>;
  onOpenPlugin: (plugin: PluginDef) => void;
  onOpenPluginPicker: () => void;
  onSelectSettingsCategory: (category: SettingsCategory) => void;
  onOpenWelcome: () => void;
}) {
  const activeDoc = projects.find((p) => p.id === activeDocId) ?? null;
  const permsOk = !!(perms && perms.available && perms.ax && perms.screen);
  const recordingDoc = projects.find((p) => p.id === recordingId) ?? null;
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  if (view === "workspace") {
    return (
      <aside className="wb-sidebar" aria-label="工作区">
        <div className="wb-sidebar-head">
          <span className="wb-sidebar-title">工作区</span>
          <button
            type="button"
            className="wb-sidebar-action"
            title="新建文档"
            aria-label="新建文档"
            onClick={() => void onNewDoc()}
          >
            <Icon name="plus" size={14} />
          </button>
        </div>
        <div className="wb-sidebar-scroll">
          <div className="wb-sidebar-section-head">
            <span>文档</span>
            <span className="wb-sidebar-count">{projects.length}</span>
          </div>
          <div className="wb-tree" role="tree" aria-label="文档">
            {projects.length === 0 ? (
              <div className="wb-sidebar-empty">
                <Icon name="doc" size={20} />
                <span>还没有文档</span>
                <button className="wb-link-btn" onClick={() => void onNewDoc()}>
                  新建第一份文档
                </button>
              </div>
            ) : (
              projects.map((p) => {
                const selected = activeDocId === p.id;
                const confirming = confirmDeleteId === p.id;
                return (
                  <div key={p.id} className="wb-tree-row">
                    <button
                      type="button"
                      role="treeitem"
                      aria-selected={selected}
                      className={`wb-tree-item ${selected ? "selected" : ""}`}
                      onClick={() => onOpenProject(p.id)}
                      title={`${p.title} · ${p.stepCount} 步`}
                    >
                      <Icon name="doc" size={14} />
                      <span className="wb-tree-main">
                        <span className="wb-tree-title">{p.title}</span>
                        <span className="wb-tree-meta">
                          {p.stepCount} 步
                          {p.appName ? ` · ${p.appName}` : ""} · {relTime(p.updatedAt)}
                        </span>
                      </span>
                    </button>
                    {confirming ? (
                      <span className="wb-tree-confirm">
                        <button
                          type="button"
                          className="wb-tree-del confirm"
                          title="确认删除"
                          aria-label={`确认删除文档：${p.title}`}
                          onClick={() => {
                            setConfirmDeleteId(null);
                            onDeleteProject(p.id);
                          }}
                        >
                          <Icon name="check" size={12} />
                        </button>
                        <button
                          type="button"
                          className="wb-tree-del"
                          title="取消删除"
                          aria-label="取消删除"
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          <Icon name="close" size={12} />
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="wb-tree-del"
                        title="删除文档"
                        aria-label={`删除文档：${p.title}`}
                        onClick={() => setConfirmDeleteId(p.id)}
                      >
                        <Icon name="trash" size={12} />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
          <div className="wb-sidebar-section-head wb-sidebar-section-gap">
            <span>快捷入口</span>
          </div>
          <div className="wb-sidebar-links">
            <button className="wb-link-row" onClick={onOpenWelcome}>
              <Icon name="star" size={14} /> 欢迎页
            </button>
            <button className="wb-link-row" onClick={onOpenPluginPicker}>
              <Icon name="app" size={14} /> 插件中心
            </button>
          </div>
        </div>
      </aside>
    );
  }

  if (view === "record") {
    return (
      <aside className="wb-sidebar" aria-label="录制">
        <div className="wb-sidebar-head">
          <span className="wb-sidebar-title">录制</span>
        </div>
        <div className="wb-sidebar-scroll">
          <div className={`wb-side-card ${recordingId ? "recording" : ""}`}>
            <div className="wb-side-card-title">
              {recordingId ? (
                <>
                  <span className="wb-rec-dot" /> 正在录制
                </>
              ) : (
                <>
                  <Icon name="play" size={13} /> 录制状态
                </>
              )}
            </div>
            {recordingId ? (
              <>
                <p className="wb-side-card-text">
                  {recordingDoc ? `正在录制「${recordingDoc.title}」` : "录制进行中"}
                </p>
                <button className="wb-btn danger block" onClick={() => void onStopRecording()}>
                  <Icon name="stop" size={13} /> 停止录制
                </button>
              </>
            ) : (
              <>
                <p className="wb-side-card-text">
                  {activeDoc
                    ? `当前文档：${activeDoc.title}`
                    : "请先打开一个文档，再开始录制。"}
                </p>
                <button
                  className="wb-btn primary block"
                  disabled={!activeDocId}
                  onClick={() => activeDocId && void onStartRecording(activeDocId)}
                >
                  <Icon name="play" size={13} /> 开始录制
                </button>
              </>
            )}
          </div>
          <div className="wb-sidebar-section-head wb-sidebar-section-gap">
            <span>系统状态</span>
          </div>
          <div className={`wb-status-card ${permsOk ? "ok" : perms?.available ? "warn" : "muted"}`}>
            <Icon name="shield" size={14} />
            <div>
              <b>{permsOk ? "录制权限正常" : perms?.available ? "需要系统授权" : "权限状态未知"}</b>
              <small>
                {perms?.platform === "windows"
                  ? "Windows 可直接录制，无需额外系统授权。"
                  : perms?.available
                    ? "请在设置 → 关于中重新检查授权。"
                    : "当前构建未提供完整录制组件。"}
              </small>
            </div>
          </div>
          {appSettings && (
            <>
              <div className="wb-sidebar-section-head wb-sidebar-section-gap">
                <span>快捷键</span>
              </div>
              <div className="wb-kbd-list">
                <div>
                  <span>开始录制</span>
                  <kbd>{appSettings.hotkeys.start}</kbd>
                </div>
                <div>
                  <span>结束录制</span>
                  <kbd>{appSettings.hotkeys.stop}</kbd>
                </div>
                <div>
                  <span>新建文档</span>
                  <kbd>{appSettings.hotkeys.newDoc}</kbd>
                </div>
                <div>
                  <span>屏幕标注</span>
                  <kbd>{appSettings.hotkeys.annotate}</kbd>
                </div>
              </div>
            </>
          )}
        </div>
      </aside>
    );
  }

  if (view === "plugins") {
    return (
      <aside className="wb-sidebar" aria-label="插件">
        <div className="wb-sidebar-head">
          <span className="wb-sidebar-title">插件</span>
          <button
            type="button"
            className="wb-sidebar-action"
            title="打开插件中心"
            aria-label="打开插件中心"
            onClick={onOpenPluginPicker}
          >
            <Icon name="plus" size={14} />
          </button>
        </div>
        <div className="wb-sidebar-scroll">
          <div className="wb-sidebar-section-head">
            <span>已启用</span>
            <span className="wb-sidebar-count">{plugins.length}</span>
          </div>
          <div className="wb-plugin-list">
            {plugins.length === 0 ? (
              <div className="wb-sidebar-empty">
                <Icon name="app" size={20} />
                <span>还没有启用插件</span>
                <button className="wb-link-btn" onClick={onOpenPluginPicker}>
                  打开插件中心
                </button>
              </div>
            ) : (
              plugins.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="wb-plugin-item"
                  onClick={() => onOpenPlugin(p)}
                  title={p.desc}
                >
                  <span className="wb-plugin-icon">
                    <Icon name={p.icon} size={15} />
                  </span>
                  <span className="wb-plugin-main">
                    <b>{p.name}</b>
                    <small>{p.desc}</small>
                  </span>
                </button>
              ))
            )}
          </div>
          <div className="wb-sidebar-section-head wb-sidebar-section-gap">
            <span>插件中心</span>
          </div>
          <button className="wb-link-row" onClick={onOpenPluginPicker}>
            <Icon name="app" size={14} /> 浏览并安装内置插件
          </button>
        </div>
      </aside>
    );
  }

  const activeMeta = categoryMeta(settingsCategory);
  return (
    <aside className="wb-sidebar" aria-label="设置分类">
      <div className="wb-sidebar-head">
        <span className="wb-sidebar-title">设置</span>
      </div>
      <div className="wb-sidebar-scroll">
        <div className="wb-settings-cats" role="tablist" aria-label="设置分类">
          {SETTINGS_CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              role="tab"
              aria-selected={settingsCategory === c.id}
              className={`wb-settings-cat ${settingsCategory === c.id ? "active" : ""}`}
              onClick={() => onSelectSettingsCategory(c.id)}
              title={c.desc}
            >
              <Icon name={c.icon} size={15} />
              <span>{c.label}</span>
            </button>
          ))}
        </div>
        <div className="wb-settings-hint">
          <b>{activeMeta.label}</b>
          <InfoTip content={activeMeta.desc} label={`${activeMeta.label}说明`} />
        </div>
      </div>
    </aside>
  );
}

function WorkbenchStatusBar({
  activeTab,
  recordingId,
  perms,
  pluginsCount,
  appVersion,
  activeDocId,
  browserOpen,
  browserShortcut,
  onOpenRecord,
  onOpenPlugins,
  onOpenSettings,
  onToggleBrowser,
}: {
  activeTab: WorkbenchTab | undefined;
  recordingId: string | null;
  perms: PermissionReport | null;
  pluginsCount: number;
  appVersion: string;
  activeDocId: string | null;
  browserOpen: boolean;
  browserShortcut: string;
  onOpenRecord: () => void;
  onOpenPlugins: () => void;
  onOpenSettings: (category?: SettingsCategory) => void;
  onToggleBrowser: () => void;
}) {
  const [elapsedMs, setElapsedMs] = useState(0);
  useEffect(() => {
    if (!recordingId) {
      setElapsedMs(0);
      return;
    }
    const started = Date.now();
    setElapsedMs(0);
    const timer = window.setInterval(() => setElapsedMs(Date.now() - started), 1000);
    return () => window.clearInterval(timer);
  }, [recordingId]);

  const permsOk = !!(perms && perms.available && perms.ax && perms.screen);
  return (
    <footer className={`wb-statusbar ${recordingId ? "recording" : ""}`}>
      <div className="wb-status-left">
        <button
          type="button"
          className="wb-status-btn"
          title="打开录制视图"
          onClick={onOpenRecord}
        >
          {recordingId ? (
            <>
              <span className="wb-rec-dot light" /> 正在录制 {formatElapsed(elapsedMs)}
            </>
          ) : (
            <>
              <Icon name="play" size={11} /> 未录制
            </>
          )}
        </button>
        <span className="wb-status-text">{activeTab?.title ?? "欢迎"}</span>
      </div>
      <div className="wb-status-right">
        <button
          type="button"
          className={`wb-status-btn ${browserOpen ? "active" : ""}`}
          title={`${browserOpen ? "关闭" : "打开"}内置浏览器${browserShortcut ? ` (${browserShortcut})` : ""}`}
          aria-pressed={browserOpen}
          onClick={onToggleBrowser}
        >
          <Icon name="monitor" size={11} /> 内置浏览器
        </button>
        <button
          type="button"
          className="wb-status-btn"
          title="权限与系统状态"
          onClick={() => onOpenSettings("about")}
        >
          <Icon name="shield" size={11} />{" "}
          {permsOk ? "权限正常" : perms?.available ? "待授权" : "检查权限"}
        </button>
        <button
          type="button"
          className="wb-status-btn"
          title="查看插件"
          onClick={onOpenPlugins}
        >
          <Icon name="app" size={11} /> {pluginsCount} 个插件
        </button>
        <span className="wb-status-text">{activeDocId ? "文档已打开" : "本地优先"}</span>
        <span className="wb-status-text">v{appVersion || "…"}</span>
      </div>
    </footer>
  );
}

function CommandPalette({
  mode,
  initialQuery,
  onClose,
  items,
}: {
  mode: PaletteMode;
  initialQuery: string;
  onClose: () => void;
  items: PaletteItem[];
}) {
  const [query, setQuery] = useState(initialQuery);
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const tokens = q.split(/\s+/).filter(Boolean);
    const base = !q
      ? items
      : items.filter((it) => {
          const hay = `${it.label} ${it.group} ${it.keywords ?? ""}`.toLowerCase();
          return tokens.every((t) => hay.includes(t));
        });
    return base.slice(0, 60);
  }, [items, query]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    setIndex(0);
  }, [query]);

  const safeIndex = Math.min(index, Math.max(0, filtered.length - 1));

  const runItem = (item: PaletteItem | undefined) => {
    if (!item || item.disabled) return;
    onClose();
    void Promise.resolve(item.run());
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setIndex((i) => Math.min(i + 1, Math.max(0, filtered.length - 1)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setIndex((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      runItem(filtered[safeIndex]);
    }
  };

  return (
    <div className="wb-palette-backdrop" role="presentation" onMouseDown={onClose}>
      <div
        className="wb-palette"
        role="dialog"
        aria-modal="true"
        aria-label={mode === "commands" ? "命令面板" : "快速打开"}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="wb-palette-input-wrap">
          {mode === "commands" ? (
            <span className="wb-palette-prefix" aria-hidden="true">
              &gt;
            </span>
          ) : (
            <SearchGlyph size={14} />
          )}
          <input
            ref={inputRef}
            className="wb-palette-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={
              mode === "commands"
                ? "输入命令名称…"
                : "按名称搜索文档、设置分类或插件…"
            }
            spellCheck={false}
            aria-label={mode === "commands" ? "命令搜索" : "快速打开搜索"}
          />
          <kbd className="wb-palette-esc">Esc</kbd>
        </div>
        <div className="wb-palette-results" role="listbox">
          {filtered.length === 0 ? (
            <div className="wb-palette-empty">没有匹配的命令或项目</div>
          ) : (
            filtered.map((item, i) => (
              <Fragment key={item.id}>
                {(i === 0 || filtered[i - 1].group !== item.group) && (
                  <div className="wb-palette-group">{item.group}</div>
                )}
                <button
                  type="button"
                  role="option"
                  aria-selected={i === safeIndex}
                  className={`wb-palette-item ${i === safeIndex ? "selected" : ""} ${
                    item.disabled ? "disabled" : ""
                  }`}
                  onMouseEnter={() => setIndex(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => runItem(item)}
                  disabled={item.disabled}
                >
                  <Icon name={item.icon} size={14} />
                  <span className="wb-palette-label">{item.label}</span>
                  {item.shortcut && <kbd>{item.shortcut}</kbd>}
                </button>
              </Fragment>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export default function Workbench({
  tabs,
  activeTab,
  activeDocId,
  projects,
  perms,
  recordingId,
  plugins,
  appSettings,
  appHotkeys,
  appVersion,
  theme,
  primaryView,
  sidebarOpen,
  panelOpen,
  browserOpen,
  panelTab,
  outputLog,
  settingsCategory,
  children,
  overlays,
  onSelectTab,
  onCloseTab,
  onOpenWelcome,
  onOpenProject,
  onDeleteProject,
  onNewDoc,
  onOpenSettings,
  onSelectSettingsCategory,
  onOpenOnboarding,
  onOpenPlugin,
  onOpenPluginPicker,
  onToggleTheme,
  onSetPrimaryView,
  onToggleSidebar,
  onTogglePanel,
  onToggleBrowser,
  onToggleRecording,
  onToast,
  onSetPanelTab,
  onStartRecording,
  onStopRecording,
  onLog,
}: Props) {
  const hk = appHotkeys ?? defaultAppHotkeys();
  const [browserWidth, setBrowserWidth] = useState(440);
  const [palette, setPalette] = useState<{
    open: boolean;
    mode: PaletteMode;
    initialQuery: string;
  }>({ open: false, mode: "commands", initialQuery: "" });
  const [gitStatus, setGitStatus] = useState<GitStatus | null>(null);
  const [gitLoading, setGitLoading] = useState(false);
  const [gitError, setGitError] = useState<string | null>(null);
  const [gitRefreshSeq, setGitRefreshSeq] = useState(0);
  const refreshGit = useCallback(() => setGitRefreshSeq((v) => v + 1), []);

  useEffect(() => {
    let cancelled = false;
    if (!activeDocId) {
      setGitStatus(null);
      setGitError(null);
      setGitLoading(false);
      return;
    }
    setGitLoading(true);
    setGitError(null);
    api
      .gitStatus(activeDocId)
      .then((status) => {
        if (!cancelled) setGitStatus(status);
      })
      .catch((e) => {
        if (!cancelled) {
          setGitStatus(null);
          setGitError(e instanceof Error ? e.message : String(e));
        }
      })
      .finally(() => {
        if (!cancelled) setGitLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeDocId, gitRefreshSeq]);

  const openPalette = (mode: PaletteMode, initialQuery = "") => {
    setPalette({ open: true, mode, initialQuery });
  };
  const closePalette = () => setPalette((p) => ({ ...p, open: false }));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (palette.open) return;
      // 命令面板 / 快速打开在输入框聚焦时也允许触发。
      if (eventMatchesAppHotkey(e, hk.commandPalette) || e.key === "F1") {
        e.preventDefault();
        openPalette("commands");
        return;
      }
      if (eventMatchesAppHotkey(e, hk.quickOpen)) {
        e.preventDefault();
        openPalette("quick");
        return;
      }
      const el = e.target as HTMLElement | null;
      const editable =
        !!el &&
        (el.tagName === "INPUT" ||
          el.tagName === "TEXTAREA" ||
          el.tagName === "SELECT" ||
          el.isContentEditable);
      if (editable) return;
      if (eventMatchesAppHotkey(e, hk.newDoc)) {
        e.preventDefault();
        void onNewDoc();
      } else if (eventMatchesAppHotkey(e, hk.closeTab) && activeTab) {
        e.preventDefault();
        onCloseTab(activeTab.id);
      } else if (eventMatchesAppHotkey(e, hk.toggleSidebar)) {
        e.preventDefault();
        onToggleSidebar();
      } else if (eventMatchesAppHotkey(e, hk.togglePanel)) {
        e.preventDefault();
        onTogglePanel();
      } else if (eventMatchesAppHotkey(e, hk.toggleBrowser)) {
        e.preventDefault();
        onToggleBrowser();
      } else if (eventMatchesAppHotkey(e, hk.toggleRecording)) {
        e.preventDefault();
        onToggleRecording();
      } else if (eventMatchesAppHotkey(e, hk.openWelcome)) {
        e.preventDefault();
        onOpenWelcome();
      } else if (eventMatchesAppHotkey(e, hk.openGit)) {
        e.preventDefault();
        onSetPrimaryView("git");
        if (!sidebarOpen) onToggleSidebar();
      } else if (eventMatchesAppHotkey(e, hk.openPlugins)) {
        e.preventDefault();
        onSetPrimaryView("plugins");
        if (!sidebarOpen) onToggleSidebar();
      } else if (eventMatchesAppHotkey(e, hk.openSettings)) {
        e.preventDefault();
        onOpenSettings();
      } else if (eventMatchesAppHotkey(e, hk.toggleTheme)) {
        e.preventDefault();
        onToggleTheme();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    hk,
    palette.open,
    activeTab,
    sidebarOpen,
    onCloseTab,
    onNewDoc,
    onOpenSettings,
    onOpenWelcome,
    onSetPrimaryView,
    onToggleBrowser,
    onTogglePanel,
    onToggleRecording,
    onToggleSidebar,
    onToggleTheme,
  ]);

  const commandItems = useMemo<PaletteItem[]>(() => {
    const items: PaletteItem[] = [
      {
        id: "new-doc",
        label: "新建文档",
        group: "文件",
        icon: "plus",
        shortcut: prettyHotkey(hk.newDoc) || undefined,
        run: () => onNewDoc(),
      },
      {
        id: "welcome",
        label: "打开欢迎页",
        group: "导航",
        icon: "star",
        shortcut: prettyHotkey(hk.openWelcome) || undefined,
        run: onOpenWelcome,
      },
      {
        id: "settings",
        label: "打开设置",
        group: "导航",
        icon: "settings",
        shortcut: prettyHotkey(hk.openSettings) || undefined,
        run: () => onOpenSettings(),
      },
      {
        id: "source-control",
        label: "打开源代码管理",
        group: "Git",
        icon: "git",
        shortcut: prettyHotkey(hk.openGit) || undefined,
        run: () => onSetPrimaryView("git"),
      },
      {
        id: "toggle-browser",
        label: browserOpen ? "关闭内置浏览器" : "打开内置浏览器",
        group: "视图",
        icon: "monitor",
        shortcut: prettyHotkey(hk.toggleBrowser) || undefined,
        run: onToggleBrowser,
      },
      {
        id: "plugin-picker",
        label: "打开插件中心",
        group: "插件",
        icon: "app",
        shortcut: prettyHotkey(hk.openPlugins) || undefined,
        run: onOpenPluginPicker,
      },
    ];
    if (recordingId) {
      items.push({
        id: "stop-recording",
        label: "停止录制",
        group: "录制",
        icon: "stop",
        run: () => onStopRecording(),
      });
    } else {
      items.push({
        id: "start-recording",
        label: activeDocId ? "开始录制" : "开始录制（需先打开文档）",
        group: "录制",
        icon: "play",
        disabled: !activeDocId,
        run: () => (activeDocId ? onStartRecording(activeDocId) : undefined),
      });
    }
    items.push(
      {
        id: "toggle-theme",
        label: "切换浅色 / 深色主题",
        group: "外观",
        icon: theme === "dark" ? "star" : "settings",
        shortcut: prettyHotkey(hk.toggleTheme) || undefined,
        run: onToggleTheme,
      },
      {
        id: "toggle-sidebar",
        label: sidebarOpen ? "隐藏主侧栏" : "显示主侧栏",
        group: "视图",
        icon: "folder",
        shortcut: prettyHotkey(hk.toggleSidebar) || undefined,
        run: onToggleSidebar,
      },
      {
        id: "toggle-panel",
        label: panelOpen ? "隐藏底部面板" : "显示底部面板",
        group: "视图",
        icon: "monitor",
        shortcut: prettyHotkey(hk.togglePanel) || undefined,
        run: onTogglePanel,
      },
      {
        id: "open-plugins-view",
        label: "显示插件视图",
        group: "视图",
        icon: "app",
        shortcut: prettyHotkey(hk.openPlugins) || undefined,
        run: () => onSetPrimaryView("plugins"),
      },
    );
    if (activeTab) {
      items.push({
        id: "close-tab",
        label: `关闭标签：${activeTab.title}`,
        group: "视图",
        icon: "close",
        shortcut: prettyHotkey(hk.closeTab) || undefined,
        run: () => onCloseTab(activeTab.id),
      });
    }
    items.push({
      id: "onboarding",
      label: "打开首次使用引导",
      group: "帮助",
      icon: "guide",
      run: onOpenOnboarding,
    });
    return items;
  }, [
    activeDocId,
    activeTab,
    browserOpen,
    hk,
    onCloseTab,
    onNewDoc,
    onOpenOnboarding,
    onOpenPluginPicker,
    onOpenSettings,
    onOpenWelcome,
    onSetPrimaryView,
    onStartRecording,
    onStopRecording,
    onToggleBrowser,
    onTogglePanel,
    onToggleSidebar,
    onToggleTheme,
    panelOpen,
    recordingId,
    sidebarOpen,
    theme,
  ]);

  const quickItems = useMemo<PaletteItem[]>(() => {
    const items: PaletteItem[] = [];
    projects.forEach((p) => {
      items.push({
        id: `doc:${p.id}`,
        label: `打开文档：${p.title}`,
        group: "文档",
        icon: "doc",
        keywords: `${p.appName ?? ""} ${p.stepCount} 步`,
        run: () => onOpenProject(p.id),
      });
    });
    SETTINGS_CATEGORIES.forEach((c) => {
      items.push({
        id: `setting:${c.id}`,
        label: `打开设置：${c.label}`,
        group: "设置",
        icon: c.icon,
        keywords: c.desc,
        run: () => onOpenSettings(c.id),
      });
    });
    plugins.forEach((p) => {
      items.push({
        id: `plugin:${p.id}`,
        label: `运行插件：${p.name}`,
        group: "插件",
        icon: p.icon,
        keywords: p.desc,
        run: () => onOpenPlugin(p),
      });
    });
    items.push({
      id: "welcome",
      label: "打开欢迎页",
      group: "导航",
      icon: "star",
      run: onOpenWelcome,
    });
    return items;
  }, [onOpenPlugin, onOpenProject, onOpenSettings, onOpenWelcome, plugins, projects]);

  const showSidebar =
    sidebarOpen && (activeTab?.kind !== "doc" || primaryView !== "workspace");
  const activeActivity: PrimaryView = primaryView;
  const activeProject = projects.find((p) => p.id === activeDocId) ?? null;
  const gitChangeCount = gitStatus?.isRepo ? gitStatus.changes.length : 0;

  const issueItems = useMemo(() => {
    const list: { level: "warn" | "error" | "info"; text: string }[] = [];
    if (perms && !perms.available) {
      list.push({ level: "warn", text: "当前构建缺少捕获组件，录制功能不可用。" });
    } else if (perms && perms.available && !(perms.ax && perms.screen)) {
      list.push({ level: "warn", text: "系统授权尚未完成，请到设置 → 关于中重新检查。" });
    }
    if (!appSettings) list.push({ level: "info", text: "正在读取应用设置…" });
    return list;
  }, [appSettings, perms]);

  const panelTabs: { id: PanelTab; label: string; badge?: number }[] = [
    { id: "problems", label: "问题", badge: issueItems.length || undefined },
    { id: "output", label: "输出" },
    { id: "plan", label: "AI 计划" },
  ];

  const crumbs = activeTab?.kind === "settings"
    ? ["StepLens", "设置", categoryMeta(settingsCategory).label]
    : activeTab?.kind === "doc"
      ? ["StepLens", "文档", activeTab.title]
      : ["StepLens", "欢迎"];

  return (
    <div className="workbench">
      <WorkbenchTitleBar
        theme={theme}
        appHotkeys={hk}
        browserOpen={browserOpen}
        panelOpen={panelOpen}
        onOpenPalette={openPalette}
        onOpenWelcome={onOpenWelcome}
        onNewDoc={() => void onNewDoc()}
        onOpenSettings={() => onOpenSettings()}
        onOpenOnboarding={onOpenOnboarding}
        onToggleSidebar={onToggleSidebar}
        onTogglePanel={onTogglePanel}
        onToggleBrowser={onToggleBrowser}
        onToggleTheme={onToggleTheme}
      />

      <div className={`wb-body ${showSidebar ? "wb-body--sidebar-open" : ""}`}>
        <nav className="wb-activity" aria-label="活动栏">
          <div className="wb-activity-top">
            <button
              type="button"
              className={`wb-activity-item ${activeActivity === "workspace" ? "active" : ""}`}
              title="工作区 / 文档"
              aria-label="工作区 / 文档"
              aria-pressed={activeActivity === "workspace"}
              onClick={() => onSetPrimaryView("workspace")}
            >
              <Icon name="folder" size={20} />
            </button>
            <button
              type="button"
              className={`wb-activity-item ${activeActivity === "git" ? "active" : ""}`}
              title={gitChangeCount > 0 ? `源代码管理（${gitChangeCount} 处更改）` : "源代码管理"}
              aria-label="源代码管理"
              aria-pressed={activeActivity === "git"}
              onClick={() => onSetPrimaryView("git")}
            >
              <Icon name="git" size={20} />
              {gitChangeCount > 0 && (
                <span className="wb-activity-badge">
                  {gitChangeCount > 99 ? "99+" : gitChangeCount}
                </span>
              )}
            </button>
            <button
              type="button"
              className={`wb-activity-item ${activeActivity === "record" ? "active" : ""} ${
                recordingId ? "recording" : ""
              }`}
              title={recordingId ? "正在录制" : "录制"}
              aria-label={recordingId ? "正在录制" : "录制"}
              aria-pressed={activeActivity === "record"}
              onClick={() => onSetPrimaryView("record")}
            >
              <Icon name={recordingId ? "stop" : "play"} size={20} />
              {recordingId && <span className="wb-activity-rec-dot" />}
            </button>
            <button
              type="button"
              className={`wb-activity-item ${activeActivity === "plugins" ? "active" : ""}`}
              title="插件"
              aria-label="插件"
              aria-pressed={activeActivity === "plugins"}
              onClick={() => onSetPrimaryView("plugins")}
            >
              <Icon name="app" size={20} />
            </button>
          </div>
          <div className="wb-activity-bottom">
            <button
              type="button"
              className="wb-activity-item"
              title="首次使用引导"
              aria-label="首次使用引导"
              onClick={onOpenOnboarding}
            >
              <Icon name="guide" size={20} />
            </button>
            <button
              type="button"
              className={`wb-activity-item ${activeActivity === "settings" ? "active" : ""}`}
              title="设置"
              aria-label="设置"
              aria-pressed={activeActivity === "settings"}
              onClick={() => onOpenSettings()}
            >
              <Icon name="settings" size={20} />
            </button>
          </div>
        </nav>

        {showSidebar &&
          (activeActivity === "git" ? (
            <GitView
              projectId={activeDocId}
              projectTitle={activeProject?.title}
              status={gitStatus}
              loading={gitLoading}
              error={gitError}
              onRefresh={refreshGit}
              onStatus={setGitStatus}
              onLog={onLog}
            />
          ) : (
            <WorkbenchSidebar
              view={activeActivity}
              projects={projects}
              activeDocId={activeDocId}
              plugins={plugins}
              perms={perms}
              recordingId={recordingId}
              appSettings={appSettings}
              settingsCategory={settingsCategory}
              onOpenProject={onOpenProject}
              onDeleteProject={onDeleteProject}
              onNewDoc={onNewDoc}
              onStartRecording={onStartRecording}
              onStopRecording={onStopRecording}
              onOpenPlugin={onOpenPlugin}
              onOpenPluginPicker={onOpenPluginPicker}
              onSelectSettingsCategory={onSelectSettingsCategory}
              onOpenWelcome={onOpenWelcome}
            />
          ))}

        <div className="wb-main">
          <div className="wb-tabs" role="tablist" aria-label="编辑器标签">
            {tabs.map((tab) => {
              const active = tab.id === activeTab?.id;
              return (
                <div
                  key={tab.id}
                  role="tab"
                  tabIndex={active ? 0 : -1}
                  aria-selected={active}
                  className={`wb-tab ${active ? "active" : ""} wb-tab--${tab.kind}`}
                  title={tab.title}
                  onClick={() => onSelectTab(tab.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectTab(tab.id);
                    }
                  }}
                  onAuxClick={(e) => {
                    if (e.button === 1) onCloseTab(tab.id);
                  }}
                >
                  <Icon name={tabIcon(tab.kind)} size={13} />
                  <span className="wb-tab-title">{tab.title}</span>
                  <button
                    type="button"
                    className="wb-tab-close"
                    title="关闭标签"
                    aria-label={`关闭标签：${tab.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onCloseTab(tab.id);
                    }}
                  >
                    <Icon name="close" size={11} />
                  </button>
                </div>
              );
            })}
            <div className="wb-tabs-space" />
            <button
              type="button"
              className="wb-tabs-action"
              title="打开欢迎页"
              aria-label="打开欢迎页"
              onClick={onOpenWelcome}
            >
              <Icon name="star" size={14} />
            </button>
          </div>

          <div className="wb-breadcrumbs" aria-label="面包屑">
            {crumbs.map((c, i) => (
              <Fragment key={`${c}-${i}`}>
                {i > 0 && <span className="wb-breadcrumb-sep">›</span>}
                <span className={i === crumbs.length - 1 ? "wb-breadcrumb-current" : ""}>{c}</span>
              </Fragment>
            ))}
          </div>

          <section className="wb-editor-body" aria-label="编辑区">
            {children}
          </section>

          {panelOpen && (
            <section className="wb-panel" aria-label="底部面板">
              <div className="wb-panel-head">
                <div className="wb-panel-tabs" role="tablist" aria-label="面板标签">
                  {panelTabs.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={panelTab === t.id}
                      className={`wb-panel-tab ${panelTab === t.id ? "active" : ""}`}
                      onClick={() => onSetPanelTab(t.id)}
                    >
                      {t.label}
                      {!!t.badge && <span className="wb-panel-badge">{t.badge}</span>}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="wb-icon-btn"
                  title="收起面板 (Ctrl+J)"
                  aria-label="收起面板"
                  onClick={onTogglePanel}
                >
                  <Icon name="close" size={13} />
                </button>
              </div>
              <div className="wb-panel-body">
                {panelTab === "problems" && (
                  <div className="wb-panel-list">
                    {issueItems.length === 0 ? (
                      <div className="wb-panel-empty ok">
                        <Icon name="check" size={14} /> 未发现问题
                      </div>
                    ) : (
                      issueItems.map((it, i) => (
                        <div key={i} className={`wb-problem ${it.level}`}>
                          <Icon name={it.level === "info" ? "info" : "warning"} size={14} />
                          <span>{it.text}</span>
                        </div>
                      ))
                    )}
                  </div>
                )}
                {panelTab === "output" && (
                  <div className="wb-output" role="log" aria-label="输出">
                    {outputLog.length === 0 ? (
                      <div className="wb-panel-empty">暂无输出。新建文档、录制、切换主题等操作会记录在此。</div>
                    ) : (
                      outputLog.map((line) => (
                        <div key={line.id} className={`wb-output-line ${line.level ?? "info"}`}>
                          <span className="wb-output-time">{line.time}</span>
                          <span>{line.text}</span>
                        </div>
                      ))
                    )}
                  </div>
                )}
                {panelTab === "plan" && (
                  <div className="wb-panel-empty">
                    AI 自动生成计划将在此展示。请在欢迎页切换到「AI 自动生成」并提交需求。
                  </div>
                )}
              </div>
            </section>
          )}
        </div>

        {browserOpen && (
          <BrowserPanel
            toast={(t) => {
              onToast(t);
              onLog?.(t, "warn");
            }}
            onClose={onToggleBrowser}
            width={browserWidth}
            onWidthChange={setBrowserWidth}
            shortcut={prettyHotkey(hk.toggleBrowser)}
          />
        )}
      </div>

      <WorkbenchStatusBar
        activeTab={activeTab}
        recordingId={recordingId}
        perms={perms}
        pluginsCount={plugins.length}
        appVersion={appVersion}
        activeDocId={activeDocId}
        browserOpen={browserOpen}
        browserShortcut={prettyHotkey(hk.toggleBrowser)}
        onToggleBrowser={onToggleBrowser}
        onOpenRecord={() => {
          onSetPrimaryView("record");
          if (!sidebarOpen) onToggleSidebar();
        }}
        onOpenPlugins={() => {
          onSetPrimaryView("plugins");
          if (!sidebarOpen) onToggleSidebar();
        }}
        onOpenSettings={onOpenSettings}
      />

      {palette.open && (
        <CommandPalette
          mode={palette.mode}
          initialQuery={palette.initialQuery}
          onClose={closePalette}
          items={palette.mode === "commands" ? commandItems : quickItems}
        />
      )}

      {overlays}
    </div>
  );
}
