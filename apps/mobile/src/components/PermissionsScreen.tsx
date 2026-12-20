import { useCallback, useEffect, useRef, useState } from "react";
import Icon from "./Icon";
import {
  NEED_LABEL,
  PERMISSION_META,
  STATUS_LABEL,
  checkPermissions,
  openPermissionSettings,
  type PermissionKey,
  type PermissionReport,
} from "../permissions";

type Props = {
  onBack: () => void;
  toast: (t: string) => void;
};

export default function PermissionsScreen({ onBack, toast }: Props) {
  const [report, setReport] = useState<PermissionReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [opening, setOpening] = useState<PermissionKey | null>(null);
  const alive = useRef(true);

  const refresh = useCallback(async () => {
    setBusy(true);
    try {
      const r = await checkPermissions();
      if (alive.current) setReport(r);
    } finally {
      if (alive.current) setBusy(false);
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    refresh();
    const onVis = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", onVis);
    // 从系统设置返回时页面可能不触发 visibilitychange，定时轮询兜底。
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

  const open = async (key: PermissionKey) => {
    setOpening(key);
    try {
      await openPermissionSettings(key);
      toast("已打开系统设置，授权后返回本页");
    } catch (e) {
      toast(String(e instanceof Error ? e.message : e));
    } finally {
      setOpening(null);
    }
  };

  return (
    <div className="screen settings-screen">
      <header className="mobile-header">
        <div className="brand-row">
          <button className="icon-btn" aria-label="返回" onClick={onBack}>
            <Icon name="arrowLeft" size={18} />
          </button>
          <div className="brand-copy">
            <b>权限设置</b>
            <small>实时检测授权状态</small>
          </div>
        </div>
        <button className="btn small ghost with-icon" onClick={refresh} disabled={busy}>
          <Icon name="refresh" size={14} />
          {busy ? "检测中…" : "刷新"}
        </button>
      </header>

      <div className="settings-body perm-body">
        {report && !report.native && (
          <div className="perm-note">
            <Icon name="warning" size={15} />
            <span>当前为 Web 预览环境，无法读取真实的系统权限状态；以下状态为明确的占位提示，请在 Android App 中查看。</span>
          </div>
        )}

        <div className="perm-list">
          {PERMISSION_META.map((meta) => {
            const state = report?.items[meta.key] ?? { status: "unavailable", reason: "正在检测…" };
            const st = state.status;
            const canOpen = st !== "unavailable";
            return (
              <div className={`perm-card ${st}`} key={meta.key}>
                <div className="perm-card-head">
                  <span className="perm-card-icon">
                    <Icon name={meta.icon} size={18} />
                  </span>
                  <div className="perm-card-title">
                    <b>{meta.label}</b>
                    <small>{meta.short}</small>
                  </div>
                  <div className="perm-card-pills">
                    <span className={`perm-need-pill ${meta.need}`}>
                      {NEED_LABEL[meta.need]}
                    </span>
                    <span className={`perm-state-pill ${st}`}>
                      {st === "granted" && <Icon name="check" size={12} />}
                      {STATUS_LABEL[st]}
                    </span>
                  </div>
                </div>
                <p className="perm-card-desc">{meta.desc}</p>
                <div className="perm-reason">
                  <Icon name={st === "granted" ? "check" : st === "denied" ? "warning" : "close"} size={13} />
                  <span>{state.reason}</span>
                </div>
                <ol className="perm-steps">
                  {meta.steps.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ol>
                <div className="perm-card-foot">
                  {meta.need === "not_required" ? (
                    <span className="perm-ok muted">
                      <Icon name="check" size={14} /> 当前不需要，可忽略
                    </span>
                  ) : st === "granted" ? (
                    <span className="perm-ok">
                      <Icon name="check" size={14} /> 已授权
                    </span>
                  ) : canOpen ? (
                    <button
                      className="btn small primary with-icon"
                      onClick={() => open(meta.key)}
                      disabled={opening === meta.key}
                    >
                      <Icon name="arrowRight" size={14} />
                      {opening === meta.key ? "正在打开…" : "去开启"}
                    </button>
                  ) : (
                    <button className="btn small" disabled>
                      不可用
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <p className="settings-note">
          权限状态由 Android 系统实时读取，不会伪造；返回本页或点「刷新」可更新状态。
        </p>
      </div>
    </div>
  );
}
