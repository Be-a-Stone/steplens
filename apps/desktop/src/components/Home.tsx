import { useEffect, useState } from "react";
import { api, type PermissionReport, type ProjectSummary } from "../api";
import SettingsPanel from "./SettingsPanel";

type Props = {
  projects: ProjectSummary[];
  perms: PermissionReport | null;
  recordingId: string | null;
  onOpen: (id: string) => void;
  onCreate: () => void;
  onDelete: (id: string) => void;
  onRecheck: () => void;
  toast: (t: string) => void;
};

function relTime(iso: string): string {
  const then = new Date(iso).getTime();
  if (!then) return "";
  const diff = Date.now() - then;
  const min = Math.floor(diff / 60000);
  if (min < 1) return "刚刚";
  if (min < 60) return `${min} 分钟前`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} 小时前`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d} 天前`;
  return new Date(iso).toLocaleDateString("zh-CN");
}

/// 单项权限状态行：已授权显示绿色对勾，未授权显示「去开启」按钮。
function PermItem({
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
    <div className={`perm-item ${granted ? "ok" : ""}`}>
      <span className="perm-dot">{granted ? "✓" : "○"}</span>
      <span className="perm-label">{label}</span>
      {optional && <span className="perm-optional">可选，未开启不影响点击录制</span>}
      <span className="spacer" />
      {granted ? (
        <span className="perm-state">已开启</span>
      ) : (
        <button className="btn small" onClick={onFix}>
          去开启
        </button>
      )}
    </div>
  );
}

export default function Home({
  projects,
  perms,
  recordingId,
  onOpen,
  onCreate,
  onDelete,
  onRecheck,
  toast,
}: Props) {
  const [covers, setCovers] = useState<Record<string, string>>({});
  const [confirming, setConfirming] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showPerm, setShowPerm] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const next: Record<string, string> = {};
      for (const p of projects) {
        if (!p.coverShot) continue;
        try {
          next[p.id] = await api.readShot(p.id, p.coverShot);
        } catch {
          /* 封面失败忽略 */
        }
      }
      if (!cancelled) setCovers(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [projects]);

  const permsOk = perms && perms.available && perms.ax && perms.screen;

  return (
    <div className="screen">
      <div className="home">
        <div className="home-head">
          <div>
            <h1>我的操作文档</h1>
            <p>录制真实操作，自动生成带高亮的分步图文手册。全程本地处理。</p>
          </div>
          <div className="home-actions">
            <button
              className={`perm-status ${permsOk ? "ok" : "warn"}`}
              title={permsOk ? "已获得权限" : "权限未就绪，点击查看并重新检测"}
              onClick={() => {
                onRecheck();
                if (!permsOk) setShowPerm((v) => !v);
              }}
            >
              {permsOk ? "✓ 权限" : "⚠ 权限"}
            </button>
            <button className="btn ghost" onClick={() => setShowSettings(true)}>
              ⚙ 设置
            </button>
            <button className="btn primary" onClick={onCreate}>
              ＋ 新建文档
            </button>
          </div>
        </div>

        {perms && !perms.available && (
          <div className="perm-bar">
            <span>
              {perms.platform === "windows" ? (
                <>
                  <strong>录制功能正在适配 Windows。</strong>
                  当前版本可浏览、编辑文档并导出 HTML / Markdown，录制能力将在后续版本提供。
                </>
              ) : (
                <>
                  <strong>捕获助手不可用。</strong>当前构建未编译出 macOS 捕获组件（需要 Xcode 命令行工具里的 swiftc），
                  录制功能将无法使用。
                </>
              )}
            </span>
          </div>
        )}

        {perms && perms.available && !permsOk && showPerm && (
          <>
            <div className="perm-bar">
              <span>
                <strong>需要系统授权。</strong>
                请开启下列权限，授权后点「重新检测」：
              </span>
              <span className="spacer" />
              <button
                className="btn small"
                onClick={async () => {
                  await api.requestPermissions();
                  toast("已请求屏幕录制与输入监控授权，请在系统提示中允许");
                }}
              >
                一键请求授权
              </button>
              <button
                className="btn small"
                onClick={() => {
                  onRecheck();
                  toast("已重新检测权限");
                }}
              >
                重新检测
              </button>
            </div>
            <div className="perm-items">
              <PermItem
                label="屏幕录制"
                granted={perms.screen}
                onFix={() => api.openPermissionPage("screen")}
              />
              <PermItem
                label="辅助功能"
                granted={perms.ax}
                onFix={() => api.openPermissionPage("ax")}
              />
              <PermItem
                label="输入监控"
                granted={perms.input}
                optional
                onFix={() => api.openPermissionPage("input")}
              />
            </div>
          </>
        )}

        {projects.length === 0 ? (
          <div className="empty">
            <h3>还没有文档</h3>
            <p>点击「新建文档」，然后开始录制你的第一段操作。</p>
            <button className="btn primary" style={{ marginTop: 14 }} onClick={onCreate}>
              ＋ 新建文档
            </button>
          </div>
        ) : (
          <div className="grid">
            {projects.map((p) => (
              <div key={p.id} className="card" onClick={() => onOpen(p.id)}>
                <div className="cover">
                  {covers[p.id] ? (
                    <img src={covers[p.id]} alt="" />
                  ) : (
                    <span>暂无截图</span>
                  )}
                </div>
                <div className="body">
                  <div className="title">{p.title}</div>
                  <div className="meta">
                    <span>{p.stepCount} 个步骤</span>
                    {p.appName && (
                      <>
                        <span className="dot" />
                        <span>{p.appName}</span>
                      </>
                    )}
                    <span className="dot" />
                    <span>{relTime(p.updatedAt)}</span>
                  </div>
                  <div className="row-actions">
                    {recordingId === p.id ? (
                      <span className="open-hint" style={{ color: "var(--accent)" }}>
                        ● 录制中
                      </span>
                    ) : (
                      <span className="open-hint">打开 →</span>
                    )}
                    {confirming === p.id ? (
                      <span style={{ display: "flex", gap: 6 }}>
                        <button
                          className="btn small danger"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDelete(p.id);
                            setConfirming(null);
                          }}
                        >
                          确认删除
                        </button>
                        <button
                          className="btn small ghost"
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfirming(null);
                          }}
                        >
                          取消
                        </button>
                      </span>
                    ) : (
                      <button
                        className="btn small ghost"
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirming(p.id);
                        }}
                      >
                        删除
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {showSettings && (
        <SettingsPanel onClose={() => setShowSettings(false)} toast={toast} />
      )}
    </div>
  );
}