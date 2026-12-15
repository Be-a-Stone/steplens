import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { api, type ExportFormat, type Settings, type Theme } from "../api";
import { applyTheme } from "../theme";
import HotkeyRecorder from "./HotkeyRecorder";
import Icon from "./Icon";
import { categoryMeta, type SettingsCategory } from "./settingsCategories";

type Props = {
  category: SettingsCategory;
  onClose: () => void;
  toast: (t: string) => void;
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

/// 设置详情：只显示当前分类；同一组件内维护整份 Settings，切换分类保留未保存输入。
export default function SettingsPanel({ category, onClose, toast }: Props) {
  const [s, setS] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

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
  }, [load]);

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

  const selected = s.ai.prompts.find((p) => p.id === s.ai.promptId) ?? s.ai.prompts[0];
  const setPromptBody = (body: string) => {
    if (!selected) return;
    const prompts = s.ai.prompts.map((p) => (p.id === selected.id ? { ...p, body } : p));
    setAi({ prompts });
  };

  const save = async () => {
    const start = s.hotkeys.start.trim();
    const stop = s.hotkeys.stop.trim();
    if (start && stop && start.toLowerCase() === stop.toLowerCase()) {
      toast("开始与结束录制的快捷键不能相同");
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
          <p className="settings-hint">保存后立即生效；跟随系统时随系统明暗自动切换。</p>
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
          <p className="settings-hint">
            导出时默认使用该位置与格式，仍可在导出对话框改选其它文件夹或格式。
          </p>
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
          <p className="settings-hint">录制时自动圈出被点控件的形状，编辑器与导出同步生效。</p>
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
            <p className="settings-hint">
              所选模板作为系统提示词；要求模型返回 {"{title, description}"} JSON。
            </p>
          </div>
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
            <label>开始录制</label>
            <HotkeyRecorder
              value={s.hotkeys.start}
              onChange={(start) => setHk({ start })}
              ariaLabel="录制开始录制的快捷键"
            />
            <label>结束录制</label>
            <HotkeyRecorder
              value={s.hotkeys.stop}
              onChange={(stop) => setHk({ stop })}
              ariaLabel="录制结束录制的快捷键"
            />
          </div>
          <p className="settings-hint">
            点击快捷键框进入监听，直接按下新的组合键即可（Esc 取消）；需包含 Ctrl / Alt / Shift /
            Win 中的至少一个修饰键或为功能键。保存后立即生效。
          </p>
        </section>
      );
      break;
  }

  return (
    <div className="settings-page">
      <div className="settings-panel">
        <header className="settings-head">
          <div>
            <h3>{meta.label}</h3>
            <p className="settings-sub">{meta.desc}</p>
          </div>
          <button className="btn small ghost with-icon" onClick={onClose}>
            <Icon name="arrowLeft" size={14} />
            返回主页
          </button>
        </header>

        <div className="settings-inline-body" key={category}>
          {section}
        </div>

        <footer className="modal-foot settings-foot">
          <button className="btn ghost" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button className="btn primary" onClick={save} disabled={busy}>
            {busy ? "保存中…" : "保存设置"}
          </button>
        </footer>
      </div>
    </div>
  );
}