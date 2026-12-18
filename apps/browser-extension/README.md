# StepLens 网页教程录制扩展

适用于 Chrome / Edge 等 Chromium 浏览器的 Manifest V3 扩展，用于更方便地录制网页上的操作并生成 StepLens 教程。

## 功能

- 录制网页上的点击、双击、右键、输入 / 选择、滚动、快捷键与页面跳转。
- 每一步自动截取当前视口截图，并记录目标控件在截图中的归一化位置（用于自动圈选）。
- 弹窗内可编辑标题、步骤标题与说明，删除单步。
- 导出：
  - **教程包 (.zip)**：包含单文件 HTML、Markdown、`shots/` 截图，以及可直接放入 StepLens 桌面端的 `StepLens-project/<id>/document.json` + `shots/`。
  - 单独导出 HTML（截图内嵌，单文件可分享）。
  - 单独导出 Markdown（截图内嵌）。

## 安装（开发模式）

1. 打开 `chrome://extensions`（Edge 为 `edge://extensions`）。
2. 开启右上角「开发者模式」。
3. 点击「加载已解压的扩展程序」，选择本目录 `apps/browser-extension`。
4. 将 StepLens 图标固定到工具栏。

## 使用

1. 打开要录制操作的网页。
2. 点击工具栏中的 StepLens 扩展图标，填写教程标题，点击「开始录制」。
3. 在网页上正常操作：点击、输入、滚动或跳转到新页面都会被记录并截图。
4. 回到弹窗点击「停止录制」，可修改步骤文案或删除多余步骤。
5. 点击「导出教程包 (.zip)」保存。解压后：
   - 直接打开 `.html` 查看 / 分享教程；
   - 把 `StepLens-project/<id>` 文件夹复制到 StepLens 项目目录，即可在桌面端继续编辑、打码并导出 Word / PDF：
     - Windows：`%APPDATA%\StepLens\projects\`
     - macOS：`~/Library/Application Support/StepLens/projects/`

## 权限说明

- `storage` / `unlimitedStorage`：保存录制步骤与截图。
- `<all_urls>` / `activeTab` / `scripting`：在任意网页注入内容脚本并截取当前标签页可见区域。
- 所有数据仅保存在浏览器本地存储中，不会上传到任何服务器。
