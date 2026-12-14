import { PRESET_PLUGINS, type PluginDef } from "../plugins";
import { useModalClose } from "../useModalClose";
import Icon from "./Icon";

type Props = {
  addedIds: string[];
  onAdd: (plugin: PluginDef) => void;
  onClose: () => void;
};

/// 添加插件弹窗：列出预置插件示例，点击加入插件栏（本轮仅 UI 占位）。
export default function PluginPicker({ addedIds, onAdd, onClose }: Props) {
  const { closing, close } = useModalClose(onClose);
  return (
    <div className={`modal-back ${closing ? "closing" : ""}`} onClick={close}>
      <div
        className="modal plugin-picker"
        role="dialog"
        aria-modal="true"
        aria-label="添加插件"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <span className="modal-icon">
            <Icon name="app" size={18} />
          </span>
          <div>
            <h3>添加插件</h3>
            <p>选择要加入插件栏的插件。本轮为界面占位，不连接真实生成能力。</p>
          </div>
        </div>

        <div className="plugin-picker-list">
          {PRESET_PLUGINS.map((p) => {
            const added = addedIds.includes(p.id);
            return (
              <div key={p.id} className={`plugin-choice ${added ? "added" : ""}`}>
                <span className="plugin-choice-icon">
                  <Icon name={p.icon} size={16} />
                </span>
                <div className="plugin-choice-main">
                  <b>{p.name}</b>
                  <small>{p.desc}</small>
                </div>
                {added ? (
                  <span className="plugin-added">已添加</span>
                ) : (
                  <button className="btn small primary" onClick={() => onAdd(p)}>
                    添加
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <div className="modal-foot">
          <button className="btn ghost" onClick={close}>
            完成
          </button>
        </div>
      </div>
    </div>
  );
}