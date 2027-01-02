import { useEffect } from "react";
import Icon from "../components/Icon";

type Props = {
  projectTitle?: string;
  /// existing=true：项目已经创建（例如 AI 自动生成），只是询问是否补做 Git 初始化。
  existing?: boolean;
  onChoice: (enableGit: boolean) => void;
  onCancel?: () => void;
};

export default function GitInitPrompt({ projectTitle, existing = false, onChoice, onCancel }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCancel?.();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onCancel]);

  return (
    <div
      className="modal-back wb-git-prompt-back"
      role="presentation"
      onMouseDown={() => onCancel?.()}
    >
      <div
        className="modal wb-git-prompt"
        role="dialog"
        aria-modal="true"
        aria-labelledby="wb-git-prompt-title"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <span className="modal-icon wb-git-prompt-icon">
            <Icon name="git" size={18} />
          </span>
          <div>
            <h3 id="wb-git-prompt-title">
              {existing ? "是否为新项目启用 Git？" : "是否为新项目启用 Git？"}
            </h3>
            <p>
              {existing
                ? "新项目已经生成，可以为它初始化一个本地 Git 仓库，便于跟踪文档与截图的修改历史。"
                : "新建项目前请选择是否启用 Git 版本管理。启用后会在这个项目目录中初始化一个本地 Git 仓库。"}
            </p>
          </div>
        </div>

        {projectTitle && (
          <div className="wb-git-prompt-project">
            <Icon name="doc" size={14} />
            <span>{projectTitle}</span>
          </div>
        )}

        <ul className="wb-git-prompt-points">
          <li>仅在项目目录中执行 <code>git init</code>，不会自动提交或关联远程仓库。</li>
          <li>启用后可在左侧活动栏的「源代码管理」中查看状态、暂存并提交更改。</li>
          <li>选择「暂不启用」时，项目照常{existing ? "打开" : "创建"}，稍后仍可在 Git 面板中初始化。</li>
        </ul>

        <div className="modal-foot wb-git-prompt-foot">
          {onCancel && (
            <button type="button" className="btn ghost" onClick={onCancel}>
              取消
            </button>
          )}
          <button type="button" className="btn" onClick={() => onChoice(false)}>
            暂不启用
          </button>
          <button type="button" className="btn primary with-icon" onClick={() => onChoice(true)}>
            <Icon name="git" size={14} />
            启用 Git 并初始化
          </button>
        </div>
      </div>
    </div>
  );
}
