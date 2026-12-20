import { PRESET_PLUGINS, type PluginDef } from "../plugins";
import { useModalClose } from "../useModalClose";
import Icon from "./Icon";

type Props = {
  addedIds: string[];
  onAdd: (plugin: PluginDef) => void;
  onRemove: (id: string) => void;
  onClose: () => void;
};

/// 插件中心：展示内置插件的能力亮点、发布方式与安装入口，可加入或移出侧栏插件区。
export default function PluginPicker({ addedIds, onAdd, onRemove, onClose }: Props) {
  const { closing, close } = useModalClose(onClose);
  return (
    <div className={`modal-back ${closing ? "closing" : ""}`} onClick={close}>
      <div
        className="modal plugin-picker"
        role="dialog"
        aria-modal="true"
        aria-label="插件中心"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <span className="modal-icon">
            <Icon name="app" size={18} />
          </span>
          <div>
            <h3>插件中心</h3>
            <p>
              安装内置插件，把录好的教程快速整理成可发布到 CSDN、微信公众号、知乎、掘金的内容。
              插件仅在本机运行，不保存 Cookie / AppSecret，不自动登录或发布，安装版与便携版均可使用。
            </p>
          </div>
        </div>

        <div className="plugin-picker-guide" aria-label="插件使用引导">
          <div className="plugin-picker-step">
            <b>1</b>
            <span>安装插件</span>
            <small>点击「安装插件」加入侧栏</small>
          </div>
          <div className="plugin-picker-step">
            <b>2</b>
            <span>选择文档</span>
            <small>预览内容并生成发布包</small>
          </div>
          <div className="plugin-picker-step">
            <b>3</b>
            <span>确认后发布</span>
            <small>一键复制 / 打开编辑器，手动确认发布</small>
          </div>
        </div>

        <div className="plugin-picker-list">
          {PRESET_PLUGINS.map((p) => {
            const added = addedIds.includes(p.id);
            const modeText = p.publish
              ? `${p.publish.platform} · ${p.publish.modeLabel}`
              : `本地工具 · ${p.formatLabel}`;
            return (
              <article key={p.id} className={`plugin-choice ${added ? "added" : ""}`}>
                <div className="plugin-choice-head">
                  <span className="plugin-choice-icon">
                    <Icon name={p.icon} size={18} />
                  </span>
                  <div className="plugin-choice-main">
                    <div className="plugin-choice-name">
                      <b>{p.name}</b>
                      <span className={`plugin-mode-tag ${p.publish ? "publish" : "local"}`}>
                        {modeText}
                      </span>
                    </div>
                    <small>{p.desc}</small>
                  </div>
                  {added ? (
                    <span className="plugin-added-group">
                      <span className="plugin-added">
                        <Icon name="check" size={12} /> 已启用
                      </span>
                      <button className="btn small ghost" onClick={() => onRemove(p.id)}>
                        移除
                      </button>
                    </span>
                  ) : (
                    <button className="btn small primary" onClick={() => onAdd(p)}>
                      安装插件
                    </button>
                  )}
                </div>
                <div className="plugin-choice-highlights">
                  {p.highlights.map((h) => (
                    <span key={h}>
                      <Icon name="check" size={11} />
                      {h}
                    </span>
                  ))}
                </div>
              </article>
            );
          })}
        </div>

        <div className="modal-foot plugin-picker-foot">
          <span className="plugin-picker-count">
            已启用 {addedIds.length} / {PRESET_PLUGINS.length} 个插件 · 全部在本机运行
          </span>
          <button className="btn ghost" onClick={close}>
            完成
          </button>
        </div>
      </div>
    </div>
  );
}
