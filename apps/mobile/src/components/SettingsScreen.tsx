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

type CategoryId = "appearance" | "background" | "annotation" | "about";

const categories: { id: CategoryId; label: string; desc: string; icon: IconName }[] = [
  { id: "background", label: "后台", desc: "后台录制行为、权限需求与适用说明", icon: "app" },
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
  const patchBackground = (next: Partial<Settings["background"]>) =>
    onSave({ ...settings, background: { ...settings.background, ...next } });
  const autoMoveToBack = settings.background?.autoMoveToBack !== false;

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
            <small>外观、后台、标注与权限</small>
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
                <small>无障碍服务（录制必需）、悬浮窗（可选）、Shizuku / Root 说明</small>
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

            {category === "background" && (
              <div className="background-stack">
                <div className="setting-card">
                  <div className="setting-row">
                    <div className="setting-row-main">
                      <b>开始录制后自动退到后台</b>
                      <small>
                        录制成功并完成屏幕录制授权后，自动把 StepLens 移到后台，方便直接操作目标应用（推荐开启）。
                        关闭后停留在编辑器，需要手动切换到目标应用；录制仍由前台服务保持。
                      </small>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={autoMoveToBack}
                      aria-label="开始录制后自动退到后台"
                      className={`setting-switch ${autoMoveToBack ? "on" : ""}`}
                      onClick={() => {
                        const next = !autoMoveToBack;
                        patchBackground({ autoMoveToBack: next });
                        toast(next ? "已开启：录制开始后自动退到后台" : "已关闭：录制开始后停留在编辑器");
                      }}
                    >
                      <span />
                    </button>
                  </div>
                </div>

                <div className="background-info-card">
                  <div className="background-info-row">
                    <b>后台录制如何维持</b>
                    <p>
                      录制期间由前台服务 <code>ScreenCaptureService</code>（MediaProjection 截屏）与无障碍服务
                      <code>SteplensAccessibilityService</code>（点击 / 长按采集）共同维持；StepLens
                      退到后台或切换到其他应用时仍会继续采集点击与截图。屏幕共享期间通知栏会常驻「StepLens
                      正在录制」通知（Android 系统要求，无法关闭），点击通知可返回 StepLens，也可通过通知中的「结束录制」停止。
                    </p>
                  </div>
                  <div className="background-info-row">
                    <b>权限需求（Root / Shizuku 是否必需）</b>
                    <ul className="background-info-list">
                      <li>
                        <b>必需</b>：无障碍服务（读取点击控件与文字）；每次开始录制时系统弹出的屏幕录制授权（MediaProjection
                        截图）。Android 10+ 必须以前台服务通知运行屏幕采集。
                      </li>
                      <li>
                        <b>可选</b>：悬浮窗（显示在其他应用上层）。当前版本未使用悬浮窗控制条，不开通不影响录制；预留给后续悬浮控制。
                      </li>
                      <li>
                        <b>不需要</b>：Shizuku 权限与 Root 权限。当前版本不会通过 Shizuku 或 su
                        执行录屏、输入或系统操作；未安装 Shizuku、未 Root 或未授权均不影响录制、编辑、导出与分享。
                      </li>
                    </ul>
                  </div>
                  <div className="background-info-row">
                    <b>适用说明与限制</b>
                    <ul className="background-info-list">
                      <li>适用于 Android 7.0 及以上（API 24+）设备；在 MuMu 等模拟器上同样支持前台服务录制。</li>
                      <li>
                        锁屏、系统回收进程或部分厂商省电 / 后台限制可能中断录制；建议录制期间保持设备解锁，并在系统电池设置中允许
                        StepLens 后台运行。
                      </li>
                      <li>
                        退出录制：返回 StepLens 点击「结束录制」、点击通知栏「结束录制」，或在系统屏幕共享提示中停止共享；应用切到后台本身不会自动结束录制。
                      </li>
                    </ul>
                  </div>
                </div>

                <button type="button" className="btn with-icon" onClick={onOpenPermissions}>
                  <Icon name="shield" size={15} />
                  打开权限设置
                </button>
                <p className="settings-note">
                  「开始录制后自动退到后台」会写入本机 localStorage 的设置（background.autoMoveToBack），立即生效并在重启应用后保留。
                </p>
              </div>
            )}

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
