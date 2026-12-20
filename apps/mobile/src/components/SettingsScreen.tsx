import { useState } from "react";
import type { Settings } from "../api";
import { APP_VERSION } from "../version";
import Icon, { type IconName } from "./Icon";

type Props = {
  settings: Settings;
  onSave: (settings: Settings) => void;
  toast: (t: string) => void;
  onOpenPermissions: () => void;
  onReplayOnboarding: () => void;
};

type CategoryId = "appearance" | "annotation" | "about";

const categories: { id: CategoryId; label: string; desc: string; icon: IconName }[] = [
  { id: "appearance", label: "外观 / 主题", desc: "浅色、深色或跟随系统", icon: "settings" },
  { id: "annotation", label: "自动圈选形状", desc: "自动圈出控件时的默认外形", icon: "crop" },
  { id: "about", label: "关于", desc: "当前版本与项目支持", icon: "info" },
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
            <small>外观、标注与权限</small>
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
                <small>无障碍服务（录制必需）、悬浮窗（可选）、后台录制设置</small>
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
            <p className="settings-note">配置保存在本机 localStorage，重启应用后保留并即时生效。</p>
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

            {category === "about" && (
              <div className="about-stack">
                <div className="about-version-card">
                  <div className="about-row">
                    <span>当前版本</span>
                    <code>v{APP_VERSION}</code>
                  </div>
                  <div className="about-row">
                    <span>开源仓库</span>
                    <code>Be-a-Stone/steplens</code>
                  </div>
                </div>
                <div className="about-star-card">
                  <span className="about-star-icon">
                    <Icon name="star" size={20} />
                  </span>
                  <div className="about-star-copy">
                    <b>项目制作不易，顺手点个 Star</b>
                    <p>
                      如果 StepLens 对你有帮助，欢迎到 GitHub 给项目点个 Star，这是对持续更新最大的支持。
                    </p>
                  </div>
                  <a
                    className="btn primary with-icon about-star-btn"
                    href="https://github.com/Be-a-Stone/steplens"
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Icon name="star" size={15} />
                    去 GitHub 点 Star
                  </a>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
