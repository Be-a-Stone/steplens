/// 构建变体：Windows 便携版通过 VITE_PORTABLE_BUILD=1 构建（对应 Cargo feature `portable`），
/// 不包含 AI 自动操控（AI 自动生成 / 屏幕操控 / MCP 服务）。安装版与开发构建为完整功能。
export const PORTABLE_BUILD = import.meta.env.VITE_PORTABLE_BUILD === "1";

export const AI_AUTOMATION_ENABLED = !PORTABLE_BUILD;
