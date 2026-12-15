import { useState } from "react";
import type { Settings } from "../api";
import Icon, { type IconName } from "./Icon";

type Props = {
  settings: Settings;
  onSave: (settings: Settings) => void;
  toast: (t: string) => void;
  onOpenPermissions: () => void;
  onReplayOnboarding: () => void;
};

type CategoryId = "appearance" | "export" | "annotation" | "ai" | "prompts" | "hotkeys";

const categories: { id: CategoryId; label: string; desc: string; icon: IconName }[] = [
  { id: "appearance", label: "外观 / 主题", desc: "浅色、深色或跟随系统", icon: "settings" },
  { id: "export", label: "默认导出目录", desc: "导出文档的默认保存位置", icon: "export" },
  { id: "annotation", label: "自动圈选形状", desc: "录制时自动圈出控件的形状", icon: "crop" },
  { id: "ai", label: "AI 文案", desc: "生成步骤标题与说明的接口配置", icon: "sparkles" },
  { id: "prompts", label: "提示词模板", desc: "作为系统提示词的模板", icon: "doc" },
  { id: "hotkeys", label: "全局快捷键", desc: "开始 / 结束录制的快捷键", icon: "keyboard" },
];

export default function SettingsScreen({
  settings,
  onSave,
  toast,
  onOpenPermissions,
  onReplayOnboarding,
}: Props) {
  const [category, setCategory] = useState<CategoryId | null>(null);
  const patch = (next: Partial<Settings>) => onSave({ ...settings, ...next });

  const meta = categories.find((c) => c.id === category);

  return (
    <div className="screen settings-screen">
      <header className="mobile-header">
        <div className="brand-row">
          <span className="settings-mark">
            <Icon name="settings" size={18} />
          </span>
          <div className="brand-copy">
            <b>设置</b>
            <small>外观、导出与 AI</small>
          </div>
        </div>
      </header>

      <div className="settings-body">
        {category === null ? (
          <div className="settings-list">
            <button className="settings-item" onClick={onOpenPermissions}>
              <span className="settings-icon perm-icon">
                <Icon name="shield" size={17} />
              </span>
              <span className="settings-main">
                <b>权限设置</b>
                <small>无障碍服务、Shizuku、Root、悬浮窗</small>
              </span>
              <Icon name="chevronRight" size={16} />
            </button>
            <button className="settings-item" onClick={onReplayOnboarding}>
              <span className="settings-icon guide-icon">
                <Icon name="guide" size={17} />
              </span>
              <span className="settings-main">
                <b>启动引导</b>
                <small>重新查看首次启动的权限引导</small>
              </span>
              <Icon name="chevronRight" size={16} />
            </button>
            {categories.map((c) => (
              <button key={c.id} className="settings-item" onClick={() => setCategory(c.id)}>
                <span className="settings-icon">
                  <Icon name={c.icon} size={17} />
                </span>
                <span className="settings-main">
                  <b>{c.label}</b>
                  <small>{c.desc}</small>
                </span>
                <Icon name="chevronRight" size={16} />
              </button>
            ))}
            <p className="settings-note">移动端为界面预览版本，配置保存在本机浏览器。</p>
          </div>
        ) : (
          <div className="settings-detail">
            <button className="back with-icon" onClick={() => setCategory(null)}>
              <Icon name="arrowLeft" size={15} />
              设置
            </button>
            <h2>{meta?.label}</h2>
            <p className="settings-desc">{meta?.desc}</p>

            {category === "appearance" && (
              <div className="seg-inline">
                {(
                  [
                    ["system", "跟随系统"],
                    ["light", "浅色"],
                    ["dark", "深色"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    className={`seg-chip ${settings.theme === id ? "on" : ""}`}
                    onClick={() => {
                      patch({ theme: id });
                      toast(`主题：${label}`);
                    }}
                  >
                    {settings.theme === id && <Icon name="check" size={13} />}
                    {label}
                  </button>
                ))}
              </div>
            )}

            {category === "export" && (
              <div className="field">
                <label>默认导出目录</label>
                <input
                  type="text"
                  value={settings.exportDir}
                  onChange={(e) => patch({ exportDir: e.target.value })}
                  placeholder="共享/StepLens 文档"
                />
                <span className="settings-hint">
                  移动端为演示路径；接入原生文件系统后将使用系统目录。
                </span>
              </div>
            )}

            {category === "annotation" && (
              <div className="seg-inline">
                {(
                  [
                    ["circle", "圆形"],
                    ["square", "方形"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    className={`seg-chip ${settings.annotationShape === id ? "on" : ""}`}
                    onClick={() => patch({ annotationShape: id })}
                  >
                    {settings.annotationShape === id && <Icon name="check" size={13} />}
                    {label}
                  </button>
                ))}
              </div>
            )}

            {category === "ai" && (
              <div className="settings-form">
                <label className="settings-check">
                  <input
                    type="checkbox"
                    checked={settings.ai.enabled}
                    onChange={(e) => patch({ ai: { ...settings.ai, enabled: e.target.checked } })}
                  />
                  启用 AI 生成步骤标题与说明
                </label>
                <div className="field">
                  <label>接口地址</label>
                  <input
                    type="text"
                    value={settings.ai.endpoint}
                    onChange={(e) => patch({ ai: { ...settings.ai, endpoint: e.target.value } })}
                  />
                </div>
                <div className="field">
                  <label>API Key</label>
                  <input
                    type="password"
                    value={settings.ai.apiKey}
                    placeholder="sk-…"
                    onChange={(e) => patch({ ai: { ...settings.ai, apiKey: e.target.value } })}
                  />
                </div>
                <div className="field">
                  <label>模型</label>
                  <input
                    type="text"
                    value={settings.ai.model}
                    onChange={(e) => patch({ ai: { ...settings.ai, model: e.target.value } })}
                  />
                </div>
                <div className="field">
                  <label>提示词模板</label>
                  <select
                    value={settings.ai.promptId}
                    onChange={(e) => patch({ ai: { ...settings.ai, promptId: e.target.value } })}
                  >
                    {settings.ai.prompts.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {category === "prompts" && (
              <div className="settings-form">
                {settings.ai.prompts.map((p, i) => (
                  <div className="field" key={p.id}>
                    <label>{p.name}</label>
                    <textarea
                      value={p.body}
                      onChange={(e) => {
                        const prompts = settings.ai.prompts.map((x, j) =>
                          j === i ? { ...x, body: e.target.value } : x,
                        );
                        patch({ ai: { ...settings.ai, prompts } });
                      }}
                    />
                  </div>
                ))}
              </div>
            )}

            {category === "hotkeys" && (
              <div className="settings-form">
                <div className="field">
                  <label>开始录制</label>
                  <input
                    type="text"
                    value={settings.hotkeys.start}
                    onChange={(e) =>
                      patch({ hotkeys: { ...settings.hotkeys, start: e.target.value } })
                    }
                  />
                </div>
                <div className="field">
                  <label>结束录制</label>
                  <input
                    type="text"
                    value={settings.hotkeys.stop}
                    onChange={(e) =>
                      patch({ hotkeys: { ...settings.hotkeys, stop: e.target.value } })
                    }
                  />
                </div>
                <span className="settings-hint">
                  快捷键由桌面端注册；移动端仅展示配置，暂不生效。
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
