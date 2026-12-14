import { useState } from "react";
import { relTime, type ProjectSummary, type Settings } from "../api";
import Icon from "./Icon";
import Logo from "./Logo";

type Props = {
  projects: ProjectSummary[];
  settings: Settings;
  onOpen: (id: string) => void;
  onCreate: (title?: string) => void;
  onDelete: (id: string) => void;
  toast: (t: string) => void;
};

type Mode = "manual" | "auto";

const MANUAL_SUGGESTIONS = ["如何导出月度报表", "新建客户并填写资料", "配置系统通知"];
const AUTO_SUGGESTIONS = ["生成一个 Java 环境配置教程"];

export default function HomeScreen({ projects, settings, onOpen, onCreate, onDelete, toast }: Props) {
  const [mode, setMode] = useState<Mode>("manual");
  const [text, setText] = useState("");
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const auto = mode === "auto";

  const submit = () => {
    if (auto) {
      toast("AI 自动生成在移动端为界面预览，暂未接入执行能力");
      return;
    }
    onCreate(text.trim());
    setText("");
  };

  return (
    <div className="screen home-screen">
      <header className="mobile-header">
        <div className="brand-row">
          <Logo size={30} />
          <div className="brand-copy">
            <b>StepLens</b>
            <small>分步文档助手</small>
          </div>
        </div>
        <span className="perm-pill">
          <span className="dot" />
          本地演示
        </span>
      </header>

      <div className="home">
        <section className="hero">
          <h1>{auto ? "描述需求，AI 自动生成教程" : "录制你的操作，自动成文"}</h1>
          <p>
            {auto
              ? "输入要生成的教程需求，由产品自动完成并成文（预览版）。"
              : "移动端可浏览、编辑与导出示例文档；桌面端录制后可在手机上查看。"}
          </p>
        </section>

        <div className="mode-tabs" role="tablist" aria-label="工作模式">
          <button
            role="tab"
            aria-selected={mode === "manual"}
            className={`mode-tab ${mode === "manual" ? "on" : ""}`}
            onClick={() => setMode("manual")}
          >
            <span className="mode-tab-icon">
              <Icon name="cursor" size={16} />
            </span>
            <span className="mode-tab-text">
              <b>手动录制</b>
              <small>自己操作，边录边截图</small>
            </span>
          </button>
          <button
            role="tab"
            aria-selected={mode === "auto"}
            className={`mode-tab ${mode === "auto" ? "on" : ""}`}
            onClick={() => setMode("auto")}
          >
            <span className="mode-tab-icon">
              <Icon name="sparkles" size={16} />
            </span>
            <span className="mode-tab-text">
              <b>AI 自动生成</b>
              <small>描述需求，自动成文</small>
            </span>
            <span className="mode-badge">预览版</span>
          </button>
        </div>

        <div className={`composer ${auto ? "auto" : ""}`}>
          <textarea
            className="composer-input"
            rows={2}
            value={text}
            placeholder={
              auto
                ? "输入要生成的教程，例如：生成一个 Java 环境配置教程…"
                : "描述要录制的操作，或输入文档标题…"
            }
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
          />
          <div className="composer-foot">
            <span className="composer-hint">
              {auto ? "界面预览 · 不会执行自动操控" : "Enter 新建 · Shift+Enter 换行"}
            </span>
            <button className="btn primary with-icon" onClick={submit}>
              <Icon name={auto ? "sparkles" : "plus"} size={16} />
              {auto ? "生成教程" : "新建文档"}
            </button>
          </div>
          <div className="suggestions">
            {(auto ? AUTO_SUGGESTIONS : MANUAL_SUGGESTIONS).map((s) => (
              <button key={s} className="suggestion" onClick={() => setText(s)}>
                {s}
              </button>
            ))}
          </div>
        </div>

        <section className="recent">
          <div className="section-head">
            <h2>最近文档</h2>
            <span className="count">{projects.length} 个</span>
          </div>

          {projects.length === 0 ? (
            <div className="home-empty">
              <Icon name="doc" size={26} />
              <p>还没有文档。输入标题或点击上方「新建文档」，开始第一份记录。</p>
            </div>
          ) : (
            <div className="doc-list">
              {projects.map((p) => (
                <article key={p.id} className="doc-card">
                  <button
                    className="doc-open"
                    aria-label={`打开文档：${p.title}`}
                    onClick={() => onOpen(p.id)}
                  >
                    <span className="doc-cover">
                      <Icon name="image" size={20} />
                    </span>
                    <span className="doc-main">
                      <span className="doc-title">{p.title || "未命名文档"}</span>
                      <span className="doc-meta">
                        <span>
                          <Icon name="doc" size={12} /> {p.stepCount} 步
                        </span>
                        {p.appName && (
                          <span>
                            <Icon name="app" size={12} /> {p.appName}
                          </span>
                        )}
                        <span>
                          <Icon name="clock" size={12} /> {relTime(p.updatedAt)}
                        </span>
                      </span>
                    </span>
                    <Icon name="arrowRight" size={16} />
                  </button>
                  <div className="doc-actions">
                    {confirmId === p.id ? (
                      <span className="confirm-row">
                        <button
                          className="icon-btn danger"
                          aria-label="确认删除"
                          onClick={() => {
                            onDelete(p.id);
                            setConfirmId(null);
                          }}
                        >
                          <Icon name="check" size={15} />
                        </button>
                        <button
                          className="icon-btn"
                          aria-label="取消删除"
                          onClick={() => setConfirmId(null)}
                        >
                          <Icon name="close" size={15} />
                        </button>
                      </span>
                    ) : (
                      <button
                        className="icon-btn subtle"
                        aria-label={`删除文档：${p.title}`}
                        onClick={() => setConfirmId(p.id)}
                      >
                        <Icon name="trash" size={15} />
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        <p className="home-foot">
          导出目录：<code>{settings.exportDir}</code>
        </p>
      </div>
    </div>
  );
}
