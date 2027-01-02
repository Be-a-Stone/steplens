import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  api,
  type DataInfo,
  type PermissionReport,
  type Settings,
} from "../api";
import HotkeyRecorder, { findHotkeyConflict, isMacPlatform, modifierHintText } from "./HotkeyRecorder";
import Icon, { type IconName } from "./Icon";
import Logo from "./Logo";
import { AI_AUTOMATION_ENABLED } from "../edition";

type Props = {
  settings: Settings;
  dataInfo: DataInfo | null;
  onDone: (settings: Settings, completed: boolean) => void;
  toast: (t: string) => void;
};

type HotkeyKey = keyof Settings["hotkeys"];

const HOTKEY_ROWS: { key: HotkeyKey; label: string; desc: string }[] = [
  { key: "start", label: "开始录制", desc: "在编辑器中对当前文档开始录制" },
  { key: "stop", label: "结束录制", desc: "停止当前录制并保存步骤" },
  { key: "newDoc", label: "新建录制文档", desc: "任意页面新建录制文档并进入编辑器" },
  { key: "newAi", label: "新建 AI 文档", desc: "回到主页并切换到 AI 自动生成模式" },
  { key: "toggleWindow", label: "显示/隐藏主窗口", desc: "快速显示或隐藏 StepLens 主窗口" },
  { key: "annotate", label: "屏幕标注", desc: "录制中截取屏幕并添加标注步骤" },
];

type StepMeta = {
  key: string;
  label: string;
  title: string;
  icon: IconName;
  desc: string;
};

const STEPS: StepMeta[] = [
  {
    key: "welcome",
    label: "欢迎",
    title: "欢迎使用 StepLens",
    icon: "star",
    desc: "记录操作、自动圈选控件并生成图文分步文档。",
  },
  {
    key: "permissions",
    label: "录制权限",
    title: "确认录制所需权限",
    icon: "shield",
    desc: "检查屏幕录制、辅助功能与输入监控是否已就绪。",
  },
  {
    key: "hotkeys",
    label: "快捷键",
    title: "设置全局快捷键",
    icon: "keyboard",
    desc: "点击快捷键框，直接按下新的组合键进行录制。",
  },
  {
    key: "storage",
    label: "数据目录",
    title: "了解数据存放位置",
    icon: "folder",
    desc: "文档、截图、设置与插件配置都保存在本机数据目录。",
  },
  {
    key: "ai",
    label: "AI 与完成",
    title: "AI 文案与版本能力",
    icon: "sparkles",
    desc: "按需启用 AI 文案；未配置或调用失败时自动回退本地文案。",
  },
];

function PermRow({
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
    <div className={`onboarding-perm-row ${granted ? "ok" : ""}`}>
      <span className="onboarding-perm-dot">
        {granted ? <Icon name="check" size={14} /> : <Icon name="warning" size={14} />}
      </span>
      <div className="onboarding-perm-main">
        <b>{label}</b>
        {optional && <small>可选 · 未开启不影响点击录制</small>}
      </div>
      {granted ? (
        <span className="onboarding-perm-state">已开启</span>
      ) : (
        <button type="button" className="btn small" onClick={onFix}>
          去开启
        </button>
      )}
    </div>
  );
}

/// 首次进入引导页：分步检查权限、快捷键、数据目录与 AI，完成后写入设置不再重复弹出。
export default function Onboarding({ settings, dataInfo, onDone, toast }: Props) {
  const [step, setStep] = useState(0);
  const [report, setReport] = useState<PermissionReport | null>(null);
  const [permsBusy, setPermsBusy] = useState(false);
  const [hotkeys, setHotkeys] = useState<Settings["hotkeys"]>(settings.hotkeys);
  const [aiEnabled, setAiEnabled] = useState(settings.ai.enabled);
  const [saving, setSaving] = useState(false);
  const alive = useRef(true);

  const refreshPerms = useCallback(async () => {
    try {
      const r = await api.checkPermissions();
      if (alive.current) setReport(r);
    } catch {
      if (alive.current) {
        setReport({ ax: false, screen: false, input: false, available: false, platform: "unknown" });
      }
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    refreshPerms();
    const onFocus = () => refreshPerms();
    document.addEventListener("visibilitychange", onFocus);
    window.addEventListener("focus", onFocus);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") refreshPerms();
    }, 2500);
    return () => {
      alive.current = false;
      document.removeEventListener("visibilitychange", onFocus);
      window.removeEventListener("focus", onFocus);
      window.clearInterval(timer);
    };
  }, [refreshPerms]);

  const hotkeyRows = useMemo(
    () => HOTKEY_ROWS.filter((row) => AI_AUTOMATION_ENABLED || row.key !== "newAi"),
    [],
  );
  const conflict = useMemo(
    () => findHotkeyConflict(hotkeyRows.map((row) => ({ label: row.label, value: hotkeys[row.key] }))),
    [hotkeyRows, hotkeys],
  );

  const meta = STEPS[step];
  const last = step === STEPS.length - 1;

  const skip = async () => {
    setSaving(true);
    try {
      await api.saveSettings({ ...settings, onboardingCompleted: true });
      onDone({ ...settings, onboardingCompleted: true }, false);
    } catch (e) {
      toast(`保存设置失败：${e}`);
    } finally {
      setSaving(false);
    }
  };

  const finish = async () => {
    if (conflict) {
      toast(conflict);
      return;
    }
    setSaving(true);
    const next: Settings = {
      ...settings,
      hotkeys,
      ai: { ...settings.ai, enabled: aiEnabled },
      onboardingCompleted: true,
    };
    try {
      await api.saveSettings(next);
      onDone(next, true);
    } catch (e) {
      toast(`保存设置失败：${e}`);
    } finally {
      setSaving(false);
    }
  };

  const nextStep = () => {
    if (step === 2 && conflict) {
      toast(conflict);
      return;
    }
    if (last) {
      void finish();
    } else {
      setStep((s) => Math.min(STEPS.length - 1, s + 1));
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

  const requestPerms = async () => {
    setPermsBusy(true);
    try {
      await api.requestPermissions();
      toast("已请求屏幕录制与输入监控授权，请在系统提示中允许");
      await refreshPerms();
    } catch (e) {
      toast(`请求授权失败：${e}`);
    } finally {
      setPermsBusy(false);
    }
  };

  return (
    <div className="vs-walkthrough">
      <aside className="vs-wt-side" aria-label="引导步骤">
        <div className="vs-wt-brand">
          <Logo size={26} />
          <div>
            <b>StepLens</b>
            <small>首次使用引导</small>
          </div>
        </div>
        <div className="vs-wt-side-title">
          开始使用
          <span>
            {step + 1} / {STEPS.length}
          </span>
        </div>
        <ol className="vs-wt-steps">
          {STEPS.map((s, i) => (
            <li key={s.key}>
              <button
                type="button"
                className={`vs-wt-step ${i === step ? "active" : ""} ${i < step ? "done" : ""}`}
                aria-current={i === step ? "step" : undefined}
                onClick={() => setStep(i)}
              >
                <span className="vs-wt-step-badge">
                  {i < step ? <Icon name="check" size={12} /> : i + 1}
                </span>
                <span className="vs-wt-step-text">
                  <b>{s.label}</b>
                  <small>{s.desc}</small>
                </span>
              </button>
            </li>
          ))}
        </ol>
        <div className="vs-wt-side-foot">
          <p>完成后可在「设置 → 关于 → 重新查看引导」再次打开。</p>
          <button
            type="button"
            className="vs-btn ghost"
            onClick={() => void skip()}
            disabled={saving}
          >
            跳过引导
          </button>
        </div>
      </aside>

      <main className="vs-wt-main">
        <div className="vs-wt-scroll">
          <div className="vs-wt-content">
            <div className="vs-wt-eyebrow">
              <span className="vs-wt-eyebrow-icon">
                <Icon name={meta.icon} size={14} />
              </span>
              步骤 {step + 1} / {STEPS.length}
            </div>
            <h1>{meta.title}</h1>
            <p className="vs-wt-desc">{meta.desc}</p>

          {meta.key === "welcome" && (
            <div className="onboarding-body">
              <div className="onboarding-info-grid">
                <div>
                  <span>运行形态</span>
                  <b>
                    {dataInfo?.edition === "portable" ? "便携版" : "安装版"}
                    {dataInfo ? `（build=${dataInfo.buildVariant}）` : ""}
                  </b>
                </div>
                <div>
                  <span>当前版本</span>
                  <b>v{dataInfo?.currentVersion ?? "…"}</b>
                </div>
                <div className="wide">
                  <span>数据目录</span>
                  <code>{dataInfo?.dataDir ?? "读取中…"}</code>
                </div>
              </div>
              <ul className="onboarding-list">
                <li>手动录制：点击「开始录制」后正常操作软件，自动圈选控件并生成步骤。</li>
                <li>编辑与导出：调整标题、说明、打码与文字标注，导出 HTML / Markdown / Word / PDF。</li>
                <li>内置插件：CSDN、微信公众号、知乎、掘金、PDF 与演示大纲，安装版与便携版通用。</li>
                {AI_AUTOMATION_ENABLED ? (
                  isMacPlatform() ? (
                    <li>macOS 安装版：手动录制、自动圈选、编辑导出、内置插件与 AI 文案；AI 自动生成与屏幕操控暂不支持 macOS。</li>
                  ) : (
                    <li>安装版完整功能：额外提供 AI 自动生成、屏幕操控环境检测与 MCP 服务。</li>
                  )
                ) : (
                  <li>便携版保留手动录制、编辑导出、内置插件与可选 AI 文案；不包含 AI 自动生成 / 屏幕操控 / MCP。</li>
                )}
              </ul>
            </div>
          )}

          {meta.key === "permissions" && (
            <div className="onboarding-body">
              {!report ? (
                <div className="onboarding-loading">正在检测权限状态…</div>
              ) : report.platform === "windows" ? (
                <>
                  <div className="onboarding-ok-box">
                    <Icon name="check" size={15} />
                    Windows 无需额外系统授权，截图、输入监听与控件识别可直接使用。
                  </div>
                  <ul className="onboarding-list">
                    <li>首次录制时 Windows 可能弹出安全提示或 SmartScreen 提示，请按提示允许。</li>
                    <li>录制开始后主窗口会隐藏到系统托盘，可通过快捷键或悬浮球结束录制。</li>
                    <li>如无法截取独占全屏 / 受保护窗口，可改用手动截图或普通窗口录制。</li>
                  </ul>
                </>
              ) : !report.available ? (
                <div className="onboarding-warn-box">
                  <Icon name="warning" size={15} />
                  当前构建缺少平台捕获组件，录制功能不可用；仍可浏览、编辑文档与导出。
                </div>
              ) : (
                <>
                  <div className="onboarding-perm-list">
                    <PermRow
                      label="屏幕录制"
                      granted={report.screen}
                      onFix={() => api.openPermissionPage("screen")}
                    />
                    <PermRow
                      label="辅助功能"
                      granted={report.ax}
                      onFix={() => api.openPermissionPage("ax")}
                    />
                    <PermRow
                      label="输入监控"
                      granted={report.input}
                      optional
                      onFix={() => api.openPermissionPage("input")}
                    />
                  </div>
                  <div className="onboarding-actions">
                    <button
                      type="button"
                      className="btn small primary with-icon"
                      onClick={() => void requestPerms()}
                      disabled={permsBusy}
                    >
                      <Icon name="check" size={14} />
                      一键请求授权
                    </button>
                    <button
                      type="button"
                      className="btn small ghost with-icon"
                      onClick={() => void refreshPerms()}
                    >
                      <Icon name="refresh" size={14} />
                      重新检测
                    </button>
                  </div>
                  <p className="settings-hint">
                    授权后回到本窗口会自动刷新状态；未开启的权限可稍后在「设置 → 关于」或首页权限面板中重新检查。
                  </p>
                </>
              )}
            </div>
          )}

          {meta.key === "hotkeys" && (
            <div className="onboarding-body">
              <div className="onboarding-hotkeys">
                {hotkeyRows.map((row) => (
                  <div key={row.key} className="onboarding-hotkey-row">
                    <div className="onboarding-hotkey-main">
                      <b>{row.label}</b>
                      <small>{row.desc}</small>
                    </div>
                    <HotkeyRecorder
                      value={hotkeys[row.key]}
                      onChange={(value) => setHotkeys((h) => ({ ...h, [row.key]: value }))}
                      ariaLabel={`录制${row.label}的快捷键`}
                    />
                  </div>
                ))}
              </div>
              {conflict && (
                <div className="onboarding-warn-box">
                  <Icon name="warning" size={15} />
                  {conflict}
                </div>
              )}
              <p className="settings-hint">
                点击快捷键框进入监听，直接按下新的组合键即可（Esc 取消）；需包含 {modifierHintText()}{" "}
                中的至少一个修饰键或为功能键。完成引导后立即生效，之后可在「设置 → 全局快捷键」中修改。
              </p>
            </div>
          )}

          {meta.key === "storage" && (
            <div className="onboarding-body">
              <div className="onboarding-info-grid">
                <div className="wide">
                  <span>当前数据目录</span>
                  <code>{dataInfo?.dataDir ?? "读取中…"}</code>
                </div>
                <div className="wide">
                  <span>默认数据目录</span>
                  <code>{dataInfo?.defaultDataDir ?? "读取中…"}</code>
                </div>
                <div className="wide">
                  <span>WebView 数据目录</span>
                  <code>
                    {dataInfo?.webviewDataDir ?? (isMacPlatform() ? "由系统 WebKit 管理" : "—")}
                  </code>
                </div>
              </div>
              <ul className="onboarding-list">
                <li>
                  {isMacPlatform()
                    ? "项目文档、截图、settings.json 与 plugins.json 存放在数据目录中；WebView 数据由系统 WebKit 管理，不随数据目录迁移。"
                    : "项目文档、截图、settings.json、plugins.json 与 WebView 数据均存放在数据目录中。"}
                </li>
                <li>
                  {dataInfo?.edition === "portable"
                    ? "便携版默认保存在 exe 同级的 StepLensData/（可用 STEPLENS_DATA_DIR 覆盖），与安装版隔离。"
                    : isMacPlatform()
                      ? "安装版默认保存在 ~/Library/Application Support/StepLens。"
                      : "安装版默认保存在 %APPDATA%\\StepLens，与便携版隔离。"}
                </li>
                <li>之后可在「设置 → 数据与存储」中更改数据目录，并选择是否迁移现有数据；旧目录数据会保留。</li>
              </ul>
              <div className="onboarding-actions">
                <button
                  type="button"
                  className="btn small with-icon"
                  onClick={() => void openDataDir()}
                  disabled={!dataInfo}
                >
                  <Icon name="folder" size={14} />
                  打开数据目录
                </button>
              </div>
            </div>
          )}

          {meta.key === "ai" && (
            <div className="onboarding-body">
              <label className="settings-check onboarding-ai-check">
                <input
                  type="checkbox"
                  checked={aiEnabled}
                  onChange={(e) => setAiEnabled(e.target.checked)}
                  disabled={saving}
                />
                启用 AI 文案（录制结束后自动生成标题与说明，失败回退规则文案）
              </label>
              {aiEnabled && !settings.ai.apiKey.trim() && (
                <div className="onboarding-warn-box">
                  <Icon name="warning" size={15} />
                  尚未填写 API Key：请稍后在「设置 → AI 文案」中配置 Endpoint、API Key 与 Model，否则会使用规则文案。
                </div>
              )}
              <div className="onboarding-info-grid">
                <div className="wide">
                  <span>Endpoint</span>
                  <code>{settings.ai.endpoint || "未配置"}</code>
                </div>
                <div>
                  <span>Model</span>
                  <b>{settings.ai.model || "未配置"}</b>
                </div>
                <div>
                  <span>当前状态</span>
                  <b>{aiEnabled ? "已启用（可随时在设置中关闭）" : "未启用"}</b>
                </div>
              </div>
              <ul className="onboarding-list">
                {AI_AUTOMATION_ENABLED ? (
                  isMacPlatform() ? (
                    <li>macOS 暂不支持 AI 自动生成、屏幕操控与 MCP；手动录制、编辑导出、内置插件与 AI 文案可正常使用。</li>
                  ) : (
                    <li>安装版还包含 AI 自动生成、屏幕操控与 MCP 服务，可在「设置」中按需配置。</li>
                  )
                ) : (
                  <li>便携版不包含 AI 自动生成、屏幕操控与 MCP；仅保留可选 AI 文案。</li>
                )}
                <li>引导完成后不再自动弹出；可随时在「设置 → 关于 → 重新查看引导」中再次查看。</li>
              </ul>
            </div>
          )}
          </div>
        </div>

        <footer className="vs-wt-foot">
          <div className="vs-wt-dots" aria-label="引导进度">
            {STEPS.map((s, i) => (
              <button
                key={s.key}
                type="button"
                className={`vs-wt-dot ${i === step ? "on" : i < step ? "done" : ""}`}
                title={s.label}
                aria-label={`第 ${i + 1} 步：${s.label}`}
                onClick={() => setStep(i)}
              />
            ))}
          </div>
          <span className="vs-wt-foot-hint">
            {last ? "完成后进入主界面，可随时在设置中重新查看" : "可随时在左侧切换步骤或跳过引导"}
          </span>
          <div className="vs-wt-foot-actions">
            <button
              type="button"
              className="vs-btn"
              onClick={() => setStep((s) => Math.max(0, s - 1))}
              disabled={step === 0 || saving}
            >
              <Icon name="arrowLeft" size={14} />
              上一步
            </button>
            <button
              type="button"
              className="vs-btn primary"
              onClick={nextStep}
              disabled={saving}
            >
              {saving ? "保存中…" : last ? "完成并进入 StepLens" : "下一步"}
              {!last && <Icon name="arrowRight" size={14} />}
            </button>
          </div>
        </footer>
      </main>
    </div>
  );
}
