import type { ReactNode } from "react";
import { useModalClose } from "../useModalClose";

type Props = {
  version: string;
  body: string;
  onClose: () => void;
};

/// 版本更新提示：展示 CHANGELOG 中当前版本的段落（轻量 Markdown 渲染）。
export default function UpdateDialog({ version, body, onClose }: Props) {
  const { closing, close } = useModalClose(onClose);
  const nodes: ReactNode[] = [];
  let list: string[] = [];

  const flushList = () => {
    if (list.length) {
      nodes.push(
        <ul className="update-list" key={`ul-${nodes.length}`}>
          {list.map((t, i) => (
            <li key={i}>{t}</li>
          ))}
        </ul>,
      );
      list = [];
    }
  };

  body.split("\n").forEach((raw, idx) => {
    const line = raw.trimEnd();
    if (line.startsWith("- ")) {
      list.push(line.slice(2));
      return;
    }
    flushList();
    if (line.startsWith("## [")) {
      // 版本标题已由弹窗标题展示，跳过。
      return;
    }
    if (line.startsWith("### ")) {
      nodes.push(
        <h4 className="update-h4" key={idx}>
          {line.slice(4).trim()}
        </h4>,
      );
    } else if (line.startsWith("## ")) {
      nodes.push(
        <h3 className="update-h3" key={idx}>
          {line.slice(3).trim()}
        </h3>,
      );
    } else if (line.trim() !== "") {
      nodes.push(<p key={idx}>{line}</p>);
    }
  });
  flushList();

  return (
    <div className={`modal-back ${closing ? "closing" : ""}`} onClick={close}>
      <div
        className="modal update-modal"
        role="dialog"
        aria-modal="true"
        aria-label="版本更新说明"
        onClick={(e) => e.stopPropagation()}
      >
        <h3>版本更新 · v{version}</h3>
        <div className="update-body">{nodes}</div>
        <div className="modal-foot">
          <button className="btn primary" onClick={close}>
            知道了
          </button>
        </div>
      </div>
    </div>
  );
}