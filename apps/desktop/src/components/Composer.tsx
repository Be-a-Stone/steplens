import { useState } from "react";
import Icon from "./Icon";

export type ComposerMode = "manual" | "auto";

type Props = {
  mode: ComposerMode;
  /// 手动模式：用输入内容作为文档标题新建。
  onCreate: (title: string) => void;
  /// 自动模式：先由 LLM 生成操作计划，用户确认后真实执行并成文。
  onAuto: (text: string) => void;
  /// 自动模式下的状态/提示文案。
  notice?: string;
  /// 规划/启动中（禁用提交并显示加载态）。
  busy?: boolean;
};

const MANUAL_SUGGESTIONS = ["如何导出月度报表", "新建客户并填写资料", "配置系统通知"];
const AUTO_SUGGESTIONS = [
  "生成一个 Java 环境配置教程",
  "安装并配置 Node.js 开发环境",
  "配置 Git 与 SSH 密钥",
];

/// 对话式输入框：手动模式新建文档；自动模式提交需求生成执行计划。
export default function Composer({ mode, onCreate, onAuto, notice, busy }: Props) {
  const [text, setText] = useState("");
  const auto = mode === "auto";

  const submit = () => {
    if (auto) {
      onAuto(text.trim());
    } else {
      onCreate(text.trim());
      setText("");
    }
  };

  return (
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
          {auto ? "先规划步骤 · 确认后真实执行并生成文档" : "Enter 新建 · Shift+Enter 换行"}
        </span>
        <button className="btn primary with-icon" onClick={submit} disabled={busy}>
          <Icon name={auto ? "sparkles" : "plus"} size={16} />
          {busy ? "规划中…" : auto ? "生成教程" : "新建文档"}
        </button>
      </div>
      {auto && notice && (
        <div className="composer-notice">
          <Icon name="sparkles" size={15} />
          <span>{notice}</span>
        </div>
      )}
      <div className="suggestions">
        {(auto ? AUTO_SUGGESTIONS : MANUAL_SUGGESTIONS).map((s) => (
          <button key={s} className="suggestion" onClick={() => setText(s)}>
            {s}
          </button>
        ))}
      </div>
    </div>
  );
}