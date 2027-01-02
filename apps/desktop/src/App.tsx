import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  api,
  type Document,
  type DataInfo,
  type PermissionReport,
  type ProjectSummary,
  type Settings,
  type UpdateNotice,
} from "./api";
import { applyTheme } from "./theme";
import Home from "./components/Home";
import type { ComposerMode } from "./components/Composer";
import Editor from "./components/Editor";
import SettingsPanel from "./components/SettingsPanel";
import UpdateDialog from "./components/UpdateDialog";
import Onboarding from "./components/Onboarding";
import PluginPicker from "./components/PluginPicker";
import PluginRunner from "./components/PluginRunner";
import {
  DEFAULT_SETTINGS_CATEGORY,
  type SettingsCategory,
} from "./components/settingsCategories";
import { defaultPlugins, loadLegacyEnabledPlugins, resolvePlugins, type PluginDef } from "./plugins";
import { AI_AUTOMATION_ENABLED } from "./edition";
import { defaultAppHotkeys } from "./appHotkeys";
import Workbench, {
  type OutputLogLine,
  type PanelTab,
  type PrimaryView,
  type WorkbenchTab,
} from "./workbench/Workbench";
import GitInitPrompt from "./workbench/GitInitPrompt";

type Toast = { id: number; text: string };

type PendingCreate =
  | { kind: "create"; title?: string }
  | { kind: "existing"; projectId: string; title?: string };

const WELCOME_TAB: WorkbenchTab = { id: "welcome", kind: "welcome", title: "欢迎" };
const SETTINGS_TAB: WorkbenchTab = { id: "settings", kind: "settings", title: "设置" };

export default function App() {
  const [tabs, setTabs] = useState<WorkbenchTab[]>([WELCOME_TAB]);
  const [activeTabId, setActiveTabId] = useState("welcome");
  const [primaryView, setPrimaryView] = useState<PrimaryView>("workspace");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [panelOpen, setPanelOpen] = useState(false);
  const [browserOpen, setBrowserOpen] = useState(false);
  const [panelTab, setPanelTab] = useState<PanelTab>("problems");
  const [outputLog, setOutputLog] = useState<OutputLogLine[]>([]);
  const logSeq = useRef(0);
  const [settingsCategory, setSettingsCategory] =
    useState<SettingsCategory>(DEFAULT_SETTINGS_CATEGORY);
  const [settingsFormKey, setSettingsFormKey] = useState(0);
  const [showPluginPicker, setShowPluginPicker] = useState(false);
  const [activePlugin, setActivePlugin] = useState<PluginDef | null>(null);
  const [appVersion, setAppVersion] = useState("");
  const [pendingCreate, setPendingCreate] = useState<PendingCreate | null>(null);

  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [perms, setPerms] = useState<PermissionReport | null>(null);
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [updateNotice, setUpdateNotice] = useState<UpdateNotice | null>(null);
  const [appSettings, setAppSettings] = useState<Settings | null>(null);
  const [dataInfo, setDataInfo] = useState<DataInfo | null>(null);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [plugins, setPlugins] = useState<PluginDef[]>(() => defaultPlugins());
  const [pluginsLoaded, setPluginsLoaded] = useState(false);
  const [homeModeRequest, setHomeModeRequest] = useState<{ mode: ComposerMode; id: number } | null>(
    null,
  );
  const modeReqSeq = useRef(0);
  const toastSeq = useRef(0);
  const bootLogged = useRef(false);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? tabs[0],
    [tabs, activeTabId],
  );
  const activeDocId = activeTab?.kind === "doc" ? (activeTab.docId ?? null) : null;

  const pushLog = useCallback((text: string, level: OutputLogLine["level"] = "info") => {
    const time = new Date().toLocaleTimeString("zh-CN", { hour12: false });
    const id = ++logSeq.current;
    setOutputLog((prev) => [...prev.slice(-119), { id, time, text, level }]);
  }, []);

  // 设置保存后即时应用（应用内快捷键、主题等），无需重启或重新打开窗口。
  useEffect(() => {
    const un = listen("sl://settings-updated", () => {
      api
        .getSettings()
        .then((s) => {
          setAppSettings(s);
          applyTheme(s.theme);
        })
        .catch(() => {});
    });
    return () => {
      un.then((f) => f()).catch(() => {});
    };
  }, []);

  const toggleBrowser = useCallback(() => {
    setBrowserOpen((v) => {
      const next = !v;
      // 窗口较窄时打开右侧内置浏览器会自动收起主侧栏，避免编辑区被挤压。
      if (next && typeof window !== "undefined" && window.innerWidth < 1200) {
        setSidebarOpen(false);
      }
      pushLog(next ? "打开内置浏览器面板" : "关闭内置浏览器面板");
      return next;
    });
  }, [pushLog]);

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
      pushLog(`读取项目失败：${e}`, "warn");
    }
  }, [pushLog, toast]);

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
    if (!bootLogged.current) {
      bootLogged.current = true;
      pushLog("工作台已启动，正在加载本地数据…");
    }
    api
      .recordingActive()
      .then((active) => {
        if (active) toast("检测到录制仍在进行");
      })
      .catch(() => {});
    api
      .getAppVersion()
      .then((v) => setAppVersion(v.currentVersion))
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
  }, [refresh, checkPerms, toast, pushLog]);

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
      pushLog(completed ? "首次引导已完成" : "已跳过首次引导");
      checkPerms();
    },
    [toast, checkPerms, pushLog],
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
        if (p.type === "error" && p.message) {
          toast(p.message);
          pushLog(p.message, "warn");
        } else if (p.type === "status" && p.message) {
          toast(p.message);
          pushLog(p.message);
        } else if (p.type === "ended") {
          setRecordingId(null);
          pushLog("录制已结束", "success");
          window.dispatchEvent(new CustomEvent("sl-recording-ended"));
        }
      },
    );
    return () => {
      unStep.then((f) => f());
      unStatus.then((f) => f());
    };
  }, [toast, pushLog]);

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
          const msg = `自动生成失败：${p.message ?? p.kind ?? "未知错误"}`;
          toast(msg);
          pushLog(msg, "warn");
        } else if (p.type === "done") {
          toast("自动生成完成");
          pushLog("AI 自动生成完成", "success");
          refresh();
        }
      },
    );
    return () => {
      un.then((f) => f());
    };
  }, [toast, refresh, pushLog]);

  const openTab = useCallback((tab: WorkbenchTab) => {
    setTabs((prev) => {
      const existing = prev.find((t) => t.id === tab.id);
      if (existing) {
        return prev.map((t) => (t.id === tab.id ? { ...t, title: tab.title || t.title } : t));
      }
      return [...prev, tab];
    });
    setActiveTabId(tab.id);
  }, []);

  const openWelcome = useCallback(() => {
    setTabs((prev) => (prev.some((t) => t.id === "welcome") ? prev : [WELCOME_TAB, ...prev]));
    setActiveTabId("welcome");
    setPrimaryView("workspace");
  }, []);

  const openSettings = useCallback(
    (category?: SettingsCategory) => {
      if (category) setSettingsCategory(category);
      openTab(SETTINGS_TAB);
      setPrimaryView("settings");
      setSidebarOpen(true);
    },
    [openTab],
  );

  const selectTab = useCallback(
    (id: string) => {
      const target = tabs.find((t) => t.id === id);
      if (!target) return;
      setActiveTabId(id);
      if (target.kind === "settings") setPrimaryView("settings");
      else setPrimaryView("workspace");
    },
    [tabs],
  );

  const closeTab = useCallback(
    (id: string) => {
      const idx = tabs.findIndex((t) => t.id === id);
      if (idx < 0) return;
      const next = tabs.filter((t) => t.id !== id);
      if (next.length === 0) {
        setTabs([WELCOME_TAB]);
        setActiveTabId("welcome");
        setPrimaryView("workspace");
        return;
      }
      setTabs(next);
      if (activeTabId === id) {
        const neighbor = next[Math.min(idx, next.length - 1)];
        setActiveTabId(neighbor.id);
        if (neighbor.kind === "settings") setPrimaryView("settings");
        else if (neighbor.kind === "welcome" || neighbor.kind === "doc") setPrimaryView("workspace");
      }
    },
    [tabs, activeTabId],
  );

  const openProject = useCallback(
    (id: string, title?: string) => {
      const existing = projects.find((p) => p.id === id);
      const docTitle = title && title.trim() ? title.trim() : existing?.title || "未命名文档";
      openTab({ id: `doc:${id}`, kind: "doc", docId: id, title: docTitle });
      setPrimaryView("workspace");
    },
    [projects, openTab],
  );

  const createProject = async (
    title: string | undefined,
    enableGit: boolean,
  ): Promise<Document | null> => {
    try {
      const name = title && title.trim() ? title.trim() : "未命名文档";
      const doc: Document = await api.createProject(name);
      await refresh();
      pushLog(`新建文档：${doc.title || name}`, "success");
      let gitReady = false;
      if (enableGit) {
        try {
          const git = await api.gitInit(doc.id);
          gitReady = true;
          pushLog(`已初始化 Git 仓库（${git.branch ?? "main"}）`, "success");
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          toast(`Git 初始化失败：${msg}`);
          pushLog(`Git 初始化失败：${msg}`, "warn");
        }
      }
      openProject(doc.id, doc.title || name);
      if (gitReady) setPrimaryView("git");
      return doc;
    } catch (e) {
      toast(`新建文档失败：${e}`);
      pushLog(`新建文档失败：${e}`, "warn");
      return null;
    }
  };

  /// 所有新建项目入口统一走这里：先弹出“是否启用 Git”确认，再创建项目。
  const create = useCallback((title?: string) => {
    setPendingCreate({ kind: "create", title });
  }, []);

  const handleAutoGenerated = useCallback((id: string, title?: string) => {
    // AI 自动生成已经由后端创建了项目，这里只询问是否补做 Git 初始化。
    setPendingCreate({ kind: "existing", projectId: id, title });
  }, []);

  const resolvePendingCreate = async (enableGit: boolean) => {
    const req = pendingCreate;
    if (!req) return;
    setPendingCreate(null);
    if (req.kind === "create") {
      await createProject(req.title, enableGit);
      return;
    }
    let gitReady = false;
    if (enableGit) {
      try {
        const git = await api.gitInit(req.projectId);
        gitReady = true;
        pushLog(`已初始化 Git 仓库（${git.branch ?? "main"}）`, "success");
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        toast(`Git 初始化失败：${msg}`);
        pushLog(`Git 初始化失败：${msg}`, "warn");
      }
    }
    await refresh();
    try {
      const doc = await api.loadProject(req.projectId);
      openProject(doc.id, doc.title);
    } catch {
      openProject(req.projectId, req.title);
    }
    if (gitReady) setPrimaryView("git");
  };

  const remove = async (id: string) => {
    try {
      await api.deleteProject(id);
      await refresh();
      const tabId = `doc:${id}`;
      setTabs((prev) => prev.filter((t) => t.id !== tabId));
      if (activeTabId === tabId) {
        setActiveTabId("welcome");
        setPrimaryView("workspace");
      }
      pushLog(`已删除文档：${id}`);
      toast("已删除");
    } catch (e) {
      toast(`删除失败：${e}`);
      pushLog(`删除失败：${e}`, "warn");
    }
  };

  const startRec = async (id: string) => {
    try {
      await api.startRecording(id);
      setRecordingId(id);
      const p = projects.find((x) => x.id === id);
      pushLog(`开始录制${p ? `：${p.title}` : ""}`, "info");
    } catch (e) {
      toast(`开始录制失败：${e}`);
      pushLog(`开始录制失败：${e}`, "warn");
    }
  };

  const stopRec = async () => {
    await api.stopRecording();
    setRecordingId(null);
    pushLog("已停止录制", "success");
  };

  const toggleRec = () => {
    if (recordingId) {
      void stopRec();
      return;
    }
    if (!activeDocId) {
      toast("请先打开一个文档再开始录制");
      return;
    }
    void startRec(activeDocId);
  };

  const toggleTheme = useCallback(async () => {
    try {
      const current = await api.getSettings();
      const nextTheme: Settings["theme"] = current.theme === "dark" ? "light" : "dark";
      const updated: Settings = { ...current, theme: nextTheme };
      await api.saveSettings(updated);
      setAppSettings(updated);
      applyTheme(nextTheme);
      setSettingsFormKey((v) => v + 1);
      const label = nextTheme === "dark" ? "深色" : "浅色";
      pushLog(`主题切换为${label}主题`);
      toast(`已切换为${label}主题`);
    } catch (e) {
      toast(`切换主题失败：${e}`);
      pushLog(`切换主题失败：${e}`, "warn");
    }
  }, [pushLog, toast]);

  const handleSetPrimaryView = useCallback(
    (view: PrimaryView) => {
      if (view === "settings") {
        openSettings();
        return;
      }
      if (view === "workspace" && activeTab?.kind === "settings") {
        setPrimaryView("workspace");
        openWelcome();
        return;
      }
      setPrimaryView(view);
    },
    [activeTab, openSettings, openWelcome],
  );

  // 全局快捷键：Rust 侧注册，按下后发事件给主窗口处理。
  useEffect(() => {
    const un = listen<{ action: string }>("sl://hotkey", async (e) => {
      const action = e.payload.action;
      if (action === "stop") {
        if (recordingId) await stopRec();
        else await api.stopRecording();
      } else if (action === "start") {
        if (recordingId) return;
        if (activeDocId) await startRec(activeDocId);
        else toast("请先打开一个文档再开始录制");
      } else if (action === "new_doc") {
        if (recordingId) {
          toast("正在录制中，请先结束录制");
          return;
        }
        create("未命名文档");
      } else if (action === "new_ai") {
        if (!AI_AUTOMATION_ENABLED) return;
        if (recordingId) {
          toast("正在录制中，请先结束录制");
          return;
        }
        setHomeModeRequest({ mode: "auto", id: ++modeReqSeq.current });
        openWelcome();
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDocId, recordingId, toast, openProject, openWelcome, pushLog, refresh, create]);

  const activeView = (() => {
    if (!activeTab || activeTab.kind === "welcome") {
      return (
        <div className="wb-view wb-view--welcome">
          <Home
            projects={projects}
            perms={perms}
            recordingId={recordingId}
            onOpen={(id) => openProject(id)}
            onCreate={create}
            onDelete={remove}
            onRecheck={checkPerms}
            toast={toast}
            modeRequest={homeModeRequest}
            onOpenOnboarding={openOnboarding}
            onOpenSettings={openSettings}
            onOpenBrowser={toggleBrowser}
            onAutoGenerated={handleAutoGenerated}
            appHotkeys={appSettings?.appHotkeys ?? defaultAppHotkeys()}
          />
        </div>
      );
    }
    if (activeTab.kind === "settings") {
      return (
        <div className="wb-view wb-view--settings">
          <SettingsPanel
            reloadKey={settingsFormKey}
            category={settingsCategory}
            onClose={() => {
              api
                .getSettings()
                .then((s) => {
                  setAppSettings(s);
                  applyTheme(s.theme);
                })
                .catch(() => {});
              closeTab("settings");
              openWelcome();
            }}
            toast={toast}
            onOpenOnboarding={openOnboarding}
          />
        </div>
      );
    }
    if (activeTab.kind === "doc" && activeTab.docId) {
      const docId = activeTab.docId;
      return (
        <div className="wb-view wb-view--doc">
          <Editor
            id={docId}
            recording={recordingId === docId}
            onBack={() => {
              refresh();
              openWelcome();
            }}
            onStartRec={startRec}
            onStopRec={stopRec}
            toast={toast}
          />
        </div>
      );
    }
    return null;
  })();

  const overlays = (
    <>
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
      {showPluginPicker && (
        <PluginPicker
          addedIds={plugins.map((p) => p.id)}
          onAdd={(p) => {
            addPlugin(p);
            pushLog(`已启用插件：${p.name}`, "success");
          }}
          onRemove={(id) => {
            const p = plugins.find((x) => x.id === id);
            removePlugin(id);
            pushLog(`已移除插件：${p?.name ?? id}`);
          }}
          onClose={() => setShowPluginPicker(false)}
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
      {pendingCreate && (
        <GitInitPrompt
          existing={pendingCreate.kind === "existing"}
          projectTitle={
            pendingCreate.title ||
            (pendingCreate.kind === "create" ? "未命名文档" : "AI 自动生成项目")
          }
          onChoice={(enableGit) => void resolvePendingCreate(enableGit)}
          onCancel={
            pendingCreate.kind === "create" ? () => setPendingCreate(null) : undefined
          }
        />
      )}
    </>
  );

  if (showOnboarding && appSettings) {
    return (
      <div className="app app--workbench">
        <div className="workbench workbench--onboarding">
          <Onboarding
            settings={appSettings}
            dataInfo={dataInfo}
            onDone={finishOnboarding}
            toast={toast}
          />
          {toasts.map((t) => (
            <div key={t.id} className="toast">
              {t.text}
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="app app--workbench">
      <Workbench
        tabs={tabs}
        activeTab={activeTab}
        activeDocId={activeDocId}
        projects={projects}
        perms={perms}
        recordingId={recordingId}
        plugins={plugins}
        appSettings={appSettings}
        appHotkeys={appSettings?.appHotkeys ?? defaultAppHotkeys()}
        appVersion={appVersion}
        theme={appSettings?.theme ?? "light"}
        primaryView={primaryView}
        sidebarOpen={sidebarOpen}
        panelOpen={panelOpen}
        browserOpen={browserOpen}
        panelTab={panelTab}
        outputLog={outputLog}
        settingsCategory={settingsCategory}
        overlays={overlays}
        onSelectTab={selectTab}
        onCloseTab={closeTab}
        onOpenWelcome={openWelcome}
        onOpenProject={(id) => openProject(id)}
        onDeleteProject={(id) => void remove(id)}
        onNewDoc={create}
        onOpenSettings={openSettings}
        onSelectSettingsCategory={setSettingsCategory}
        onOpenOnboarding={openOnboarding}
        onOpenPlugin={(p) => {
          setActivePlugin(p);
          pushLog(`打开插件：${p.name}`);
        }}
        onOpenPluginPicker={() => setShowPluginPicker(true)}
        onToggleTheme={() => void toggleTheme()}
        onSetPrimaryView={handleSetPrimaryView}
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
        onTogglePanel={() => setPanelOpen((v) => !v)}
        onToggleBrowser={toggleBrowser}
        onToggleRecording={toggleRec}
        onToast={toast}
        onSetPanelTab={setPanelTab}
        onStartRecording={(id) => startRec(id)}
        onStopRecording={() => stopRec()}
        onLog={pushLog}
      >
        {activeView}
      </Workbench>
    </div>
  );
}
