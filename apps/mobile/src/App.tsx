import { useCallback, useEffect, useRef, useState } from "react";
import { api, type ProjectSummary, type Settings } from "./api";
import { applyTheme } from "./theme";
import HomeScreen from "./components/HomeScreen";
import EditorScreen from "./components/EditorScreen";
import SettingsScreen from "./components/SettingsScreen";
import Icon from "./components/Icon";

type Route = { name: "home" } | { name: "settings" } | { name: "editor"; id: string };
type Toast = { id: number; text: string };

export default function App() {
  const [route, setRoute] = useState<Route>({ name: "home" });
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastSeq = useRef(0);

  const toast = useCallback((text: string) => {
    const id = ++toastSeq.current;
    setToasts((t) => [...t, { id, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 2600);
  }, []);

  const refresh = useCallback(async () => {
    try {
      setProjects(await api.listProjects());
    } catch (e) {
      toast(`读取文档失败：${e}`);
    }
  }, [toast]);

  useEffect(() => {
    refresh();
    api
      .getSettings()
      .then((s) => {
        setSettings(s);
        applyTheme(s.theme);
      })
      .catch(() => toast("读取设置失败"));
  }, [refresh, toast]);

  const saveSettings = useCallback(
    (next: Settings) => {
      setSettings(next);
      applyTheme(next.theme);
      api.saveSettings(next).catch(() => toast("保存设置失败"));
    },
    [toast],
  );

  const create = async (title?: string) => {
    try {
      const doc = await api.createProject(title ?? "");
      await refresh();
      setRoute({ name: "editor", id: doc.id });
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

  if (!settings) {
    return (
      <div className="mobile-app boot-screen">
        <div className="loading-box">正在加载 StepLens…</div>
      </div>
    );
  }

  const inEditor = route.name === "editor";

  return (
    <div className={`mobile-app ${inEditor ? "in-editor" : ""}`}>
      {route.name === "editor" ? (
        <EditorScreen
          id={route.id}
          toast={toast}
          onBack={() => {
            setRoute({ name: "home" });
            refresh();
          }}
        />
      ) : route.name === "settings" ? (
        <SettingsScreen settings={settings} onSave={saveSettings} toast={toast} />
      ) : (
        <HomeScreen
          projects={projects}
          settings={settings}
          onOpen={(id) => setRoute({ name: "editor", id })}
          onCreate={create}
          onDelete={remove}
          toast={toast}
        />
      )}

      {!inEditor && (
        <nav className="tabbar" role="tablist" aria-label="主导航">
          <button
            role="tab"
            aria-selected={route.name === "home"}
            className={route.name === "home" ? "on" : ""}
            onClick={() => setRoute({ name: "home" })}
          >
            <Icon name="doc" size={20} />
            文档
          </button>
          <button
            role="tab"
            aria-selected={route.name === "settings"}
            className={route.name === "settings" ? "on" : ""}
            onClick={() => setRoute({ name: "settings" })}
          >
            <Icon name="settings" size={20} />
            设置
          </button>
        </nav>
      )}

      <div className="toast-stack">
        {toasts.map((t) => (
          <div key={t.id} className="toast">
            {t.text}
          </div>
        ))}
      </div>
    </div>
  );
}
