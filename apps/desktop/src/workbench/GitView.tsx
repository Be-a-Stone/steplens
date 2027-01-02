import { useEffect, useMemo, useState } from "react";
import { api, type GitChange, type GitStatus } from "../api";
import Icon from "../components/Icon";

type Props = {
  projectId: string | null;
  projectTitle?: string;
  status: GitStatus | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void | Promise<void>;
  onStatus: (status: GitStatus) => void;
  onLog?: (text: string, level?: "info" | "warn" | "success") => void;
};

type ChangeTone = "modified" | "added" | "deleted" | "untracked" | "conflict" | "renamed";

function changeInfo(change: GitChange): { label: string; code: string; tone: ChangeTone } {
  if (change.conflicted) return { label: "冲突", code: "!", tone: "conflict" };
  if (change.untracked) return { label: "未跟踪", code: "?", tone: "untracked" };
  const code = (change.staged ? change.indexStatus : change.worktreeStatus).trim().toUpperCase();
  if (code === "A") return { label: "新增", code: "A", tone: "added" };
  if (code === "D") return { label: "已删除", code: "D", tone: "deleted" };
  if (code === "R" || code === "C") return { label: code === "R" ? "已重命名" : "已复制", code, tone: "renamed" };
  if (code === "U") return { label: "冲突", code: "!", tone: "conflict" };
  return { label: "已修改", code: code || "M", tone: "modified" };
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export default function GitView({
  projectId,
  projectTitle,
  status,
  loading,
  error,
  onRefresh,
  onStatus,
  onLog,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    setActionError(null);
    setNotice(null);
    setMessage("");
  }, [projectId]);

  const stagedChanges = useMemo(
    () => (status?.changes ?? []).filter((c) => c.staged),
    [status],
  );
  const pendingChanges = useMemo(
    () => (status?.changes ?? []).filter((c) => c.untracked || c.unstaged),
    [status],
  );

  const runAction = async (action: () => Promise<GitStatus>, successText?: string) => {
    if (!projectId) return;
    setBusy(true);
    setActionError(null);
    setNotice(null);
    try {
      const next = await action();
      onStatus(next);
      if (successText) {
        setNotice(successText);
        onLog?.(successText, "success");
      }
    } catch (e) {
      const msg = errorText(e);
      setActionError(msg);
      onLog?.(`Git 操作失败：${msg}`, "warn");
    } finally {
      setBusy(false);
    }
  };

  const initRepo = () =>
    void runAction(() => api.gitInit(projectId as string), "已初始化 Git 仓库");

  const stage = (paths: string[]) => {
    if (!paths.length) return;
    void runAction(
      () => api.gitStage(projectId as string, paths),
      paths.length === 1 ? `已暂存：${paths[0]}` : `已暂存 ${paths.length} 个文件`,
    );
  };

  const unstage = (paths: string[]) => {
    if (!paths.length) return;
    void runAction(
      () => api.gitUnstage(projectId as string, paths),
      paths.length === 1 ? `已取消暂存：${paths[0]}` : `已取消暂存 ${paths.length} 个文件`,
    );
  };

  const commit = async () => {
    if (!projectId) return;
    const msg = message.trim();
    if (!msg) {
      setActionError("请输入提交信息");
      return;
    }
    if (!stagedChanges.length) {
      setActionError("请先暂存要提交的文件");
      return;
    }
    setBusy(true);
    setActionError(null);
    setNotice(null);
    try {
      const next = await api.gitCommit(projectId, msg);
      onStatus(next);
      setMessage("");
      setNotice("已提交更改");
      onLog?.(`Git 提交：${msg}`, "success");
    } catch (e) {
      const text = errorText(e);
      setActionError(text);
      onLog?.(`Git 提交失败：${text}`, "warn");
    } finally {
      setBusy(false);
    }
  };

  const refreshButton = (
    <button
      type="button"
      className="wb-sidebar-action"
      title="刷新 Git 状态"
      aria-label="刷新 Git 状态"
      disabled={busy || loading}
      onClick={() => void onRefresh()}
    >
      <Icon name="refresh" size={14} className={loading ? "wb-spin" : undefined} />
    </button>
  );

  return (
    <aside className="wb-sidebar wb-git-sidebar" aria-label="源代码管理">
      <div className="wb-sidebar-head">
        <span className="wb-sidebar-title">源代码管理</span>
        <div className="wb-git-head-actions">{refreshButton}</div>
      </div>
      <div className="wb-sidebar-scroll wb-git-scroll">
        {!projectId ? (
          <div className="wb-git-empty">
            <div className="wb-git-empty-icon">
              <Icon name="git" size={24} />
            </div>
            <b>没有打开的项目</b>
            <p>请先在欢迎页或文档标签中打开一个项目，再查看和管理它的 Git 状态。</p>
          </div>
        ) : loading && !status ? (
          <div className="wb-git-empty">
            <div className="wb-git-empty-icon">
              <Icon name="git" size={24} />
            </div>
            <b>正在读取 Git 状态…</b>
          </div>
        ) : error && !status ? (
          <div className="wb-git-empty">
            <div className="wb-git-empty-icon error">
              <Icon name="warning" size={24} />
            </div>
            <b>无法读取 Git 状态</b>
            <p className="wb-git-error-text">{error}</p>
            <button className="wb-btn block" disabled={loading} onClick={() => void onRefresh()}>
              重试
            </button>
          </div>
        ) : !status?.isRepo ? (
          <div className="wb-git-empty">
            <div className="wb-git-empty-icon">
              <Icon name="git" size={24} />
            </div>
            <b>尚未初始化 Git 仓库</b>
            <p>
              为{projectTitle ? `「${projectTitle}」` : "当前项目"}初始化本地 Git 仓库，
              用于跟踪文档与截图的修改历史。
            </p>
            <button className="wb-btn primary block" disabled={busy || loading} onClick={initRepo}>
              <Icon name="git" size={14} /> {busy ? "正在初始化…" : "初始化 Git 仓库"}
            </button>
          </div>
        ) : (
          <>
            <div className="wb-git-summary">
              <div className="wb-git-branch">
                <Icon name="git" size={14} />
                <span>{status.branch || "HEAD（游离）"}</span>
              </div>
              <div className="wb-git-branch-meta">
                {!status.hasCommits && <span className="wb-git-tag">尚无提交</span>}
                {status.ahead > 0 && <span title="领先远程提交数">↑{status.ahead}</span>}
                {status.behind > 0 && <span title="落后远程提交数">↓{status.behind}</span>}
              </div>
            </div>
            {projectTitle && <div className="wb-git-project-name">{projectTitle}</div>}
            {status.repoPath && (
              <div className="wb-git-path" title={status.repoPath}>
                {status.repoPath}
              </div>
            )}

            {(notice || actionError || error) && (
              <div className={`wb-git-notice ${actionError || error ? "error" : "ok"}`}>
                <Icon name={actionError || error ? "warning" : "check"} size={13} />
                <span>{actionError || error || notice}</span>
              </div>
            )}

            <div className="wb-git-section-head">
              <span>更改</span>
              <span className="wb-sidebar-count">{status.changes.length}</span>
              <span className="wb-git-spacer" />
              {pendingChanges.length > 0 && (
                <button
                  type="button"
                  className="wb-git-link"
                  disabled={busy}
                  onClick={() => stage(pendingChanges.map((c) => c.path))}
                >
                  全部暂存
                </button>
              )}
              {stagedChanges.length > 0 && (
                <button
                  type="button"
                  className="wb-git-link"
                  disabled={busy}
                  onClick={() => unstage(stagedChanges.map((c) => c.path))}
                >
                  全部取消
                </button>
              )}
            </div>

            {status.changes.length === 0 ? (
              <div className="wb-git-clean">
                <Icon name="check" size={14} /> 工作区干净，没有未提交的更改
              </div>
            ) : (
              <div className="wb-git-changes" role="list" aria-label="Git 更改">
                {status.changes.map((change) => {
                  const info = changeInfo(change);
                  return (
                    <div key={change.path} className="wb-git-change" role="listitem">
                      <span
                        className={`wb-git-status tone-${info.tone}`}
                        title={info.label}
                        aria-label={info.label}
                      >
                        {info.code}
                      </span>
                      <span className="wb-git-file" title={change.path}>
                        {change.path}
                      </span>
                      <span className="wb-git-change-actions">
                        {(change.untracked || change.unstaged) && (
                          <button
                            type="button"
                            className="wb-git-icon-btn"
                            title="暂存更改"
                            aria-label={`暂存 ${change.path}`}
                            disabled={busy}
                            onClick={() => stage([change.path])}
                          >
                            <Icon name="plus" size={12} />
                          </button>
                        )}
                        {change.staged && (
                          <button
                            type="button"
                            className="wb-git-icon-btn"
                            title="取消暂存"
                            aria-label={`取消暂存 ${change.path}`}
                            disabled={busy}
                            onClick={() => unstage([change.path])}
                          >
                            <Icon name="minus" size={12} />
                          </button>
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {status.changes.length > 0 && (
              <div className="wb-git-commit">
                <textarea
                  className="wb-git-commit-input"
                  rows={2}
                  placeholder="提交信息（必填）"
                  aria-label="Git 提交信息"
                  value={message}
                  disabled={busy}
                  onChange={(e) => {
                    setMessage(e.target.value);
                    if (actionError) setActionError(null);
                  }}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                      e.preventDefault();
                      void commit();
                    }
                  }}
                />
                <div className="wb-git-commit-foot">
                  <span className="wb-git-staged-count">
                    {stagedChanges.length > 0
                      ? `${stagedChanges.length} 个文件已暂存`
                      : "请先暂存要提交的更改"}
                  </span>
                  <button
                    type="button"
                    className="wb-btn primary wb-git-commit-btn"
                    disabled={busy || !message.trim() || stagedChanges.length === 0}
                    onClick={() => void commit()}
                  >
                    {busy ? "提交中…" : "提交"}
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
