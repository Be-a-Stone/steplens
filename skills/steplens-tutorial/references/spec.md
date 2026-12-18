# tutorial.json 字段说明

```json
{
  "title": "如何在示例网站导出月报",
  "appName": "示例网站",
  "windowTitle": "示例网站 - 月度报表",
  "steps": [
    {
      "title": "点击右上角「导出」",
      "description": "在报表页面右上角工具栏找到「导出」按钮并点击。",
      "kind": "click",
      "image": "shots/step-01.png",
      "highlight": { "x": 0.72, "y": 0.08, "w": 0.12, "h": 0.05, "shape": "rect" },
      "redactions": [{ "x": 0.05, "y": 0.1, "w": 0.2, "h": 0.03, "kind": "blur" }],
      "textAnnotations": [{ "text": "注意这里", "x": 0.55, "y": 0.02, "size": 0.03 }],
      "note": "补充备注（可选）"
    }
  ]
}
```

## 顶层字段

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `title` | string | 是 | 教程标题 |
| `appName` | string | 否 | 应用 / 网站名称 |
| `windowTitle` | string | 否 | 窗口标题 |
| `id` | string | 否 | 项目 ID（仅字母、数字、`-`、`_`，最长 64 位）；默认自动生成 |
| `steps` | array | 是 | 步骤列表 |
| `slug` | string | 否 | 输出 HTML / Markdown 的默认文件名 |

## 步骤字段

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `title` | string | 步骤标题 |
| `description` | string | 步骤说明 |
| `kind` | string | `click` / `double_click` / `right_click` / `key_press` / `scroll` / `type` / `focus` / `manual` / `multi_select` / `text_select` / `zoom` / `drag` |
| `image` | string | 截图路径，相对 `tutorial.json` 或绝对路径；PNG / JPG / WebP |
| `highlight` | object | 自动圈选区域，字段 `x` `y` `w` `h`，可选 `shape`: `rect`（默认）或 `ellipse` |
| `annotations` | array | 额外圈选标注，元素同 `highlight` |
| `redactions` | array | 敏感信息打码，`x` `y` `w` `h`，可选 `kind`: `blur`（默认）或 `fill` |
| `textAnnotations` | array | 文字标注，`text`、`x`、`y`，可选 `size`（默认 `0.03`，相对截图宽度） |
| `target` | object | 可选控件信息：`role`、`name`、`description`、`path` |
| `note` | string | 备注（不显示在导出页面，保留在 StepLens 文档中） |
| `hidden` | boolean | 是否在导出中隐藏，默认 `false` |

## 坐标约定

所有坐标均为 **0–1 归一化比例**，相对截图画面左上角：

- `x / w` 相对截图宽度，`y / h` 相对截图高度。
- 例如截图宽 1200、高 800，按钮位于像素 `(864, 64)`、大小 `144 × 40`，则：
  `x = 864 / 1200 = 0.72`，`y = 64 / 800 = 0.08`，`w = 144 / 1200 = 0.12`，`h = 40 / 800 = 0.05`。

## 输出结构

```
tutorial-output/
├── tutorial.html              # 单文件自包含教程页
├── tutorial.md                # Markdown 教程
├── shots/                     # Markdown 引用的截图
└── steplens-project/
    └── <id>/
        ├── document.json      # StepLens 文档数据
        └── shots/             # 文档截图
```

将 `steplens-project/<id>` 整个文件夹复制到 StepLens 的项目目录即可在应用中打开，或生成时加 `--install-steplens` 自动安装。
