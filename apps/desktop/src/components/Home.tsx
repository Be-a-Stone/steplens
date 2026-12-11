import { useEffect, useState } from "react";
import { api, type PermissionReport, type ProjectSummary } from "../api";

type Props = {
  projects: ProjectSummary[];
  perms: PermissionReport | null;
  recordingId: string | null;
  onOpen: (id: string) => void;
  onCreate: () => void;
  onDelete: (id: string) => void;
  onRecheck: () => void;
  onPermissionSettings: () => void;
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

export default function Home({
  projects,
  perms,
  recordingId,
  onOpen,
  onCreate,
  onDelete,
  onRecheck,
  onPermissionSettings,
  toast,
}: Props) {
  const [covers, setCovers] = useState<Record<string, string>>({});
  const [confirming, setConfirming] = useState<string | null>(null);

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
          <button className="btn primary" onClick={onCreate}>
            ＋ 新建文档
          </button>
        </div>

        {perms && !perms.available && (
          <div className="perm-bar">
            <span>
              <strong>捕获助手不可用。</strong>当前构建未编译出 macOS 捕获组件（需要 Xcode 命令行工具里的 swiftc），
              录制功能将无法使用。
            </span>
          </div>
        )}

        {perms && perms.available && !permsOk && (
          <div className="perm-bar">
            <span>
              <strong>需要系统授权。</strong>未授予
              {!perms.screen && " 屏幕录制"}
              {!perms.screen && !perms.ax && "、"}
              {!perms.ax && " 辅助功能"}
              {!perms.input && " / 输入监控"}，录制将无法圈选或截图。
            </span>
            <span className="spacer" />
            <button className="btn small" onClick={onPermissionSettings}>
              打开系统设置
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
        )}

        {perms && perms.available && permsOk && projects.length > 0 && (
          <div className="perm-bar ok">
            <span>
              <strong>权限就绪</strong>，可以开始录制。
              {!perms.input && "（输入监控未开启：只能录制点击，快捷键不会被捕获）"}
            </span>
            <span className="spacer" />
            <button className="btn small ghost" onClick={onRecheck}>
              重新检测
            </button>
          </div>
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
    </div>
  );
}