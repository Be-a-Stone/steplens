import { SETTINGS_CATEGORIES, type SettingsCategory } from "./settingsCategories";
import Icon from "./Icon";

type Props = {
  width: number;
  active: SettingsCategory;
  onSelect: (category: SettingsCategory) => void;
  onClose: () => void;
};

/// 设置专用的左侧分类导航（替换首页侧栏，宽度与拖拽分隔条共用）。
export default function SettingsNav({ width, active, onSelect, onClose }: Props) {
  return (
    <aside className="app-sidebar settings-nav" style={{ width }}>
      <div className="settings-nav-head">
        <button className="back with-icon" onClick={onClose}>
          <Icon name="arrowLeft" size={15} />
          返回主页
        </button>
        <div className="settings-nav-title">设置</div>
        <p className="settings-nav-sub">外观、录制与 AI 集成</p>
      </div>

      <nav className="settings-nav-list">
        {SETTINGS_CATEGORIES.map((c) => (
          <button
            key={c.id}
            className={`settings-nav-item ${active === c.id ? "active" : ""}`}
            onClick={() => onSelect(c.id)}
          >
            <span className="settings-nav-icon">
              <Icon name={c.icon} size={16} />
            </span>
            <span className="settings-nav-label">{c.label}</span>
          </button>
        ))}
      </nav>

      <div className="settings-nav-foot">更改在点击「保存设置」后生效</div>
    </aside>
  );
}