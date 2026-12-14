import type { ProjectSummary } from "../api";
import type { PluginDef } from "../plugins";
import { relTime } from "../format";
import Icon from "./Icon";
import Logo from "./Logo";

type Props = {
  projects: ProjectSummary[];
  recordingId: string | null;
  confirming: string | null;
  onConfirmChange: (id: string | null) => void;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
  onCreate: () => void;
  onOpenSettings: () => void;
  permsOk: boolean;
  onPermClick: () => void;
  // 插件区
  plugins: PluginDef[];
  pluginsCollapsed: boolean;
  onTogglePlugins: () => void;
  onAddPlugin: () => void;
  onPluginSelect: (plugin: PluginDef) => void;
  width: number;
};

export default function AppSidebar({
  projects,
  recordingId,
  confirming,
  onConfirmChange,
  onOpen,
  onDelete,
  onCreate,
  onOpenSettings,
  permsOk,
  onPermClick,
  plugins,
  pluginsCollapsed,
  onTogglePlugins,
  onAddPlugin,
  onPluginSelect,
  width,
}: Props) {
  return (
    <aside className="app-sidebar" style={{ width }}>
      <div className="app-sidebar-head">
        <div className="sidebar-brand">
          <Logo size={26} />
          <div className="sidebar-brand-copy">
            <span className="name">StepLens</span>
            <span className="tag">分步文档助手</span>
          </div>
        </div>
        <button className="btn primary new-doc-btn with-icon" onClick={onCreate}>
          <Icon name="plus" size={16} />
          新建文档
        </button>
        <p className="sidebar-mode-hint">手动录制 · 新建后开始录制</p>
      </div>

      {/* 插件区（与文档同栏分区展示） */}
      <div className={`sidebar-plugins ${pluginsCollapsed ? "collapsed" : ""}`}>
        <div className="sidebar-section sidebar-plugins-head">
          {!pluginsCollapsed && <span>插件</span>}
          <button
            className="icon-btn rail-collapse"
            title={pluginsCollapsed ? "展开插件" : "收起插件"}
            onClick={onTogglePlugins}
          >
            <Icon name={pluginsCollapsed ? "chevronRight" : "chevronDown"} size={15} />
          </button>
        </div>
        <div className="sidebar-plugins-list">
          {plugins.map((p) => (
            <button
              key={p.id}
              className="plugin-item"
              title={p.name}
              onClick={() => onPluginSelect(p)}
            >
              <span className="plugin-icon">
                <Icon name={p.icon} size={16} />
              </span>
              {!pluginsCollapsed && <span className="plugin-name">{p.name}</span>}
            </button>
          ))}
          <button className="plugin-item add" title="添加插件" onClick={onAddPlugin}>
            <span className="plugin-icon">
              <Icon name="plus" size={16} />
            </span>
            {!pluginsCollapsed && <span className="plugin-name">添加插件</span>}
          </button>
        </div>
      </div>

      <div className="sidebar-section">
        <span>我的文档</span>
        <span className="sidebar-count">{projects.length}</span>
      </div>

      <div className="sidebar-list">
        {projects.length === 0 ? (
          <div className="sidebar-empty">
            <Icon name="doc" size={22} />
            <span>还没有文档</span>
          </div>
        ) : (
          projects.map((p) => (
            <div key={p.id} className="session-item">
              <button
                className="session-open"
                title={p.title}
                aria-label={`打开文档：${p.title}`}
                onClick={() => onOpen(p.id)}
              >
                <span className="session-avatar">
                  <Icon name="doc" size={15} />
                </span>
                <span className="session-main">
                  <span className="session-title">{p.title}</span>
                  <span className="session-meta">
                    <span>{p.stepCount} 步</span>
                    <span className="dot-sep">·</span>
                    <span>{relTime(p.updatedAt)}</span>
                    {recordingId === p.id && (
                      <>
                        <span className="dot-sep">·</span>
                        <span className="rec-tag">录制中</span>
                      </>
                    )}
                  </span>
                </span>
              </button>
              {confirming === p.id ? (
                <span className="session-confirm">
                  <button
                    className="icon-btn confirm"
                    title="确认删除"
                    aria-label="确认删除"
                    onClick={() => {
                      onDelete(p.id);
                      onConfirmChange(null);
                    }}
                  >
                    <Icon name="check" size={15} />
                  </button>
                  <button
                    className="icon-btn"
                    title="取消"
                    aria-label="取消删除"
                    onClick={() => onConfirmChange(null)}
                  >
                    <Icon name="close" size={15} />
                  </button>
                </span>
              ) : (
                <button
                  className="icon-btn subtle session-del"
                  title="删除文档"
                  aria-label={`删除文档：${p.title}`}
                  onClick={() => onConfirmChange(p.id)}
                >
                  <Icon name="trash" size={14} />
                </button>
              )}
            </div>
          ))
        )}
      </div>

      <div className="sidebar-foot">
        <button
          className={`perm-status ${permsOk ? "ok" : "warn"}`}
          title={permsOk ? "已获得权限" : "权限未就绪，点击查看并重新检测"}
          onClick={onPermClick}
        >
          <Icon name={permsOk ? "check" : "warning"} size={14} />
          <span>权限</span>
        </button>
        <button className="icon-btn" title="设置" onClick={onOpenSettings}>
          <Icon name="settings" size={17} />
        </button>
      </div>
    </aside>
  );
}