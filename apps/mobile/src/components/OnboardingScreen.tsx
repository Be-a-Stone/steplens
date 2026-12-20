import { useCallback, useEffect, useRef, useState } from "react";
import Icon from "./Icon";
import Logo from "./Logo";
import {
  PERMISSION_META,
  STATUS_LABEL,
  checkPermissions,
  openPermissionSettings,
  type PermissionReport,
} from "../permissions";

type Props = {
  onDone: (completed: boolean) => void;
  toast: (t: string) => void;
};

/// 引导页只展示录制相关权限；Shizuku / Root 当前版本不需要，留在权限设置中说明。
const GUIDE_META = PERMISSION_META.filter((m) => m.need !== "not_required");

export default function OnboardingScreen({ onDone, toast }: Props) {
  const [step, setStep] = useState(0);
  const [report, setReport] = useState<PermissionReport | null>(null);
  const [opening, setOpening] = useState(false);
  const alive = useRef(true);

  const refresh = useCallback(async () => {
    const r = await checkPermissions();
    if (alive.current) setReport(r);
  }, []);

  useEffect(() => {
    alive.current = true;
    refresh();
    const onVis = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", onVis);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, 2500);
    return () => {
      alive.current = false;
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("focus", onVis);
      window.clearInterval(timer);
    };
  }, [refresh]);

  const meta = GUIDE_META[step];
  const state = report?.items[meta.key] ?? { status: "unavailable", reason: "正在检测…" };
  const last = step === GUIDE_META.length - 1;

  const grant = async () => {
    setOpening(true);
    try {
      await openPermissionSettings(meta.key);
      toast("已打开系统设置，授权后返回本页");
    } catch (e) {
      toast(String(e instanceof Error ? e.message : e));
    } finally {
      setOpening(false);
    }
  };

  return (
    <div className="screen onboarding-screen">
      <header className="onboarding-head">
        <div className="brand-row">
          <Logo size={30} />
          <div className="brand-copy">
            <b>StepLens</b>
            <small>首次使用引导</small>
          </div>
        </div>
        <button className="btn small ghost" onClick={() => onDone(false)}>
          跳过
        </button>
      </header>

      <div className="onboarding-body">
        <div className="onboarding-progress" aria-label="引导进度">
          {GUIDE_META.map((m, i) => (
            <span key={m.key} className={`pip ${i === step ? "on" : i < step ? "done" : ""}`} />
          ))}
          <span className="onboarding-count">
            {step + 1} / {GUIDE_META.length}
          </span>
        </div>

        <div className="onboarding-card">
          <span className="onboarding-icon">
            <Icon name={meta.icon} size={28} />
          </span>
          <h1>开启{meta.label}</h1>
          <p className="onboarding-desc">{meta.desc}</p>
          {meta.need === "optional" && (
            <div className="onboarding-unavailable">
              <Icon name="info" size={14} />
              <span>可选权限，不影响录制；可直接点击「下一步」跳过。</span>
            </div>
          )}

          <div className={`onboarding-status ${state.status}`}>
            <b>{STATUS_LABEL[state.status]}</b>
            <span>{state.reason}</span>
          </div>

          <ol className="perm-steps">
            {meta.steps.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>

          {state.status === "granted" ? (
            <div className="onboarding-ok">
              <Icon name="check" size={15} /> 该项权限已开启
            </div>
          ) : state.status === "denied" ? (
            <button className="btn primary with-icon onboarding-grant" onClick={grant} disabled={opening}>
              <Icon name="arrowRight" size={15} />
              {opening ? "正在打开…" : "去开启"}
            </button>
          ) : (
            <div className="onboarding-unavailable">
              <Icon name="warning" size={14} />
              <span>当前环境不可用或未安装，可先跳过此项，后续在「设置 → 权限设置」中处理。</span>
            </div>
          )}
        </div>

        {report && !report.native && (
          <p className="settings-note">
            Web 预览环境无法获取系统权限状态；在 Android App 中此处显示真实检测结果。
          </p>
        )}
      </div>

      <footer className="onboarding-foot">
        <button
          className="btn ghost with-icon"
          onClick={() => setStep((s) => Math.max(0, s - 1))}
          disabled={step === 0}
        >
          <Icon name="arrowLeft" size={15} />
          上一步
        </button>
        <button className="btn primary" onClick={() => (last ? onDone(true) : setStep((s) => s + 1))}>
          {last ? "完成并进入首页" : "下一步"}
        </button>
      </footer>
    </div>
  );
}
