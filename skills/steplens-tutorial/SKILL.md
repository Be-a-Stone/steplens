---
name: stepslens-tutorial
description: 制作软件或网页的分步图文教程并输出 StepLens 兼容文档。当用户要求写操作教程、分步指南、SOP、上手文档，或希望把真实操作整理成带截图与标注的 HTML / Markdown / StepLens 项目时使用。支持在任何已安装 Python 3 的电脑上独立运行，并可直接安装到 StepLens 桌面端。
---

# StepLens 教程制作 Skill

把一次真实的软件 / 网页操作过程，整理成带截图、控件高亮与文字说明的分步教程。产物与 StepLens 桌面端完全兼容，同时提供可直接分发的 HTML 与 Markdown。

## 何时使用

- 用户说「帮我做一个 XX 的教程 / 操作手册 / 使用指南 / SOP」。
- 用户想把某个网站或软件的点击、输入、导航步骤整理成图文步骤。
- 用户需要生成 `document.json` + `shots/` 的 StepLens 项目，或需要 HTML / Markdown 教程。

## 工作流程

1. **明确目标**：确认要演示的应用 / 网页、起始状态、目标结果与目标读者。若用户已给出明确步骤，按用户步骤；否则先整理步骤大纲再开始。
2. **采集步骤与截图**：
   - 优先使用当前环境可用的截图 / 桌面操控工具真实操作并逐步截图；无法操作时，请用户提供截图与操作描述。
   - 每一步保存一张截图到工作目录的 `shots/`（PNG / JPG / WebP 均可），文件名建议 `step-01.png`、`step-02.png`。
   - 记录操作类型：`click`、`double_click`、`right_click`、`key_press`、`scroll`、`type`、`focus`、`manual` 等。
   - 截图前注意隐藏或打码密码、令牌、个人隐私信息。
3. **编写教程描述文件 `tutorial.json`**（完整字段见 `references/spec.md`）：
   - `title`：教程标题；`appName`：应用或网站名称。
   - `steps`：按顺序列出每一步，包含 `title`、`description`、`kind`、`image`。
   - `highlight`：被点击控件在截图中的位置，使用 0–1 归一化坐标 `{ "x": 0.72, "y": 0.08, "w": 0.12, "h": 0.05, "shape": "rect" }`（`shape` 可为 `rect` 或 `ellipse`）。不确定时可省略，或给一个大致范围。
   - `redactions`：隐私打码区域，坐标同样为 0–1 归一化比例。
   - `textAnnotations`：截图上的补充文字标注。
4. **运行生成脚本**（仅依赖 Python 3 标准库）：

   ```bash
   python scripts/build_tutorial.py tutorial.json --out ./tutorial-output
   ```

   常用选项：
   - `--install-steplens`：同时把生成的 StepLens 项目安装到本机 StepLens 的项目目录（Windows `%APPDATA%\StepLens\projects\`，macOS `~/Library/Application Support/StepLens/projects/`；也可用环境变量 `STEPLENS_PROJECTS_DIR` 指定）。
   - `--no-html` / `--no-markdown`：跳过对应格式输出。
   - `--name <文件名>`：自定义 HTML / Markdown 文件名（默认沿用标题或 `tutorial`）。

5. **校验交付**：
   - 输出目录包含 `tutorial.html`（单文件自包含，可直接分享）、`tutorial.md` 与 `shots/`、以及 `steplens-project/<id>/document.json` + `shots/`。
   - 若本机已安装 StepLens 且使用 `--install-steplens`，提示用户重新打开 StepLens 即可在文档列表看到该教程，并可在其中继续编辑、打码或导出 Word / PDF。
   - 若加了 `redactions`，提醒用户在交付前确认敏感信息已遮盖。

## 质量要求

- 每一步只讲一个动作，标题简短（不超过 20 字），说明一句话讲清「在哪里、做什么、会发生什么」。
- 截图清晰、包含操作前后的关键界面；高亮位置尽量贴合控件外框。
- 不编造未经验证的界面或步骤；无法确认时向用户询问或在步骤中注明。
- 涉及账号、密钥、个人信息时主动添加 `redactions` 或建议用户替换截图。

## 文件说明

- `scripts/build_tutorial.py`：生成 StepLens 项目、HTML 与 Markdown 的自包含脚本。
- `references/spec.md`：`tutorial.json` 字段说明与坐标约定。
- `examples/example.json`：最小示例，可直接运行体验。
