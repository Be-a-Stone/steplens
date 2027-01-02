import { Fragment, useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import { api, type AppVersionInfo, type BrowserSolution, type DataDirChangeResult, type DataDirValidation, type DataInfo, type EnvCheck, type ExportFormat, type InstallProgress, type InstallResult, type McpStatus, type ScreenControlEnv, type Settings, type Theme, type UpdateCheck, type UpdateProgress } from "../api";
import { applyTheme } from "../theme";
import HotkeyRecorder, { findHotkeyConflict, isMacPlatform, modifierHintText } from "./HotkeyRecorder";
import {
  APP_HOTKEY_ROWS,
  findAppHotkeyConflict,
  findCrossHotkeyConflict,
} from "../appHotkeys";
import Icon from "./Icon";
import InfoTip from "./InfoTip";
import { categoryMeta, type SettingsCategory } from "./settingsCategories";
import { AI_AUTOMATION_ENABLED } from "../edition";

type Props = {
  category: SettingsCategory;
  onClose: () => void;
  toast: (t: string) => void;
  onOpenOnboarding?: () => void;
  /// 外部主题切换等场景下递增，用于重新读取设置。
  reloadKey?: number;
};

const THEME_OPTIONS: [Theme, string][] = [
  ["system", "跟随系统"],
  ["light", "浅色"],
  ["dark", "深色"],
];

const EXPORT_FORMAT_OPTIONS: [ExportFormat, string][] = [
  ["html", "HTML 分享页"],
  ["markdown", "Markdown"],
  ["both", "HTML + Markdown"],
  ["docx", "Word 文档（.docx）"],
  ["pdf", "PDF（.pdf）"],
];

const BROWSER_OPTIONS: [BrowserSolution, string][] = [
  ["builtin", "内置浏览器"],
  ["system", "系统默认浏览器"],
];

type HotkeyKey = keyof Settings["hotkeys"];

const ALL_HOTKEY_ROWS: { key: HotkeyKey; label: string; placeholder: string; placeholderMac: string }[] = [
  { key: "start", label: "开始录制", placeholder: "Ctrl+Shift+F9", placeholderMac: "Command+Shift+F9" },
  { key: "stop", label: "结束录制", placeholder: "Ctrl+Shift+F10", placeholderMac: "Command+Shift+F10" },
  { key: "newDoc", label: "新建录制文档", placeholder: "Ctrl+Shift+F8", placeholderMac: "Command+Shift+F8" },
  { key: "newAi", label: "新建 AI 文档", placeholder: "Ctrl+Shift+F7", placeholderMac: "Command+Shift+F7" },
  { key: "toggleWindow", label: "显示/隐藏主窗口", placeholder: "Ctrl+Shift+F11", placeholderMac: "Command+Shift+F11" },
  { key: "annotate", label: "屏幕标注", placeholder: "Ctrl+Shift+F6", placeholderMac: "Command+Shift+F6" },
];

const HOTKEY_ROWS = ALL_HOTKEY_ROWS.filter((row) => AI_AUTOMATION_ENABLED || row.key !== "newAi");

function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0 B";
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(2)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${Math.round(n)} B`;
}

const PROXY_MODE_OPTIONS: [Settings["network"]["proxyMode"], string][] = [
  ["none", "不使用代理（直连）"],
  ["system", "使用系统代理"],
  ["manual", "手动代理配置"],
  ["pac", "使用自动配置脚本"],
];

/// 更新说明：轻量 Markdown 渲染（与版本更新弹窗一致的标题 / 列表样式）。
function ReleaseNotes({ body }: { body: string }) {
  const nodes: ReactNode[] = [];
  let list: string[] = [];
  const flushList = () => {
    if (list.length) {
      nodes.push(
        <ul className="update-list" key={`ul-${nodes.length}`}>
          {list.map((t, i) => (
            <li key={i}>{t}</li>
          ))}
        </ul>,
      );
      list = [];
    }
  };
  body.split("\n").forEach((raw, idx) => {
    const line = raw.trimEnd();
    if (line.startsWith("- ")) {
      list.push(line.slice(2));
      return;
    }
    flushList();
    if (line.startsWith("## [")) return;
    if (line.startsWith("### ")) {
      nodes.push(
        <h4 className="update-h4" key={idx}>
          {line.slice(4).trim()}
        </h4>,
      );
    } else if (line.startsWith("## ")) {
      nodes.push(
        <h3 className="update-h3" key={idx}>
          {line.slice(3).trim()}
        </h3>,
      );
    } else if (line.trim() !== "") {
      nodes.push(<p key={idx}>{line}</p>);
    }
  });
  flushList();
  return (
    <div className="version-notes">
      <div className="version-notes-head">更新内容</div>
      <div className="update-body">{nodes}</div>
    </div>
  );
}

/// 单项环境检测结果卡片：明确展示可用/不可用、路径、版本或缺失提示；缺失时提供快速安装。
function EnvCard({
  check,
  toolKey,
  progress,
  result,
  installing,
  onInstall,
}: {
  check: EnvCheck;
  toolKey?: "computer_use" | "windows_cli";
  progress?: InstallProgress;
  result?: InstallResult;
  installing?: boolean;
  onInstall?: (tool: "computer_use" | "windows_cli") => void;
}) {
  return (
    <div className={`env-card ${check.available ? "ok" : "bad"}`}>
      <div className="env-card-head">
        <span className="env-dot">
          <Icon name={check.available ? "check" : "warning"} size={13} />
        </span>
        <strong>{check.name}</strong>
        <span className={`env-badge ${check.available ? "ok" : "bad"}`}>
          {check.available ? "可用" : "不可用"}
        </span>
      </div>
      <p className="env-msg">{check.message}</p>
      {(check.path || check.version) && (
        <div className="env-meta">
          {check.path && (
            <span>
              <b>路径</b>
              <code>{check.path}</code>
            </span>
          )}
          {check.version && (
            <span>
              <b>版本</b>
              <code>{check.version}</code>
            </span>
          )}
        </div>
      )}
      {!check.available && check.hint && <p className="env-hint">提示：{check.hint}</p>}
      {!check.available && toolKey && onInstall && (
        <div className="install-box">
          {installing && progress && !progress.done && (
            <div className="install-progress">
              <div className="install-progress-track">
                <span style={{ width: `${Math.max(4, Math.min(100, progress.percent))}%` }} />
              </div>
              <span>
                {progress.message}
                {progress.percent > 0 ? `（${progress.percent}%）` : ""}
              </span>
            </div>
          )}
          {!installing && result && !result.available && (
            <p className="env-error">安装/配置失败：{result.message}</p>
          )}
          {!installing && result && result.available && (
            <p className="version-downloaded">
              已安装并自动配置：<code>{result.path}</code>
              {result.version ? `（版本 ${result.version}）` : ""}
            </p>
          )}
          <button
            className="btn small primary with-icon"
            onClick={() => onInstall(toolKey)}
            disabled={installing}
          >
            <Icon name="download" size={14} />
            {installing ? "正在安装并配置…" : "快速安装并自动配置"}
          </button>
        </div>
      )}
    </div>
  );
}

/// 设置详情：只显示当前分类；同一组件内维护整份 Settings，切换分类保留未保存输入。
export default function SettingsPanel({ category, onClose, toast, onOpenOnboarding, reloadKey = 0 }: Props) {
  const [s, setS] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [env, setEnv] = useState<ScreenControlEnv | null>(null);
  const [envBusy, setEnvBusy] = useState(false);
  const [envError, setEnvError] = useState<string | null>(null);
  const [browserCheck, setBrowserCheck] = useState<EnvCheck | null>(null);
  const [browserCheckBusy, setBrowserCheckBusy] = useState(false);
  const [browserCheckError, setBrowserCheckError] = useState<string | null>(null);
  const [versionInfo, setVersionInfo] = useState<AppVersionInfo | null>(null);
  const [dataInfo, setDataInfo] = useState<DataInfo | null>(null);
  const [pendingDataDir, setPendingDataDir] = useState("");
  const [dataValidation, setDataValidation] = useState<DataDirValidation | null>(null);
  const [migrateData, setMigrateData] = useState(true);
  const [storageBusy, setStorageBusy] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [dataChange, setDataChange] = useState<DataDirChangeResult | null>(null);
  const [updateResult, setUpdateResult] = useState<UpdateCheck | null>(null);
  const [updateBusy, setUpdateBusy] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [downloadBusy, setDownloadBusy] = useState(false);
  const [downloadedPath, setDownloadedPath] = useState<string | null>(null);
  const [updateProgress, setUpdateProgress] = useState<UpdateProgress | null>(null);
  const [toolProgress, setToolProgress] = useState<Record<string, InstallProgress>>({});
  const [toolResults, setToolResults] = useState<Record<string, InstallResult>>({});
  const [installBusy, setInstallBusy] = useState<string | null>(null);
  const [mcp, setMcp] = useState<McpStatus | null>(null);
  const [mcpBusy, setMcpBusy] = useState(false);
  const [mcpError, setMcpError] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoadError(null);
    api
      .getSettings()
      .then(setS)
      .catch((e) => {
        setLoadError(String(e));
        toast(`读取设置失败：${e}`);
      });
  }, [toast]);

  useEffect(() => {
    load();
  }, [load, reloadKey]);

  const checkEnv = useCallback(() => {
    setEnvBusy(true);
    setEnvError(null);
    api
      .checkScreenControlEnv()
      .then(setEnv)
      .catch((e) => {
        setEnvError(String(e));
        toast(`环境检测失败：${e}`);
      })
      .finally(() => setEnvBusy(false));
  }, [toast]);

  useEffect(() => {
    const un = listen<InstallProgress>("sl://tool-install-progress", (e) => {
      const p = e.payload;
      setToolProgress((prev) => ({ ...prev, [p.tool]: p }));
    });
    return () => {
      un.then((f) => f());
    };
  }, []);

  useEffect(() => {
    const un = listen<UpdateProgress>("sl://update-progress", (e) => {
      setUpdateProgress(e.payload);
    });
    return () => {
      un.then((f) => f());
    };
  }, []);

  const refreshMcp = useCallback(() => {
    setMcpError(null);
    api
      .mcpStatus()
      .then(setMcp)
      .catch((e) => setMcpError(String(e)));
  }, []);

  useEffect(() => {
    if (AI_AUTOMATION_ENABLED && category === "screen") {
      checkEnv();
      refreshMcp();
    }
  }, [category, checkEnv, refreshMcp]);

  const installTool = async (tool: "computer_use" | "windows_cli") => {
    setInstallBusy(tool);
    setToolResults((prev) => {
      const next = { ...prev };
      delete next[tool];
      return next;
    });
    setToolProgress((prev) => ({
      ...prev,
      [tool]: {
        tool,
        phase: "checking",
        message: "准备安装…",
        percent: 2,
        done: false,
        ok: null,
        path: null,
        version: null,
        error: null,
      },
    }));
    try {
      const res = await api.installScreenTool(tool);
      setToolResults((prev) => ({ ...prev, [tool]: res }));
      toast(res.message);
      await checkEnv();
    } catch (e) {
      const msg = String(e);
      setToolResults((prev) => ({
        ...prev,
        [tool]: { tool, available: false, path: null, version: null, message: msg },
      }));
      setToolProgress((prev) => {
        const old = prev[tool];
        return {
          ...prev,
          [tool]: {
            tool,
            phase: "error",
            message: msg,
            percent: old?.percent ?? 0,
            done: true,
            ok: false,
            path: null,
            version: null,
            error: msg,
          },
        };
      });
      toast(`安装失败：${msg}`);
    } finally {
      setInstallBusy(null);
    }
  };

  const toggleMcp = async (action: "start" | "stop") => {
    setMcpBusy(true);
    setMcpError(null);
    try {
      const res = action === "start" ? await api.mcpStart() : await api.mcpStop();
      setMcp(res);
      toast(action === "start" ? "MCP 服务已启动" : "MCP 服务已停止");
    } catch (e) {
      setMcpError(String(e));
      toast(`MCP 服务操作失败：${e}`);
    } finally {
      setMcpBusy(false);
    }
  };

  const copyMcpConfig = async () => {
    try {
      await api.mcpCopyConfig();
      toast("MCP 连接配置已复制到剪贴板");
    } catch (e) {
      toast(`复制失败：${e}`);
    }
  };

  useEffect(() => {
    if (!AI_AUTOMATION_ENABLED || category !== "ai" || !s) return;
    let cancelled = false;
    setBrowserCheck(null);
    setBrowserCheckError(null);
    setBrowserCheckBusy(true);
    api
      .checkBrowserControl(s.browser)
      .then((res) => {
        if (!cancelled) setBrowserCheck(res);
      })
      .catch((e) => {
        if (!cancelled) setBrowserCheckError(String(e));
      })
      .finally(() => {
        if (!cancelled) setBrowserCheckBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [category, s?.browser]);

  const recheckBrowser = useCallback(() => {
    if (!s) return;
    setBrowserCheckBusy(true);
    setBrowserCheckError(null);
    api
      .checkBrowserControl(s.browser)
      .then(setBrowserCheck)
      .catch((e) => setBrowserCheckError(String(e)))
      .finally(() => setBrowserCheckBusy(false));
  }, [s]);

  useEffect(() => {
    if ((category !== "version" && category !== "about") || versionInfo) return;
    api
      .getAppVersion()
      .then(setVersionInfo)
      .catch(() => {});
  }, [category, versionInfo]);

  useEffect(() => {
    if ((category !== "about" && category !== "storage") || dataInfo) return;
    api
      .getDataInfo()
      .then(setDataInfo)
      .catch(() => {});
  }, [category, dataInfo]);

  const refreshDataInfo = useCallback(() => {
    api
      .getDataInfo()
      .then(setDataInfo)
      .catch(() => {});
  }, []);

  const runValidateDataDir = async (path: string) => {
    const trimmed = path.trim();
    if (!trimmed) {
      setDataValidation(null);
      return;
    }
    try {
      const res = await api.validateDataDir(trimmed);
      setDataValidation(res);
    } catch (e) {
      setDataValidation({
        path: trimmed,
        valid: false,
        exists: false,
        writable: false,
        sameAsCurrent: false,
        sameAsDefault: false,
        hasExistingData: false,
        nonEmpty: false,
        warnings: [],
        message: `校验失败：${String(e)}`,
      });
    }
  };

  const chooseDataDir = async () => {
    try {
      const picked = await open({
        directory: true,
        title: "选择 StepLens 数据存放目录",
        defaultPath: pendingDataDir || dataInfo?.dataDir || undefined,
      });
      if (!picked || Array.isArray(picked)) return;
      const dir = String(picked);
      setStorageError(null);
      setDataChange(null);
      setPendingDataDir(dir);
      await runValidateDataDir(dir);
    } catch (e) {
      setStorageError(`选择目录失败：${String(e)}`);
    }
  };

  const applyDataDir = async (target: string, migrate: boolean) => {
    setStorageBusy(true);
    setStorageError(null);
    try {
      const res = await api.setDataDir(target, migrate);
      setDataChange(res);
      setPendingDataDir("");
      setDataValidation(null);
      refreshDataInfo();
      toast(res.message);
    } catch (e) {
      const msg = String(e);
      setStorageError(msg);
      toast(`保存数据目录失败：${msg}`);
    } finally {
      setStorageBusy(false);
    }
  };

  const saveDataDir = async () => {
    const target = pendingDataDir.trim();
    if (!target) {
      toast("请先选择新的数据存放目录");
      return;
    }
    const v = dataValidation && dataValidation.path === target ? dataValidation : null;
    if (v && !v.valid) {
      toast(v.message);
      return;
    }
    if (migrateData && v?.hasExistingData) {
      toast("目标目录已包含 StepLens 数据：请取消迁移后切换，或选择空目录");
      return;
    }
    await applyDataDir(target, migrateData);
  };

  const restoreDefaultDataDir = async () => {
    if (!dataInfo || dataInfo.dataDir === dataInfo.defaultDataDir) return;
    await applyDataDir(dataInfo.defaultDataDir, migrateData);
  };

  const restartApp = async () => {
    try {
      await api.restartApp();
    } catch (e) {
      toast(`重启失败，请手动关闭并重新打开应用：${e}`);
    }
  };

  const copyDiagnostics = async () => {
    if (!dataInfo) return;
    const lines = [
      `StepLens v${dataInfo.currentVersion}`,
      `运行形态：${dataInfo.edition === "installer" ? "安装版" : "便携版"}（build=${dataInfo.buildVariant}）`,
      `程序路径：${dataInfo.exePath}`,
      `数据目录：${dataInfo.dataDir}`,
      `默认数据目录：${dataInfo.defaultDataDir}`,
      dataInfo.configuredDataDir ? `已配置数据目录（重启生效）：${dataInfo.configuredDataDir}` : "",
      `项目目录：${dataInfo.projectsDir}`,
      `设置文件：${dataInfo.settingsPath}`,
      `插件配置：${dataInfo.pluginsPath}`,
      `WebView 数据：${dataInfo.webviewDataDir ?? (isMacPlatform() ? "由系统 WebKit 管理" : "—")}`,
    ].filter(Boolean);
    try {
      await api.copyText(lines.join("\n"));
      toast("诊断信息已复制到剪贴板");
    } catch (e) {
      toast(`复制诊断信息失败：${e}`);
    }
  };

  const openDataDir = async () => {
    if (!dataInfo) return;
    try {
      await api.revealPath(dataInfo.dataDir);
    } catch (e) {
      toast(`打开数据目录失败：${e}`);
    }
  };

  const openReleasePage = async (url: string) => {
    try {
      await api.openExternal(url);
      toast("已在浏览器打开 Release 页面");
    } catch (e) {
      toast(`打开页面失败：${e}`);
    }
  };

  const openDownloadUrl = async (url: string) => {
    try {
      await api.openExternal(url);
      toast("已在浏览器打开下载链接");
    } catch (e) {
      toast(`打开下载链接失败：${e}`);
    }
  };

  const openRepository = async () => {
    try {
      await api.openExternal("https://github.com/Be-a-Stone/steplens");
      toast("已在浏览器打开 GitHub 仓库，欢迎点个 Star");
    } catch (e) {
      toast(`打开仓库失败：${e}`);
    }
  };

  const handleCheckUpdate = async () => {
    setUpdateBusy(true);
    setUpdateError(null);
    setDownloadedPath(null);
    setUpdateProgress(null);
    try {
      const res = await api.checkUpdate();
      setUpdateResult(res);
      setVersionInfo({ currentVersion: res.currentVersion, edition: res.edition });
    } catch (e) {
      const msg = String(e);
      setUpdateError(`检查更新失败：${msg}`);
      toast(`检查更新失败：${msg}`);
    } finally {
      setUpdateBusy(false);
    }
  };

  const handleDownloadUpdate = async () => {
    if (!updateResult?.downloadUrl || !updateResult.downloadName) return;
    setDownloadBusy(true);
    setUpdateError(null);
    setDownloadedPath(null);
    setUpdateProgress(null);
    try {
      const path = await api.downloadUpdate(updateResult.downloadUrl, updateResult.downloadName);
      setDownloadedPath(path);
    } catch (e) {
      const msg = String(e);
      setUpdateError(`下载或安装更新失败：${msg}`);
      toast(`更新失败：${msg}`);
      setUpdateProgress(null);
    } finally {
      setDownloadBusy(false);
    }
  };

  if (!s) {
    return (
      <div className="settings-page">
        <div className="settings-panel">
          {loadError ? (
            <div className="settings-error">
              <Icon name="warning" size={20} />
              <p>读取设置失败：{loadError}</p>
              <button className="btn small" onClick={load}>
                重试
              </button>
            </div>
          ) : (
            <div className="settings-loading">正在读取设置…</div>
          )}
        </div>
      </div>
    );
  }

  const setAi = (patch: Partial<Settings["ai"]>) => setS({ ...s, ai: { ...s.ai, ...patch } });
  const setHk = (patch: Partial<Settings["hotkeys"]>) =>
    setS({ ...s, hotkeys: { ...s.hotkeys, ...patch } });
  const setAppHk = (patch: Partial<Settings["appHotkeys"]>) =>
    setS({ ...s, appHotkeys: { ...s.appHotkeys, ...patch } });
  const setOverlay = (patch: Partial<Settings["overlay"]>) =>
    setS({ ...s, overlay: { ...s.overlay, ...patch } });
  const setNetwork = (patch: Partial<Settings["network"]>) =>
    setS({ ...s, network: { ...s.network, ...patch } });
  const hotkeyConflict = findHotkeyConflict(
    HOTKEY_ROWS.map((row) => ({ label: row.label, value: s.hotkeys[row.key] })),
  );
  const appHotkeyConflict = findAppHotkeyConflict(
    APP_HOTKEY_ROWS.map((row) => ({ label: row.label, value: s.appHotkeys[row.key] })),
  );
  const crossHotkeyConflict = findCrossHotkeyConflict(
    APP_HOTKEY_ROWS.map((row) => ({ label: row.label, value: s.appHotkeys[row.key] })),
    HOTKEY_ROWS.map((row) => ({ label: row.label, value: s.hotkeys[row.key] })),
  );

  const selected = s.ai.prompts.find((p) => p.id === s.ai.promptId) ?? s.ai.prompts[0];
  const setPromptBody = (body: string) => {
    if (!selected) return;
    const prompts = s.ai.prompts.map((p) => (p.id === selected.id ? { ...p, body } : p));
    setAi({ prompts });
  };

  const save = async () => {
    if (s.network.proxyMode === "manual") {
      const host = s.network.manualHost.trim();
      if (!host) {
        toast("手动代理配置无效：请填写代理地址");
        return;
      }
      const port = Number(s.network.manualPort);
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        toast("手动代理配置无效：端口必须在 1–65535 之间");
        return;
      }
      if (s.network.manualUsername.includes("@") || s.network.manualPassword.includes("@")) {
        toast("手动代理配置无效：用户名或密码不能包含 @ 字符");
        return;
      }
      if (s.network.manualUsername.trim().includes(":")) {
        toast("手动代理配置无效：用户名不能包含 : 字符");
        return;
      }
    }
    if (s.network.proxyMode === "pac") {
      const url = s.network.pacUrl.trim();
      if (!url) {
        toast("自动配置脚本无效：请填写 PAC 脚本地址");
        return;
      }
      if (!/^https?:\/\//i.test(url)) {
        toast("自动配置脚本无效：地址需以 http:// 或 https:// 开头");
        return;
      }
    }
    const conflict = hotkeyConflict ?? appHotkeyConflict ?? crossHotkeyConflict;
    if (conflict) {
      toast(conflict);
      return;
    }
    setBusy(true);
    try {
      await api.saveSettings(s);
      applyTheme(s.theme);
      toast("设置已保存");
      onClose();
    } catch (e) {
      toast(`保存失败：${e}`);
    } finally {
      setBusy(false);
    }
  };

  const meta = categoryMeta(category);
  const currentVersion = updateResult?.currentVersion ?? versionInfo?.currentVersion ?? "";
  const edition = updateResult?.edition ?? versionInfo?.edition;
  let section: ReactNode = null;

  switch (category) {
    case "appearance":
      section = (
        <section className="settings-sec">
          <div className="settings-sec-head">
            <Icon name="settings" size={15} />
            <h4>主题</h4>
          </div>
          <div className="seg-inline">
            {THEME_OPTIONS.map(([value, label]) => (
              <label key={value} className={s.theme === value ? "on" : ""}>
                <input
                  type="radio"
                  checked={s.theme === value}
                  onChange={() => setS({ ...s, theme: value })}
                />
                {label}
              </label>
            ))}
          </div>
          <InfoTip content="保存后立即生效；跟随系统时随系统明暗自动切换。" label="主题说明" />
        </section>
      );
      break;

    case "overlay":
      section = (
        <section className="settings-sec">
          <div className="settings-sec-head">
            <Icon name="monitor" size={15} />
            <h4>录制悬浮窗</h4>
          </div>
          <label className="settings-check">
            <input
              type="checkbox"
              checked={s.overlay.enabled}
              onChange={(e) => setOverlay({ enabled: e.target.checked })}
            />
            录制时显示悬浮球（主窗口自动隐藏到系统托盘）
          </label>
          <div className="settings-subsec">
            <div className="settings-sec-head">
              <Icon name="square" size={15} />
              <h4>悬浮球展示</h4>
            </div>
            <label className="settings-check">
              <input
                type="checkbox"
                checked={s.overlay.showElapsed}
                onChange={(e) => setOverlay({ showElapsed: e.target.checked })}
              />
              显示已录制时长
            </label>
            <label className="settings-check">
              <input
                type="checkbox"
                checked={s.overlay.showSteps}
                onChange={(e) => setOverlay({ showSteps: e.target.checked })}
              />
              显示已记录的步骤数量
            </label>
          </div>
          <div className="settings-subsec">
            <div className="settings-sec-head">
              <Icon name="crop" size={15} />
              <h4>自动贴边</h4>
            </div>
            <label className="settings-check">
              <input
                type="checkbox"
                checked={s.overlay.autoSnap}
                onChange={(e) => setOverlay({ autoSnap: e.target.checked })}
              />
              一段时间未使用后自动吸附到屏幕边缘
            </label>
            <div className="settings-grid">
              <label>贴边等待时长</label>
              <div className="settings-row">
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={s.overlay.snapDelaySecs}
                  disabled={!s.overlay.autoSnap}
                  onChange={(e) => {
                    const raw = Number(e.target.value);
                    const next = Number.isFinite(raw) ? Math.max(1, Math.min(60, Math.round(raw))) : 5;
                    setOverlay({ snapDelaySecs: next });
                  }}
                />
                <span className="settings-unit">秒</span>
              </div>
            </div>
          </div>
          <InfoTip
            label="悬浮球说明"
            content="悬浮球在录制期间置顶显示且不会进入录制截图、不计入步骤；短按暂停/继续按钮切换录制暂停，长按结束按钮约 0.7 秒结束录制。修改保存后即时生效。"
          />
        </section>
      );
      break;

    case "export":
      section = (
        <section className="settings-sec">
          <div className="settings-sec-head">
            <Icon name="export" size={15} />
            <h4>导出设置</h4>
          </div>
          <div className="settings-grid">
            <label>导出位置</label>
            <div className="settings-row">
              <input
                type="text"
                value={s.exportDir}
                placeholder="系统下载文件夹"
                onChange={(e) => setS({ ...s, exportDir: e.target.value })}
              />
              <button
                className="btn small with-icon"
                onClick={async () => {
                  const dir = await open({
                    directory: true,
                    title: "选择默认导出位置",
                    defaultPath: s.exportDir || undefined,
                  });
                  if (dir && !Array.isArray(dir)) setS({ ...s, exportDir: dir as string });
                }}
              >
                <Icon name="folder" size={14} />
                选择
              </button>
            </div>
            <label>默认保存格式</label>
            <select
              value={s.exportFormat}
              onChange={(e) => setS({ ...s, exportFormat: e.target.value as ExportFormat })}
            >
              {EXPORT_FORMAT_OPTIONS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <InfoTip
            label="导出设置说明"
            content="导出时默认使用该位置与格式，仍可在导出对话框改选其它文件夹或格式。"
          />
        </section>
      );
      break;

    case "storage":
      section = (
        <section className="settings-sec">
          <div className="settings-sec-head">
            <Icon name="folder" size={15} />
            <h4>数据存放位置</h4>
            <button
              className="btn small ghost with-icon env-recheck"
              onClick={() => {
                refreshDataInfo();
                toast("已刷新数据目录信息");
              }}
              disabled={storageBusy}
            >
              <Icon name="refresh" size={14} />
              刷新
            </button>
          </div>
          <div className="version-card">
            <div className="version-row">
              <span>当前数据目录</span>
              <code>{dataInfo?.dataDir ?? "读取中…"}</code>
            </div>
            <div className="version-row">
              <span>默认数据目录</span>
              <code>{dataInfo?.defaultDataDir ?? "读取中…"}</code>
            </div>
            <div className="version-row">
              <span>项目 / 设置 / 插件</span>
              <code>{dataInfo ? `${dataInfo.projectsDir} · ${dataInfo.settingsPath} · ${dataInfo.pluginsPath}` : "读取中…"}</code>
            </div>
            <div className="version-row">
              <span>WebView 数据</span>
              <code>
                {dataInfo?.webviewDataDir ??
                  (isMacPlatform() ? "由系统 WebKit 管理（不随数据目录迁移）" : "—")}
              </code>
            </div>
          </div>
          <div className="version-actions about-data-actions">
            <button
              type="button"
              className="btn small ghost with-icon"
              onClick={openDataDir}
              disabled={!dataInfo}
            >
              <Icon name="folder" size={14} />
              打开当前数据目录
            </button>
          </div>
          <InfoTip
            label="数据目录说明"
            content={
              isMacPlatform()
                ? "设置、项目、截图与插件配置都会存放在该目录下；WebView 数据由系统 WebKit 管理，不随数据目录迁移。安装版默认位于 ~/Library/Application Support/StepLens，可在下方选择新的目录并迁移现有数据。"
                : "设置、项目、插件配置与 WebView 数据都会存放在该目录下；Windows 安装版默认位于程序安装目录下的 StepLensData/（与 StepLens.exe 同级子目录），旧版位于 %APPDATA%\\StepLens 的数据会在首次启动时自动迁移；可在下方选择新的目录并迁移现有数据。"
            }
          />

          {(dataChange || (dataInfo?.configuredDataDir && dataInfo.configuredDataDir !== dataInfo.dataDir)) && (
            <div className="storage-restart-box" role="status">
              <div>
                <b>数据目录设置已保存，重启后生效</b>
                <p>
                  {dataChange?.message ??
                    `已配置新的数据目录：${dataInfo?.configuredDataDir}。重启 StepLens 后将改用该目录。`}
                </p>
              </div>
              <div className="version-actions">
                <button
                  className="btn small primary with-icon"
                  onClick={restartApp}
                  disabled={storageBusy}
                >
                  <Icon name="refresh" size={14} />
                  立即重启 StepLens
                </button>
                <button
                  className="btn small ghost"
                  onClick={() => setDataChange(null)}
                  disabled={storageBusy}
                >
                  稍后重启
                </button>
              </div>
            </div>
          )}

          <div className="settings-subsec">
            <div className="settings-sec-head">
              <Icon name="folder" size={15} />
              <h4>更改数据目录</h4>
            </div>
            <div className="storage-dir-row">
              <input
                type="text"
                readOnly
                value={pendingDataDir}
                placeholder="尚未选择新目录，点击右侧「选择文件夹…」"
                aria-label="新的数据目录"
              />
              <button
                type="button"
                className="btn small with-icon"
                onClick={chooseDataDir}
                disabled={storageBusy}
              >
                <Icon name="folder" size={14} />
                选择文件夹…
              </button>
              <button
                type="button"
                className="btn small ghost with-icon"
                onClick={() => pendingDataDir && runValidateDataDir(pendingDataDir)}
                disabled={storageBusy || !pendingDataDir}
              >
                <Icon name="check" size={14} />
                校验路径
              </button>
            </div>
            {dataValidation && (
              <div className={`storage-validation ${dataValidation.valid ? "ok" : "bad"}`}>
                <div className="storage-validation-head">
                  <Icon name={dataValidation.valid ? "check" : "warning"} size={14} />
                  <b>{dataValidation.valid ? "目录可用" : "目录不可用"}</b>
                  <span>{dataValidation.message}</span>
                </div>
                <div className="storage-validation-meta">
                  <span>存在：{dataValidation.exists ? "是" : "否"}</span>
                  <span>可写：{dataValidation.writable ? "是" : "否"}</span>
                  <span>已有 StepLens 数据：{dataValidation.hasExistingData ? "是" : "否"}</span>
                  {dataValidation.sameAsDefault && <span>默认目录</span>}
                </div>
                {dataValidation.warnings.length > 0 && (
                  <ul className="storage-validation-warnings">
                    {dataValidation.warnings.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <label className="settings-check storage-migrate-check">
              <input
                type="checkbox"
                checked={migrateData}
                onChange={(e) => setMigrateData(e.target.checked)}
                disabled={storageBusy}
              />
              同时把现有项目、设置、插件与工具数据迁移到新目录（推荐）
            </label>
            <InfoTip
              label="数据迁移说明"
              content={
                isMacPlatform()
                  ? "迁移会复制数据到新目录并校验，确认成功后写入配置；旧目录数据会保留，可在确认新目录正常后手动删除。WebView 数据由系统 WebKit 管理，不随数据目录迁移。目标目录已包含 StepLens 数据时不能覆盖迁移，可取消勾选后直接切换读取该目录已有数据。"
                  : "迁移会复制数据到新目录并校验，确认成功后写入配置；旧目录数据会保留，可在确认新目录正常后手动删除。WebView 缓存不迁移，将在新目录下重新生成。目标目录已包含 StepLens 数据时不能覆盖迁移，可取消勾选后直接切换读取该目录已有数据。"
              }
            />
            {storageError && <p className="env-error">操作失败：{storageError}</p>}
            <div className="version-actions storage-actions">
              <button
                type="button"
                className="btn primary small with-icon"
                onClick={saveDataDir}
                disabled={
                  storageBusy ||
                  !pendingDataDir.trim() ||
                  (!!dataValidation && dataValidation.path === pendingDataDir.trim() && !dataValidation.valid)
                }
              >
                <Icon name="check" size={14} />
                {storageBusy ? "处理中…" : "保存数据目录设置"}
              </button>
              {dataInfo && dataInfo.dataDir !== dataInfo.defaultDataDir && (
                <button
                  type="button"
                  className="btn small ghost with-icon"
                  onClick={restoreDefaultDataDir}
                  disabled={storageBusy}
                >
                  <Icon name="refresh" size={14} />
                  恢复默认位置
                </button>
              )}
            </div>
          </div>
        </section>
      );
      break;

    case "annotation":
      section = (
        <section className="settings-sec">
          <div className="settings-sec-head">
            <Icon name="crop" size={15} />
            <h4>自动圈选形状</h4>
          </div>
          <div className="seg-inline">
            <label className={s.annotationShape === "circle" ? "on" : ""}>
              <input
                type="radio"
                checked={s.annotationShape === "circle"}
                onChange={() => setS({ ...s, annotationShape: "circle" })}
              />
              圆形
            </label>
            <label className={s.annotationShape === "square" ? "on" : ""}>
              <input
                type="radio"
                checked={s.annotationShape === "square"}
                onChange={() => setS({ ...s, annotationShape: "square" })}
              />
              方形
            </label>
          </div>
          <InfoTip
            label="自动圈选形状说明"
            content="录制时自动圈出被点控件的形状，编辑器与导出同步生效。"
          />
        </section>
      );
      break;

    case "ai":
      section = (
        <section className="settings-sec">
          <div className="settings-sec-head">
            <Icon name="sparkles" size={15} />
            <h4>AI 文案</h4>
          </div>
          <label className="settings-check">
            <input
              type="checkbox"
              checked={s.ai.enabled}
              onChange={(e) => setAi({ enabled: e.target.checked })}
            />
            启用 AI 生成标题与说明（录制结束后自动，失败回退规则文案）
          </label>
          <div className="settings-grid">
            <label>Endpoint</label>
            <input
              type="text"
              value={s.ai.endpoint}
              placeholder="https://api.deepseek.com/v1/chat/completions"
              onChange={(e) => setAi({ endpoint: e.target.value })}
            />
            <label>API Key</label>
            <input
              type="password"
              value={s.ai.apiKey}
              placeholder="DeepSeek API Key（sk-...）"
              onChange={(e) => setAi({ apiKey: e.target.value })}
            />
            <label>Model</label>
            <input
              type="text"
              value={s.ai.model}
              placeholder="deepseek-chat"
              onChange={(e) => setAi({ model: e.target.value })}
            />
          </div>
          {AI_AUTOMATION_ENABLED && (
          <div className="settings-subsec">
            <div className="settings-sec-head">
              <Icon name="app" size={15} />
              <h4>浏览器</h4>
              <button
                className="btn small ghost with-icon env-recheck"
                onClick={recheckBrowser}
                disabled={browserCheckBusy}
              >
                <Icon name="refresh" size={14} />
                {browserCheckBusy ? "检测中…" : "重新检测"}
              </button>
            </div>
            <div className="seg-inline">
              {BROWSER_OPTIONS.map(([value, label]) => (
                <label key={value} className={s.browser === value ? "on" : ""}>
                  <input
                    type="radio"
                    checked={s.browser === value}
                    onChange={() => setS({ ...s, browser: value })}
                  />
                  {label}
                </label>
              ))}
            </div>
            {browserCheckError ? (
              <p className="env-error">控制插件检测失败：{browserCheckError}</p>
            ) : !browserCheck ? (
              <p className="settings-hint">正在检测当前方案的控制插件…</p>
            ) : (
              <div className="env-card-wrap">
                <EnvCard check={browserCheck} />
              </div>
            )}
            <InfoTip
              label="浏览器方案说明"
              content="网页步骤将使用所选浏览器执行；系统默认浏览器需要安装对应的 StepLens 浏览器控制扩展才能被自动操控。"
            />
          </div>
          )}
          <div className="settings-subsec">
            <div className="settings-sec-head">
              <Icon name="doc" size={15} />
              <h4>提示词模板</h4>
            </div>
            <select value={s.ai.promptId} onChange={(e) => setAi({ promptId: e.target.value })}>
              {s.ai.prompts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <textarea
              className="settings-prompt"
              value={selected?.body ?? ""}
              onChange={(e) => setPromptBody(e.target.value)}
            />
            <InfoTip
              label="提示词模板说明"
              content={<>所选模板作为系统提示词；要求模型返回 {"{title, description}"} JSON。</>}
            />
          </div>
        </section>
      );
      break;

    case "screen":
      if (!AI_AUTOMATION_ENABLED) break;
      section = (
        <section className="settings-sec">
          <div className="settings-sec-head">
            <Icon name="monitor" size={15} />
            <h4>屏幕操控环境</h4>
            <button
              className="btn small ghost with-icon env-recheck"
              onClick={checkEnv}
              disabled={envBusy}
            >
              <Icon name="refresh" size={14} />
              {envBusy ? "检测中…" : "重新检测"}
            </button>
          </div>
          <InfoTip
            label="桌面步骤执行顺序说明"
            content="AI 自动生成的桌面步骤按优先级执行：computer-use（agent-desktop）→ Windows CLI（wincli）→ 内置 Windows UI Automation 兜底。"
          />
          {envError ? (
            <div className="settings-error env-error">
              <Icon name="warning" size={18} />
              <p>环境检测失败：{envError}</p>
              <button className="btn small" onClick={checkEnv} disabled={envBusy}>
                重试
              </button>
            </div>
          ) : !env ? (
            <div className="settings-loading">正在检测屏幕操控环境…</div>
          ) : (
            <div className="env-list">
              <EnvCard
                check={env.computerUse}
                toolKey="computer_use"
                progress={toolProgress.computer_use}
                result={toolResults.computer_use}
                installing={installBusy === "computer_use"}
                onInstall={installTool}
              />
              <EnvCard
                check={env.windowsCli}
                toolKey="windows_cli"
                progress={toolProgress.windows_cli}
                result={toolResults.windows_cli}
                installing={installBusy === "windows_cli"}
                onInstall={installTool}
              />
            </div>
          )}
          <InfoTip
            label="环境变量与安装说明"
            content="computer-use 可通过环境变量 STEPLENS_COMPUTER_USE_BIN 指定路径；Windows CLI 可通过 STEPLENS_WINDOWS_CLI_BIN 指定路径。快速安装会将工具安装到应用数据目录并自动写入环境变量与用户 PATH。环境检测结果不会写入设置文件，切换页面或点击「重新检测」即可刷新。"
          />

          <div className="settings-subsec mcp-subsec">
            <div className="settings-sec-head">
              <Icon name="app" size={15} />
              <h4>MCP 服务（Agent 接入）</h4>
              <button
                className="btn small ghost with-icon env-recheck"
                onClick={refreshMcp}
                disabled={mcpBusy}
              >
                <Icon name="refresh" size={14} />
                刷新状态
              </button>
            </div>
            <InfoTip
              label="MCP 服务说明"
              content="开启后，本机其他 agent 可通过 MCP（HTTP）连接 StepLens，调用屏幕截图与本机软件操控工具。"
            />
            {mcpError && <p className="env-error">MCP 服务错误：{mcpError}</p>}
            {!mcp ? (
              <div className="settings-loading">正在读取 MCP 服务状态…</div>
            ) : (
              <>
                <div className="version-card mcp-card">
                  <div className="version-row">
                    <span>服务状态</span>
                    <span className={`version-badge ${mcp.running ? "ok" : "idle"}`}>
                      {mcp.running ? "运行中" : "已停止"}
                    </span>
                  </div>
                  <div className="version-row">
                    <span>服务地址</span>
                    <code>{mcp.url}</code>
                  </div>
                  <div className="version-row">
                    <span>可用工具</span>
                    <span className="mcp-tools">{mcp.tools.join(" · ")}</span>
                  </div>
                </div>
                <div className="version-actions">
                  {mcp.running ? (
                    <button
                      className="btn small ghost"
                      onClick={() => toggleMcp("stop")}
                      disabled={mcpBusy}
                    >
                      {mcpBusy ? "处理中…" : "停止服务"}
                    </button>
                  ) : (
                    <button
                      className="btn small primary with-icon"
                      onClick={() => toggleMcp("start")}
                      disabled={mcpBusy}
                    >
                      <Icon name="play" size={14} />
                      {mcpBusy ? "启动中…" : "启动服务"}
                    </button>
                  )}
                  <button className="btn small with-icon" onClick={copyMcpConfig}>
                    <Icon name="doc" size={14} />
                    复制连接配置
                  </button>
                </div>
                <pre className="mcp-config">{mcp.configJson}</pre>
                <InfoTip
                  label="MCP 连接配置说明"
                  content={
                    <>
                      连接配置可直接用于支持 HTTP MCP 的客户端（例如 Claude Code：claude mcp add --transport
                      http stepslens {mcp.url}）。服务仅监听 127.0.0.1，停止服务后端口立即释放。
                    </>
                  }
                />
              </>
            )}
          </div>
        </section>
      );
      break;

    case "version":
      section = (
        <section className="settings-sec">
          <div className="settings-sec-head">
            <Icon name="download" size={15} />
            <h4>版本检测</h4>
            <button
              className="btn small ghost with-icon env-recheck"
              onClick={handleCheckUpdate}
              disabled={updateBusy || downloadBusy}
            >
              <Icon name="refresh" size={14} />
              {updateBusy ? "检测中…" : "检查更新"}
            </button>
          </div>
          <div className="version-card">
            <div className="version-row">
              <span>当前版本</span>
              <code>{currentVersion ? `v${currentVersion}` : "读取中…"}</code>
            </div>
            <div className="version-row">
              <span>运行形态</span>
              <span className={`version-edition ${edition ?? ""}`}>
                {edition === "installer" ? "安装版" : edition === "portable" ? "便携版" : "检测中…"}
              </span>
            </div>
            <div className="version-row">
              <span>最新版本</span>
              <code>{updateResult?.latestVersion ? `v${updateResult.latestVersion}` : "—"}</code>
            </div>
            <div className="version-row">
              <span>更新状态</span>
              {!updateResult ? (
                <span className="version-badge idle">未检测</span>
              ) : updateResult.hasUpdate ? (
                <span className="version-badge new">发现新版本</span>
              ) : (
                <span className="version-badge ok">已是最新版本</span>
              )}
            </div>
          </div>
          {updateResult?.edition === "portable" && (
            <InfoTip
              label="便携版更新说明"
              content="便携版仅提供只读版本检查：不会自动下载或安装。下载新版便携版后退出应用，替换当前 exe 即可；项目、设置与插件配置保存在 exe 同级的 StepLensData 目录中。"
            />
          )}
          {updateResult?.hasUpdate && updateResult.releaseNotes && (
            <ReleaseNotes body={updateResult.releaseNotes} />
          )}
          {updateResult?.hasUpdate && updateResult.downloadUrl && (
            <div className="version-update-box">
              <div>
                {updateResult.edition === "portable" ? (
                  <>
                    发现新版本 <strong>v{updateResult.latestVersion}</strong>，可手动下载 Windows 便携版：
                    <code>{updateResult.downloadName}</code>
                  </>
                ) : (
                  <>
                    发现新版本 <strong>v{updateResult.latestVersion}</strong>，可下载并自动安装{" "}
                    {isMacPlatform() ? "macOS 安装包（DMG）" : "Windows 安装包"}：
                    <code>{updateResult.downloadName}</code>
                  </>
                )}
              </div>
              <div className="version-actions">
                {updateResult.edition === "portable" ? (
                  <button
                    className="btn primary small with-icon"
                    onClick={() => updateResult.downloadUrl && openDownloadUrl(updateResult.downloadUrl)}
                  >
                    <Icon name="download" size={14} />
                    下载便携版
                  </button>
                ) : (
                  <button
                    className="btn primary small with-icon"
                    onClick={handleDownloadUpdate}
                    disabled={downloadBusy}
                  >
                    <Icon name="download" size={14} />
                    {downloadBusy ? "正在下载并安装…" : "下载并安装新版本"}
                  </button>
                )}
                <button
                  className="btn small ghost"
                  onClick={() => openReleasePage(updateResult.releaseUrl)}
                >
                  查看 Release 页面
                </button>
              </div>
              {updateResult.edition !== "portable" &&
                updateProgress &&
                (updateProgress.phase === "downloading" ||
                  updateProgress.phase === "downloaded" ||
                  updateProgress.phase === "installing") && (
                  <div className="update-progress">
                    <div className="update-progress-head">
                      <span>
                        {updateProgress.phase === "downloading"
                          ? "正在下载更新包…"
                          : updateProgress.phase === "downloaded"
                            ? "下载完成"
                            : "正在启动安装程序…"}
                      </span>
                      <span>
                        {updateProgress.percent != null
                          ? `${updateProgress.percent.toFixed(0)}%`
                          : ""}
                      </span>
                    </div>
                    <div
                      className={`update-progress-track ${
                        updateProgress.percent == null ? "indeterminate" : ""
                      }`}
                    >
                      <span
                        style={
                          updateProgress.percent != null
                            ? { width: `${Math.max(2, Math.min(100, updateProgress.percent))}%` }
                            : undefined
                        }
                      />
                    </div>
                    <div className="update-progress-meta">
                      <span>
                        {formatBytes(updateProgress.downloaded)}
                        {updateProgress.total
                          ? ` / ${formatBytes(updateProgress.total)}`
                          : ""}
                      </span>
                      {updateProgress.message && <span>{updateProgress.message}</span>}
                    </div>
                  </div>
                )}
              {downloadedPath && updateProgress?.phase !== "installing" && (
                <p className="version-downloaded">
                  安装包已保存到：<code>{downloadedPath}</code>
                </p>
              )}
            </div>
          )}
          {updateResult?.hasUpdate && !updateResult.downloadUrl && updateResult.message && (
            <p className="env-hint">提示：{updateResult.message}</p>
          )}
          {updateError && <p className="env-error">{updateError}</p>}
          <InfoTip
            label="版本更新说明"
            content={
              <>
                安装版点击「检查更新」会访问 GitHub Releases 比较版本并展示更新说明；下载更新包后会校验 SHA256，再启动安装程序覆盖更新并重启应用。便携版仅提供只读版本检查、更新说明与便携版下载链接，不自动安装。
                {isMacPlatform() &&
                  " macOS 安装版（.app）会下载通用 DMG，应用退出后自动挂载并将新版本替换到当前 .app 位置后重新打开；产物为本地自签名、未做 Apple 公证，首次启动若被系统拦截，需在「系统设置 → 隐私与安全性」中允许。"}
              </>
            }
          />
        </section>
      );
      break;

    case "network":
      section = (
        <section className="settings-sec">
          <div className="settings-sec-head">
            <Icon name="app" size={15} />
            <h4>网络配置</h4>
          </div>
          <InfoTip
            label="网络配置说明"
            content="以下代理设置将用于版本检查、更新包下载、AI 文案与屏幕操控工具下载等网络请求，保存后即时生效。"
          />
          <div className="seg-inline network-mode">
            {PROXY_MODE_OPTIONS.map(([value, label]) => (
              <label key={value} className={s.network.proxyMode === value ? "on" : ""}>
                <input
                  type="radio"
                  name="proxy-mode"
                  checked={s.network.proxyMode === value}
                  onChange={() => setNetwork({ proxyMode: value })}
                />
                {label}
              </label>
            ))}
          </div>
          {s.network.proxyMode === "manual" && (
            <div className="settings-grid network-grid">
              <label>代理协议</label>
              <select
                value={s.network.manualProtocol}
                onChange={(e) => setNetwork({ manualProtocol: e.target.value })}
              >
                <option value="http">HTTP 代理（支持 HTTPS 目标）</option>
              </select>
              <label>代理地址</label>
              <input
                type="text"
                value={s.network.manualHost}
                placeholder="127.0.0.1 或 proxy.example.com"
                onChange={(e) => setNetwork({ manualHost: e.target.value })}
              />
              <label>端口</label>
              <input
                type="number"
                min={1}
                max={65535}
                value={s.network.manualPort || ""}
                placeholder="8080"
                onChange={(e) => setNetwork({ manualPort: Number(e.target.value) || 0 })}
              />
              <label>用户名</label>
              <input
                type="text"
                value={s.network.manualUsername}
                placeholder="可选"
                autoComplete="off"
                onChange={(e) => setNetwork({ manualUsername: e.target.value })}
              />
              <label>密码</label>
              <input
                type="password"
                value={s.network.manualPassword}
                placeholder="可选"
                autoComplete="new-password"
                onChange={(e) => setNetwork({ manualPassword: e.target.value })}
              />
            </div>
          )}
          {s.network.proxyMode === "pac" && (
            <div className="settings-grid network-grid">
              <label>PAC 脚本地址</label>
              <input
                type="text"
                value={s.network.pacUrl}
                placeholder="https://example.com/proxy.pac"
                onChange={(e) => setNetwork({ pacUrl: e.target.value })}
              />
            </div>
          )}
          <InfoTip
            label="代理模式说明"
            content={
              <>
                {s.network.proxyMode === "none" &&
                  "不使用代理，所有网络请求直接连接目标服务器。"}
                {s.network.proxyMode === "system" &&
                  (isMacPlatform()
                    ? "读取环境变量代理设置（HTTPS_PROXY / HTTP_PROXY / ALL_PROXY）；未设置时直连。"
                    : "读取并使用系统代理设置（Windows 系统代理 / 自动配置脚本）；解析失败时请求会返回明确错误。")}
                {s.network.proxyMode === "manual" &&
                  "手动指定 HTTP 代理地址与端口（可填写用户名/密码进行 Basic 认证）；HTTP 代理同时支持通过 CONNECT 访问 HTTPS 目标。"}
                {s.network.proxyMode === "pac" &&
                  "填写自动配置脚本（.pac）地址，系统会按目标 URL 解析出实际代理；脚本无法获取或解析失败时请求会返回明确错误。"}
              </>
            }
          />
        </section>
      );
      break;

    case "hotkeys":
      section = (
        <section className="settings-sec">
          <div className="settings-sec-head">
            <Icon name="keyboard" size={15} />
            <h4>全局快捷键</h4>
          </div>
          <div className="settings-grid">
            {HOTKEY_ROWS.map((row) => (
              <Fragment key={row.key}>
                <label>{row.label}</label>
                <HotkeyRecorder
                  value={s.hotkeys[row.key]}
                  onChange={(value) => setHk({ [row.key]: value } as Partial<Settings["hotkeys"]>)}
                  ariaLabel={`录制${row.label}的快捷键`}
                />
              </Fragment>
            ))}
          </div>
          {hotkeyConflict && <p className="env-error">{hotkeyConflict}</p>}
          {crossHotkeyConflict && <p className="env-error">{crossHotkeyConflict}</p>}
          <InfoTip
            label="全局快捷键录制说明"
            content={
              <>
                点击快捷键框进入监听，直接按下新的组合键即可（Esc 取消，Backspace 清除并停用）；需包含{" "}
                {modifierHintText()} 中的至少一个修饰键或为功能键。
                {isMacPlatform()
                  ? "快捷键显示采用 macOS 习惯（⌘ Command、⌥ Option、⌃ Control、⇧ Shift），保存后立即生效。"
                  : "各快捷键不能使用相同组合，保存后立即生效。"}
              </>
            }
          />
          <InfoTip
            label="全局快捷键行为说明"
            content={
              <>
                <p><b>开始录制</b>：在编辑器中对当前文档开始录制；未打开文档时提示先新建或打开文档。</p>
                <p><b>结束录制</b>：停止当前录制并保存步骤；未在录制时忽略。</p>
                <p><b>新建录制文档</b>：任意页面新建「未命名文档」并进入编辑器；录制进行中时提示先结束录制。</p>
                {AI_AUTOMATION_ENABLED && (
                  <p><b>新建 AI 文档</b>：回到主页并切换到「AI 自动生成」模式准备输入需求；录制进行中时提示先结束录制。</p>
                )}
                <p><b>显示/隐藏主窗口</b>：主窗口可见时隐藏；已隐藏时显示并聚焦。</p>
                <p><b>屏幕标注</b>：仅在录制中可用；按下后截取当前屏幕并进入标注编辑，保存后作为当前文档的新步骤（屏幕标注）。未录制时按下会给出提示。</p>
              </>
            }
          />
          <InfoTip
            label="全局快捷键生效范围说明"
            content="全局快捷键由系统级热键服务注册，应用未聚焦或主窗口隐藏时同样生效；应用内快捷键请在「设置 → 应用内快捷键」中单独配置。"
          />
        </section>
      );
      break;

    case "appHotkeys":
      section = (
        <section className="settings-sec">
          <div className="settings-sec-head">
            <Icon name="guide" size={15} />
            <h4>应用内快捷键</h4>
          </div>
          <div className="settings-grid app-hotkey-grid">
            {APP_HOTKEY_ROWS.map((row) => (
              <Fragment key={row.key}>
                <label title={row.desc}>
                  {row.label}
                  <small>{row.desc}</small>
                </label>
                <HotkeyRecorder
                  value={s.appHotkeys[row.key]}
                  onChange={(value) =>
                    setAppHk({ [row.key]: value } as Partial<Settings["appHotkeys"]>)
                  }
                  ariaLabel={`录制${row.label}的应用内快捷键`}
                />
              </Fragment>
            ))}
          </div>
          {appHotkeyConflict && <p className="env-error">{appHotkeyConflict}</p>}
          {crossHotkeyConflict && <p className="env-error">{crossHotkeyConflict}</p>}
          <InfoTip
            label="应用内快捷键说明"
            content={
              <>
                应用内快捷键仅在 StepLens 主窗口聚焦时生效，不会注册为系统级热键。点击快捷键框进入监听，直接按下新的组合键（Esc
                取消，Backspace 清除并停用）；需包含 {modifierHintText()}{" "}
                中的至少一个修饰键或为功能键。保存后立即生效，并与全局快捷键一起做冲突校验（两类之间也不能重复）。
              </>
            }
          />
          <InfoTip
            label="应用内快捷键行为说明"
            content={
              <>
                {APP_HOTKEY_ROWS.map((row) => (
                  <p key={row.key}>
                    <b>{row.label}</b>：{row.desc}
                  </p>
                ))}
              </>
            }
          />
        </section>
      );
      break;

    case "about":
      section = (
        <section className="settings-sec">
          <div className="settings-sec-head">
            <Icon name="info" size={15} />
            <h4>关于</h4>
          </div>
          <div className="version-card">
            <div className="version-row">
              <span>当前版本</span>
              <code>{currentVersion ? `v${currentVersion}` : "读取中…"}</code>
            </div>
            <div className="version-row">
              <span>运行形态</span>
              <span className={`version-edition ${edition ?? ""}`}>
                {edition === "installer" ? "安装版" : edition === "portable" ? "便携版" : "检测中…"}
                {dataInfo ? `（${dataInfo.buildVariant}）` : ""}
              </span>
            </div>
            <div className="version-row">
              <span>项目</span>
              <span className="about-repo-name">StepLens</span>
            </div>
          </div>

          <div className="version-card about-data-card">
            <div className="version-row">
              <span>数据目录</span>
              <code>{dataInfo?.dataDir ?? "读取中…"}</code>
            </div>
            <div className="version-row">
              <span>项目目录</span>
              <code>{dataInfo?.projectsDir ?? "读取中…"}</code>
            </div>
            <div className="version-row">
              <span>设置 / 插件</span>
              <code>{dataInfo ? `${dataInfo.settingsPath} · ${dataInfo.pluginsPath}` : "读取中…"}</code>
            </div>
            <div className="version-row">
              <span>WebView 数据</span>
              <code>
                {dataInfo
                  ? (dataInfo.webviewDataDir ??
                    (isMacPlatform() ? "由系统 WebKit 管理" : "系统默认"))
                  : "读取中…"}
              </code>
            </div>
            {dataInfo && (
              <InfoTip
                label="数据目录说明"
                content={
                  dataInfo.edition === "portable"
                    ? "便携版默认数据位于 exe 同级 StepLensData/（可用 STEPLENS_DATA_DIR 覆盖），设置、项目、插件配置与 WebView 数据均与安装版隔离；可在「设置 → 数据与存储」中更改数据目录并迁移数据。保留手动录制、编辑导出、内置插件与可选 AI 文案，不含 AI 自动生成 / 屏幕操控 / MCP。"
                    : isMacPlatform()
                      ? "安装版默认数据位于 ~/Library/Application Support/StepLens，保存完整功能；可在「设置 → 数据与存储」中更改数据目录并迁移数据。WebView 数据由系统 WebKit 管理，不随数据目录迁移。"
                      : "Windows 安装版默认数据位于程序安装目录下的 StepLensData/（与 StepLens.exe 同级子目录），保存完整功能；旧版位于 %APPDATA%\\StepLens 的数据会在首次启动时自动迁移。可在「设置 → 数据与存储」中更改数据目录并迁移数据。"
                }
              />
            )}
          </div>
          <div className="version-actions about-data-actions">
            <button
              type="button"
              className="btn small ghost with-icon"
              onClick={copyDiagnostics}
              disabled={!dataInfo}
            >
              <Icon name="doc" size={14} />
              复制诊断信息
            </button>
            <button
              type="button"
              className="btn small ghost with-icon"
              onClick={openDataDir}
              disabled={!dataInfo}
            >
              <Icon name="folder" size={14} />
              打开数据目录
            </button>
            {onOpenOnboarding && (
              <button
                type="button"
                className="btn small ghost with-icon"
                onClick={onOpenOnboarding}
              >
                <Icon name="guide" size={14} />
                重新查看引导
              </button>
            )}
          </div>
          <div className="about-star-card">
            <div className="about-star-main">
              <span className="about-star-icon">
                <Icon name="star" size={20} />
              </span>
              <div>
                <b>项目制作不易，请点个 Star</b>
                <p>如果 StepLens 对你有帮助，欢迎到 GitHub 仓库点亮 Star，支持项目持续更新。</p>
              </div>
            </div>
            <button type="button" className="btn primary with-icon about-star-btn" onClick={openRepository}>
              <Icon name="star" size={14} />
              前往 GitHub 点 Star
            </button>
            <p className="about-repo-link">
              仓库：<code>Be-a-Stone/steplens</code>
            </p>
          </div>
        </section>
      );
      break;
  }

  return (
    <>
      <div className="settings-page">
        <div className="settings-panel">
          <header className="settings-head">
            <div>
              <div className="settings-title-row">
                <h3>{meta.label}</h3>
                <InfoTip content={meta.desc} label={`${meta.label}说明`} />
              </div>
            </div>
            <button className="btn small ghost with-icon" onClick={onClose}>
              <Icon name="arrowLeft" size={14} />
              返回主页
            </button>
          </header>

          <div className="settings-inline-body" key={category}>
            {section}
          </div>

          {category !== "about" && category !== "storage" && (
            <footer className="modal-foot settings-foot">
              <button className="btn ghost" onClick={onClose} disabled={busy}>
                取消
              </button>
              <button className="btn primary" onClick={save} disabled={busy}>
                {busy ? "保存中…" : "保存设置"}
              </button>
            </footer>
          )}
        </div>
      </div>

    </>
  );
}