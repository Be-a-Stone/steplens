import type { DataInfo } from "../api";
import { useModalClose } from "../useModalClose";
import Icon from "./Icon";

type Props = {
  info: DataInfo;
  onClose: () => void;
};

/// 首次启动说明：展示运行形态、数据目录与两版本功能范围差异。
export default function FirstRunDialog({ info, onClose }: Props) {
  const { closing, close } = useModalClose(onClose);
  const portable = info.edition === "portable";
  return (
    <div className={`modal-back ${closing ? "closing" : ""}`} onClick={close}>
      <div
        className="modal first-run-modal"
        role="dialog"
        aria-modal="true"
        aria-label="首次启动说明"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <span className="modal-icon">
            <Icon name="info" size={18} />
          </span>
          <div>
            <h3>欢迎使用 StepLens v{info.currentVersion}</h3>
            <p>
              当前运行形态：
              <b>{portable ? "便携版" : "安装版"}</b>（build={info.buildVariant}）
            </p>
          </div>
        </div>
        <div className="first-run-body">
          <div className="first-run-paths">
            <div>
              <span>数据目录</span>
              <code>{info.dataDir}</code>
            </div>
            <div>
              <span>项目目录</span>
              <code>{info.projectsDir}</code>
            </div>
          </div>
          <ul className="first-run-notes">
            {portable ? (
              <>
                <li>便携版数据保存在 exe 同级的 StepLensData/（可用 STEPLENS_DATA_DIR 覆盖），设置、项目、插件配置与 WebView 数据均与安装版隔离。</li>
                <li>保留手动录制、编辑导出、内置插件与可选 AI 文案；不包含 AI 自动生成 / 屏幕操控 / MCP 服务。</li>
                <li>检查更新为只读检查，下载新版便携版并替换 exe 即可升级；同一数据目录只允许运行一个实例。</li>
              </>
            ) : (
              <>
                <li>安装版数据保存在 %APPDATA%\StepLens（macOS 为 ~/Library/Application Support/StepLens），与便携版数据目录相互隔离。</li>
                <li>保留完整功能：手动录制、AI 自动生成、屏幕操控工具与 MCP 服务。</li>
                <li>同一数据目录只允许运行一个实例；可在「设置 → 关于」查看完整诊断信息。</li>
              </>
            )}
          </ul>
        </div>
        <div className="modal-foot">
          <button className="btn primary" onClick={close}>
            知道了
          </button>
        </div>
      </div>
    </div>
  );
}
