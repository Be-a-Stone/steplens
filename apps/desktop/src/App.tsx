import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  api,
  type DataInfo,
  type Document,
  type PermissionReport,
  type ProjectSummary,
  type Settings,
  type UpdateNotice,
} from "./api";
import { applyTheme } from "./theme";
import Home from "./components/Home";
import type { ComposerMode } from "./components/Composer";
import Editor from "./components/Editor";
import UpdateDialog from "./components/UpdateDialog";
import Onboarding from "./components/Onboarding";
import Logo from "./components/Logo";
import Icon from "./components/Icon";
import { defaultPlugins, loadLegacyEnabledPlugins, resolvePlugins, type PluginDef } from "./plugins";
import { AI_AUTOMATION_ENABLED } from "./edition";

type Route = { name: "home" } | { name: "editor"; id: string };

type Toast = { id: number; text: string };

export default function App() {
  const [route, setRoute] = useState<Route>({ name: "home" });
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [perms, setPerms] = useState<PermissionReport | null>(null);
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [updateNotice, setUpdateNotice] = useState<UpdateNotice | null>(null);
  const [appSettings, setAppSettings] = useState<Settings | null>(null);
  const [dataInfo, setDataInfo] = useState<DataInfo | null>(null);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [plugins, setPlugins] = useState<PluginDef[]>(() => defaultPlugins());
  const [pluginsLoaded, setPluginsLoaded] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(290);
  const [homeModeRequest, setHomeModeRequest] = useState<{ mode: ComposerMode; id: number } | null>(
    null,
  );
  const modeReqSeq = useRef(0);
  const toastSeq = useRef(0);

  useEffect(() => {
    let cancelled = false;
    api
      .loadPlugins()
      .then((ids) => {
        if (cancelled) return;
        if (Array.isArray(ids)) {
          setPlugins(resolvePlugins(ids));
          setPluginsLoaded(true);
        } else {
          // 从旧版 WebView localStorage 迁移一次到数据目录 plugins.json。
          const legacy = loadLegacyEnabledPlugins();
          setPlugins(legacy);
          setPluginsLoaded(true);
          api.savePlugins(legacy.map((p) => p.id)).catch(() => {});
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPlugins(loadLegacyEnabledPlugins());
          setPluginsLoaded(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!pluginsLoaded) return;
    api.savePlugins(plugins.map((p) => p.id)).catch(() => {});
  }, [plugins, pluginsLoaded]);

  const addPlugin = (p: PluginDef) =>
    setPlugins((prev) => (prev.some((x) => x.id === p.id) ? prev : [...prev, p]));

  const removePlugin = (id: string) =>
    setPlugins((prev) => prev.filter((p) => p.id !== id));

  const toast = useCallback((text: string) => {
    const id = ++toastSeq.current;
    setToasts((t) => [...t, { id, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 2800);
  }, []);

  const refresh = useCallback(async () => {
    try {
      setProjects(await api.listProjects());
    } catch (e) {
      toast(`读取项目失败：${e}`);
    }
  }, [toast]);

  const checkPerms = useCallback(async () => {
    try {
      setPerms(await api.checkPermissions());
    } catch {
      setPerms({ ax: false, screen: false, input: false, available: false, platform: "unknown" });
    }
  }, []);

  useEffect(() => {
    refresh();
    checkPerms();
    api
      .recordingActive()
      .then((active) => {
        if (active) toast("检测到录制仍在进行");
      })
      .catch(() => {});
    // 应用持久化主题；首次进入时弹出引导页（完成后写入 settings.onboardingCompleted）。
    api
      .getSettings()
      .then((s) => {
        setAppSettings(s);
        applyTheme(s.theme);
        if (!s.onboardingCompleted) {
          setShowOnboarding(true);
          api
            .getDataInfo()
            .then(setDataInfo)
            .catch(() => {});
        }
      })
      .catch(() => {});
    // 版本更新提示：仅当与上次已读版本不同时弹出一次。
    api
      .getUpdateNotice()
      .then((n) => {
        if (n) setUpdateNotice(n);
      })
      .catch(() => {});
  }, [refresh, checkPerms, toast]);

  const openOnboarding = useCallback(() => {
    api
      .getSettings()
      .then((s) => {
        setAppSettings(s);
        setShowOnboarding(true);
        return api.getDataInfo();
      })
      .then((info) => setDataInfo(info))
      .catch(() => {});
  }, []);

  const finishOnboarding = useCallback(
    (next: Settings, completed: boolean) => {
      setAppSettings(next);
      setShowOnboarding(false);
      toast(completed ? "引导已完成，可以在设置中重新查看" : "已跳过引导，可随时在设置中重新查看");
      checkPerms();
    },
    [toast, checkPerms],
  );

  // 录制事件：步骤新增 / 状态变化。
  useEffect(() => {
    const unStep = listen<{ count: number }>("sl://step-added", () => {
      // 正在录制时让编辑器知道去刷新文档。
      window.dispatchEvent(new CustomEvent("sl-step-added"));
    });
    const unStatus = listen<{ type: string; message?: string; reason?: string }>(
      "sl://recording-status",
      (e) => {
        const p = e.payload;
        if (p.type === "error" && p.message) toast(p.message);
        else if (p.type === "status" && p.message) toast(p.message);
        else if (p.type === "ended") {
          setRecordingId(null);
          window.dispatchEvent(new CustomEvent("sl-recording-ended"));
        }
      },
    );
    return () => {
      unStep.then((f) => f());
      unStatus.then((f) => f());
    };
  }, [toast]);

  // 屏幕标注保存结果提示。
  useEffect(() => {
    const un = listen<{ type: string; message?: string }>("sl://annotation-status", (e) => {
      if (e.payload.message) toast(e.payload.message);
    });
    return () => {
      un.then((f) => f());
    };
  }, [toast]);

  // AI 自动生成：进度与结果状态（便携版不包含该功能）。
  useEffect(() => {
    if (!AI_AUTOMATION_ENABLED) return;
    const un = listen<{ type: string; message?: string; kind?: string }>(
      "sl://auto-status",
      (e) => {
        const p = e.payload;
        if (p.type === "error") {
          toast(`自动生成失败：${p.message ?? p.kind ?? "未知错误"}`);
        } else if (p.type === "done") {
          toast("自动生成完成");
          refresh();
        }
      },
    );
    return () => {
      un.then((f) => f());
    };
  }, [toast, refresh]);

  const openProject = (id: string) => setRoute({ name: "editor", id });

  const create = async (title?: string) => {
    try {
      const name = title && title.trim() ? title.trim() : "未命名文档";
      const doc: Document = await api.createProject(name);
      await refresh();
      openProject(doc.id);
    } catch (e) {
      toast(`新建文档失败：${e}`);
    }
  };

  const remove = async (id: string) => {
    try {
      await api.deleteProject(id);
      await refresh();
      toast("已删除");
    } catch (e) {
      toast(`删除失败：${e}`);
    }
  };

  const startRec = async (id: string) => {
    try {
      await api.startRecording(id);
      setRecordingId(id);
    } catch (e) {
      toast(`开始录制失败：${e}`);
    }
  };

  const stopRec = async () => {
    await api.stopRecording();
    setRecordingId(null);
  };

  // 全局快捷键：Rust 侧注册，按下后发事件给主窗口处理。
  useEffect(() => {
    const un = listen<{ action: string }>("sl://hotkey", async (e) => {
      const action = e.payload.action;
      if (action === "stop") {
        if (recordingId) await stopRec();
        else await api.stopRecording();
      } else if (action === "start") {
        if (recordingId) return;
        if (route.name === "editor") await startRec(route.id);
        else toast("请先打开一个文档再开始录制");
      } else if (action === "new_doc") {
        if (recordingId) {
          toast("正在录制中，请先结束录制");
          return;
        }
        try {
          const doc: Document = await api.createProject("未命名文档");
          await refresh();
          openProject(doc.id);
          toast("已新建录制文档");
        } catch (err) {
          toast(`新建文档失败：${err}`);
        }
      } else if (action === "new_ai") {
        if (!AI_AUTOMATION_ENABLED) return;
        if (recordingId) {
          toast("正在录制中，请先结束录制");
          return;
        }
        setHomeModeRequest({ mode: "auto", id: ++modeReqSeq.current });
        setRoute({ name: "home" });
        toast("已进入 AI 自动生成");
      } else if (action === "toggle_window") {
        try {
          const w = getCurrentWindow();
          const visible = await w.isVisible();
          if (visible) {
            await w.hide();
          } else {
            await w.show();
            await w.setFocus();
          }
        } catch (err) {
          toast(`切换主窗口失败：${err}`);
        }
      }
    });
    return () => {
      un.then((f) => f());
    };
  }, [route, recordingId, toast]);

  // Windows 使用无边框窗口 + 自定义标题栏；macOS 保持原有 Overlay 标题栏。
  const isWindowsOS =
    typeof navigator !== "undefined" && /Windows/i.test(navigator.userAgent);

  const windowApi = () => {
    try {
      return getCurrentWindow();
    } catch {
      return null;
    }
  };
  const minimizeWindow = () => {
    const w = windowApi();
    if (w) w.minimize().catch(() => {});
  };
  const toggleMaximizeWindow = () => {
    const w = windowApi();
    if (w) w.toggleMaximize().catch(() => {});
  };
  const closeWindow = () => {
    const w = windowApi();
    if (w) w.close().catch(() => {});
  };

  return (
    <div className="app">
      <div className={`titlebar ${isWindowsOS ? "win" : "mac"}`}>
        <span className="brand" data-tauri-drag-region>
          <Logo size={16} />
          StepLens
        </span>
        {isWindowsOS && (
          <>
            <span
              className="titlebar-drag"
              data-tauri-drag-region
              onDoubleClick={toggleMaximizeWindow}
            />
            <div className="window-controls">
              <button
                className="win-btn"
                title="最小化"
                aria-label="最小化窗口"
                onClick={minimizeWindow}
              >
                <Icon name="minus" size={15} />
              </button>
              <button
                className="win-btn"
                title="最大化 / 还原"
                aria-label="最大化或还原窗口"
                onClick={toggleMaximizeWindow}
              >
                <Icon name="square" size={13} />
              </button>
              <button
                className="win-btn close"
                title="关闭"
                aria-label="关闭窗口"
                onClick={closeWindow}
              >
                <Icon name="close" size={15} />
              </button>
            </div>
          </>
        )}
      </div>

      {showOnboarding && appSettings ? (
        <Onboarding
          settings={appSettings}
          dataInfo={dataInfo}
          onDone={finishOnboarding}
          toast={toast}
        />
      ) : route.name === "home" ? (
        <Home
          projects={projects}
          perms={perms}
          recordingId={recordingId}
          onOpen={openProject}
          onCreate={create}
          onDelete={remove}
          onRecheck={checkPerms}
          toast={toast}
          railCollapsed={railCollapsed}
          onToggleRail={() => setRailCollapsed((v) => !v)}
          plugins={plugins}
          onAddPlugin={addPlugin}
          onRemovePlugin={removePlugin}
          sidebarWidth={sidebarWidth}
          onSidebarWidthChange={setSidebarWidth}
          modeRequest={homeModeRequest}
          onOpenOnboarding={openOnboarding}
        />
      ) : (
        <Editor
          id={route.id}
          recording={recordingId === route.id}
          onBack={() => {
            setRoute({ name: "home" });
            refresh();
          }}
          onStartRec={startRec}
          onStopRec={stopRec}
          toast={toast}
        />
      )}

      {toasts.map((t) => (
        <div key={t.id} className="toast">
          {t.text}
        </div>
      ))}

      {updateNotice && !showOnboarding && (
        <UpdateDialog
          version={updateNotice.version}
          body={updateNotice.body}
          onClose={() => {
            api.ackUpdate(updateNotice.version).catch(() => {});
            setUpdateNotice(null);
          }}
        />
      )}
    </div>
  );
}