# ADR 0002 · 文档数据模型

- 状态：草案（M1 开始前定稿）
- 日期：2026-12-11

## 目标

一个 JSON 文档格式，同时满足：

1. 三端读写同一份数据；
2. 截图与坐标在 Retina / 多屏 / 不同分辨率下不错位；
3. 可版本演进，旧文件在新版本中仍能打开；
4. 可增量保存（录制中途崩溃不丢已录内容）。

## 结构草案

```json
{
  "schemaVersion": 1,
  "id": "01JXXXXXXXXXXXXXXXXXXX",
  "title": "如何导出月度报表",
  "createdAt": "2026-12-11T09:30:00Z",
  "updatedAt": "2026-12-11T09:41:12Z",
  "capture": {
    "appName": "Numbers",
    "bundleId": "com.apple.iWork.Numbers",
    "locale": "zh-CN"
  },
  "screens": [
    {
      "index": 0,
      "scaleFactor": 2.0,
      "virtualBounds": { "x": 0, "y": 0, "w": 3456, "h": 2234 },
      "note": "坐标为虚拟屏幕物理像素；scaleFactor 独立记录，渲染时不再推导"
    }
  ],
  "steps": [
    {
      "id": "01JYYYYYYYYYYYYYYYYYYY",
      "index": 1,
      "title": "点击「导出」",
      "description": "在右上角工具栏找到导出按钮。",
      "shot": {
        "file": "shots/01JZZZ.png",
        "screenIndex": 0,
        "scaleFactor": 2.0
      },
      "annotation": {
        "auto": true,
        "type": "rect",
        "bounds": { "x": 2980, "y": 96, "w": 168, "h": 64 },
        "confidence": 0.94
      },
      "manualAnnotations": [],
      "target": {
        "role": "AXButton",
        "name": "导出",
        "path": "Numbers > 主窗口 > 工具栏 > 导出",
        "bounds": { "x": 2980, "y": 96, "w": 168, "h": 64 }
      },
      "source": {
        "kind": "click",
        "t": 1284,
        "appId": "com.apple.iWork.Numbers"
      },
      "redaction": [],
      "hidden": false
    }
  ]
}
```

## 已定约束

| 项 | 约定 |
|---|---|
| 坐标系 | 一律是虚拟屏幕的**物理像素**，左上角为原点，允许负值（多屏在主屏左侧时） |
| 缩放 | `scaleFactor` 随画面记录，渲染时做除法，不做隐含假设 |
| 标注 | `annotation.auto` 区分"系统生成"和"用户手画"，两者独立存储，互不覆盖 |
| 步骤顺序 | 显式 `index` 字段，不依赖数组顺序 |
| 图片 | 与文档同目录的 `shots/` 下，文档内只存相对路径 |
| 版本 | `schemaVersion` 整数单调递增，加载时按版本逐级迁移 |

## 待定

- 是否内联标注的多边形/箭头几何（当前仅矩形）。
- 图片存储格式：PNG 无损 vs WebP 体积。M1 期间用 PNG，导出时再压缩。
- 大文档（>200 步）的加载与渲染性能，需在 M2 实测。