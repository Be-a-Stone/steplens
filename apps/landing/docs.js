// StepLens 产品文档页：侧边栏目录、搜索、本页目录、上一页/下一页、中英文切换与主题切换（含圆形扩散动效）。
(function () {
  const LANG_KEY = "steplens.landing.lang";
  const THEME_KEY = "steplens.landing.theme";

  const safeGet = (key) => {
    try {
      return localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  };
  const safeSet = (key, value) => {
    try {
      localStorage.setItem(key, value);
    } catch (e) {
      /* ignore */
    }
  };

  /* ---------------- 文案 ---------------- */
  const UI = {
    zh: {
      docs: "文档",
      home: "返回首页",
      download: "下载",
      toc: "目录",
      searchPlaceholder: "搜索文档",
      searchLabel: "搜索文档",
      onPage: "本页",
      footerTag: "纯本地操作",
      backHome: "返回官网首页",
      empty: "没有找到匹配的文档",
      menuAria: "打开目录",
      langAria: "切换语言",
      langTitle: "切换中文 / English",
      themeToDark: "切换深色主题",
      themeToLight: "切换浅色主题",
      themeTitle: "切换浅色 / 深色主题",
      pageTitle: (t) => `${t} · StepLens 文档`,
      metaDesc:
        "StepLens 产品文档：录制、自动圈选、编辑标注、多格式导出、AI 文案与自动生成、Agent Skill、浏览器扩展、设置与常见问题。",
      docsBrand: "产品文档",
      prevLabel: "上一页",
      nextLabel: "下一页",
    },
    en: {
      docs: "Docs",
      home: "Back to home",
      download: "Download",
      toc: "Contents",
      searchPlaceholder: "Search docs",
      searchLabel: "Search docs",
      onPage: "On this page",
      footerTag: "Fully local",
      backHome: "Back to homepage",
      empty: "No matching documents",
      menuAria: "Open contents",
      langAria: "Switch language",
      langTitle: "Switch 中文 / English",
      themeToDark: "Switch to dark theme",
      themeToLight: "Switch to light theme",
      themeTitle: "Toggle light / dark theme",
      pageTitle: (t) => `${t} · StepLens Docs`,
      metaDesc:
        "StepLens product docs: recording, auto highlight, editing and markup, multi-format export, AI copy and auto-generate, Agent Skill, browser extension, settings and FAQ.",
      docsBrand: "Product docs",
      prevLabel: "Previous",
      nextLabel: "Next",
    },
  };

  /* ---------------- StepLens 产品文档数据 ---------------- */
  const DOCS = {
    zh: {
      groups: [
        {
          id: "getting-started",
          title: "开始使用",
          pages: [
            {
              id: "overview",
              title: "产品概览",
              lead: "StepLens 在你正常操作软件时安静地记录每一次点击，在截图上自动圈出被点中的控件并生成说明文字，录制结束即可得到一份可直接分发、分步阅读的操作手册。",
              tags: ["纯本地操作", "Rust 核心", "桌面 + Android Beta"],
              sections: [
                {
                  id: "what-is-steplens",
                  title: "StepLens 是什么",
                  html: `<p>StepLens 是一款把真实操作变成清晰的图文分步文档的工具。点击、双击、右键、快捷键、滚动，以及多选、选中文字、缩放、拖动等交互都会被识别并合并为步骤。</p>
<p>核心用 <strong>Rust</strong> 编写，桌面壳基于 <strong>Tauri 2 + React</strong>：同一份跨平台核心，启动快、常驻录制时内存占用低。文档与截图保存在本机的一个普通文件夹里，整个目录可以直接迁移。</p>
<div class="docs-note"><b>纯本地操作</b>录制、截图、脱敏、编排、导出全部留在本机；AI 文案是可选项，未启用时默认走本地规则模板，不请求网络。</div>`
                },
                {
                  id: "highlights",
                  title: "核心亮点",
                  html: `<ul>
<li><strong>控件级自动圈选</strong>：高亮位置来自系统无障碍树 / UI Automation 的控件外框，圆心落在被点中的控件上，而不是靠 AI 猜坐标。</li>
<li><strong>自动识别更多操作</strong>：复选框勾选、列表与表格多选、选中文字、缩放与拖动都能识别，并记录为结构化「识别详情」。</li>
<li><strong>一份内容，四种交付</strong>：同一份步骤与标注可导出 HTML 分享页、Markdown、Word（.docx）或 PDF。</li>
<li><strong>可选 AI 能力</strong>：AI 文案优化与 AI 自动生成（Windows 预览），未配置或调用失败时自动回退，不中断使用。</li>
<li><strong>纯本地操作</strong>：默认无需联网、0 云端，文档与截图始终留在你的电脑上。</li>
</ul>`
                },
                {
                  id: "platforms",
                  title: "支持的平台",
                  html: `<div class="docs-table-wrap"><table>
<thead><tr><th>平台</th><th>形态</th><th>说明</th></tr></thead>
<tbody>
<tr><td>Windows 10 / 11 x64</td><td>NSIS 安装版 / 免安装便携版</td><td>安装版为完整功能，含 AI 自动生成（预览）与屏幕操控工具；便携版保留手动录制、编辑导出、内置插件与可选 AI 文案，不含 AI 自动操控与屏幕操控</td></tr>
<tr><td>macOS 13+</td><td>通用 DMG（Apple Silicon / Intel）</td><td>录制 → 自动圈选 → 编辑 → 导出；AI 自动生成暂不支持</td></tr>
<tr><td>Android Beta 版</td><td>APK（Android 7.0+）</td><td>无障碍屏幕录制并自动生成步骤与截图，文档浏览、编辑与快速发送；导出界面演示，真实文件导出接入中</td></tr>
</tbody>
</table></div>`
                },
                {
                  id: "where-to-start",
                  title: "从哪里开始",
                  html: `<ul>
<li>第一次使用：阅读 <a href="#install">安装与平台支持</a>，然后跟着 <a href="#first-recording">第一次录制</a> 完成一份文档。</li>
<li>想了解录制时记录了什么：查看 <a href="#auto-highlight">自动圈选与截图</a> 与 <a href="#actions">操作识别</a>。</li>
<li>准备交付文档：阅读 <a href="#editor">编辑器与步骤管理</a>、<a href="#export">多格式导出与分享</a>。</li>
<li>需要桌面自动化：查看 <a href="#ai-auto">AI 自动生成</a> 与 <a href="#mcp">MCP 服务</a>。</li>
<li>其他创作方式：查看 <a href="#skill">Agent Skill 教程制作</a> 与 <a href="#browser-extension">浏览器录制扩展</a>。</li>
</ul>`
                },
              ],
            },
            {
              id: "install",
              title: "安装与平台支持",
              lead: "StepLens 提供 Windows 安装版与便携版、macOS 通用 DMG 与 Android Beta 版 APK。按平台选择对应产物即可开始使用。",
              tags: ["下载", "系统要求"],
              sections: [
                {
                  id: "install-windows",
                  title: "Windows",
                  html: `<ul>
<li><strong>安装版</strong>（<code>StepLens_&lt;版本&gt;_x64-setup.exe</code>）：双击运行按向导安装，支持自定义安装目录，可在应用内检查更新并自动安装新版本。</li>
<li><strong>便携版</strong>（<code>StepLens_&lt;版本&gt;_x64-portable.exe</code>）：免安装，下载后直接运行；数据保存在 exe 同级的 <code>StepLensData/</code>（可用 <code>STEPLENS_DATA_DIR</code> 覆盖），与安装版 <code>%APPDATA%\\StepLens</code> 隔离。保留手动录制、编辑导出、内置插件与可选 AI 文案，不含 AI 自动生成 / 自动操控、屏幕操控与 MCP 服务；检查更新为只读检查，提供更新说明与便携版下载链接，需手动下载并替换 exe。</li>
</ul>
<p>安装包未做代码签名，首次运行可能触发 SmartScreen 提示，请选择「更多信息 → 仍要运行」。</p>`
                },
                {
                  id: "install-macos",
                  title: "macOS",
                  html: `<ul>
<li>下载通用 DMG（<code>StepLens_&lt;版本&gt;_universal.dmg</code>），同时支持 Apple Silicon 与 Intel，要求 macOS 13 及以上。</li>
<li>打开 DMG，将 <code>StepLens.app</code> 拖入「应用程序」。</li>
<li>产物使用本地自签名、未做 Apple 公证，首次打开需在「系统设置 → 隐私与安全性」中允许。</li>
</ul>
<p>首次录制前需授权屏幕录制、辅助功能与输入监控权限，应用内会给出权限状态与引导。</p>`
                },
                {
                  id: "install-android",
                  title: "Android Beta 版",
                  html: `<p>Android 端（Android 7.0+）支持基于无障碍服务与 MediaProjection 的屏幕录制：在编辑器中点击「开始录制」并授权屏幕共享后，点击/长按其他应用中的控件即可自动记录步骤与截图，返回 StepLens 点击「结束录制」即可得到文档；同时支持文档浏览、编辑、快速发送与导出界面演示。</p><p>权限设置仅包含无障碍服务（录制必需）与悬浮窗（可选）；当前版本不需要 Root 或 Shizuku 权限，详见 <a href="#android-permissions">Android 权限与后台录制</a>。</p>`
                },
                {
                  id: "data-location",
                  title: "数据位置",
                  html: `<div class="docs-table-wrap"><table>
<thead><tr><th>平台</th><th>配置与数据位置</th></tr></thead>
<tbody>
<tr><td>macOS</td><td><code>~/Library/Application Support/StepLens/</code></td></tr>
<tr><td>Windows</td><td><code>%APPDATA%\\StepLens\\</code></td></tr>
</tbody>
</table></div>
<p>每个文档本身是一个独立文件夹（<code>document.json</code> + <code>shots/</code>），可放在任意位置并整目录迁移。</p>`
                },
              ],
            },
            {
              id: "android-permissions",
              title: "Android 权限与后台录制",
              lead: "Android 端录制只需要无障碍服务与系统屏幕录制授权；Root 与 Shizuku 均不需要。",
              tags: ["Android", "权限", "后台录制"],
              sections: [
                {
                  id: "android-permission-accessibility",
                  title: "无障碍服务（录制必需）",
                  html: `<p>用于采集点击 / 长按步骤、控件文字与屏幕位置，并自动圈选控件。未开启「StepLens 操作采集」时无法开始录制。</p>
<p>开启方式：设置 → 权限设置 → 无障碍服务 →「去开启」，在系统「无障碍」设置中找到「StepLens 操作采集」并打开开关。</p>`
                },
                {
                  id: "android-permission-overlay",
                  title: "悬浮窗（可选）",
                  html: `<p>悬浮窗权限用于在其它应用上层显示控件，当前版本录制期间通过系统前台服务通知进行控制，不开启悬浮窗也能正常录制；该权限预留给后续悬浮控制条。</p>`
                },
                {
                  id: "android-screen-capture",
                  title: "屏幕录制授权与前台服务",
                  html: `<p>每次点击「开始录制」后，系统会弹出屏幕共享授权对话框，可选择共享整个屏幕或单个应用。授权成功后录制由前台服务（MediaProjection 截屏）与无障碍服务共同维持，Android 10 及以上会在通知栏显示常驻的「StepLens 正在录制」通知，可点击通知返回 StepLens 或使用通知中的「结束录制」。</p>
<div class="docs-note"><b>权限说明</b>当前版本不需要 Root 或 Shizuku 权限，不会调用 su 或 Shizuku 特权接口；未安装 Shizuku、未 Root 或未授权均不影响录制、编辑、导出与分享。</div>`
                },
                {
                  id: "android-background",
                  title: "后台录制",
                  html: `<p>StepLens 退到后台或切换到其它应用后仍会继续录制。可在「设置 → 权限设置」中配置「开始录制后自动退到后台」（配置键 <code>background.autoMoveToBack</code>，默认开启）：</p>
<ul>
<li><strong>开启</strong>：录制授权成功后自动把 StepLens 移到后台，方便直接操作目标应用。</li>
<li><strong>关闭</strong>：录制开始后停留在编辑器，需要手动切换到目标应用；录制仍由前台服务保持。</li>
</ul>
<p>锁屏、系统回收进程或部分厂商省电 / 后台限制可能中断录制；建议录制期间保持设备解锁，并允许 StepLens 后台运行。该设置保存在本机 localStorage，重启应用后保留。</p>`
                },
              ],
            },
            {
              id: "first-recording",
              title: "第一次录制",
              lead: "从新建文档到导出一份分步手册，只需录制、编辑、导出三步。",
              sections: [
                {
                  id: "record-steps",
                  title: "操作步骤",
                  html: `<ol class="docs-steps">
<li><b>新建文档并开始录制</b><br>在首页点击开始录制（或按全局快捷键 <code>Ctrl+Shift+F9</code>），主窗口自动收起。</li>
<li><b>正常操作软件</b><br>点击、快捷键、滚动等操作会被实时记录并截图，录制悬浮球显示已录制时长与步骤数量。</li>
<li><b>结束录制回到编辑器</b><br>停止后自动圈选控件、合并连续滚动并生成标题与说明；可在右侧修改文案与标注。</li>
<li><b>选择格式一键导出</b><br>导出为 HTML 分享页、Markdown、Word 或 PDF，并可将文档按结构化文本分享给其他 agent。</li>
</ol>`
                },
                {
                  id: "recording-tips",
                  title: "录制时的小提示",
                  html: `<ul>
<li>录制悬浮球支持拖动、短按暂停/继续、长按结束，并可自动贴边，不会进入截图或计入步骤。</li>
<li>录制中按屏幕标注快捷键（默认 <code>Ctrl+Shift+F6</code>）可截取当前屏幕进入标注，保存后作为新步骤加入当前文档。</li>
<li>录制期间请勿执行与教程无关的窗口切换，保持步骤条理清晰。</li>
</ul>`
                },
              ],
            },
          ],
        },
        {
          id: "recording",
          title: "录制与识别",
          pages: [
            {
              id: "auto-highlight",
              title: "自动圈选与截图",
              lead: "StepLens 在每次操作发生时立即截帧，并根据控件位置自动圈出重点区域。",
              sections: [
                {
                  id: "how-highlight-works",
                  title: "圈选是如何计算的",
                  html: `<p>高亮区域来自系统无障碍树 / UI Automation 提供的控件外框，圆心落在被点中的控件上。遇到容器级控件或浏览器内部控件树不完整时，会退回固定小圆或窗口级标注，你可以在编辑器里用滑杆调整大小，或在框选/打码工具中手动补标。</p>
<p>连续滚动会按规则合并为一个步骤，避免文档里出现大量重复的滚动记录。</p>`
                },
                {
                  id: "smart-window-capture",
                  title: "智能窗口截图（Windows）",
                  html: `<ul>
<li>截屏前根据操作点 / 前台窗口解析目标窗口：操作发生在单个应用窗口（含内置浏览器）时只截取该窗口区域，并记录窗口标题与应用名。</li>
<li>目标为桌面时截取整个显示器。</li>
<li>切换目标窗口时自动插入「切换到〈窗口标题〉」步骤，并单独截取切换后的目标窗口。</li>
</ul>`
                },
                {
                  id: "capture-limits",
                  title: "已知限制",
                  html: `<ul>
<li>GDI 截屏对部分硬件加速 / 独占全屏窗口可能黑屏。</li>
<li>悬浮窗截图排除依赖较新的 Windows 版本；更早系统仅保证点击不计入步骤。</li>
</ul>`
                },
              ],
            },
            {
              id: "actions",
              title: "操作识别",
              lead: "除点击、双击、右键、快捷键、滚动外，录制还能识别多选、选中文字、缩放与拖动，并以「识别详情」保存在步骤中。",
              sections: [
                {
                  id: "action-types",
                  title: "可识别的操作类型",
                  html: `<div class="docs-table-wrap"><table>
<thead><tr><th>操作</th><th>识别内容</th></tr></thead>
<tbody>
<tr><td>点击 / 双击 / 右键</td><td>操作位置、目标控件名称与角色、控件外框</td></tr>
<tr><td>快捷键</td><td>按键组合及当前焦点控件</td></tr>
<tr><td>滚动</td><td>滚动方向与连续滚动合并</td></tr>
<tr><td>多选</td><td>复选框勾选 / 取消勾选，列表与表格中的选择与 Ctrl 多选，记录选择项名称、角色与状态；列表多选附带当前已选项目快照</td></tr>
<tr><td>选中文字</td><td>鼠标拖动选中与 Ctrl+A 全选，记录选中文本内容与选区矩形</td></tr>
<tr><td>放大 / 缩小</td><td>Ctrl + 滚轮缩放（含触控板捏合）与 Ctrl + <code>+</code> / <code>-</code> / <code>0</code> 快捷键，连续缩放手势合并为一步</td></tr>
<tr><td>拖动</td><td>滑块、滚动条等控件拖动与一般鼠标拖拽，记录起止坐标</td></tr>
</tbody>
</table></div>`
                },
                {
                  id: "detail-field",
                  title: "识别详情",
                  html: `<p>步骤新增可选的 <code>detail</code> 字段，用于保存上述识别结果。编辑器的步骤详情中新增「识别详情」区块展示，规则文案、AI 文案提示词、HTML / Markdown 导出与文档分享文本都会包含这些信息。</p>
<div class="docs-note"><b>兼容性</b>旧文档缺失 <code>detail</code> 字段时按空值处理，可正常打开与导出。</div>`
                },
              ],
            },
            {
              id: "overlay",
              title: "悬浮球与屏幕标注",
              lead: "录制期间悬浮球负责显示状态与控制录制，屏幕标注可把讲解画面直接加入文档。",
              sections: [
                {
                  id: "floating-ball",
                  title: "录制悬浮球",
                  html: `<ul>
<li>实时展示已录制时长与本次录制已记录的步骤数量。</li>
<li><strong>短按暂停 / 继续</strong>：暂停期间冻结录制时长，并忽略鼠标、键盘、滚动事件不生成步骤。</li>
<li><strong>长按约 0.7 秒结束录制</strong>：带长按进度环提示。</li>
<li>可拖动并保持置顶；一段时间未使用后自动平滑吸附到屏幕四周最近边缘，贴边等待时长可配置（1–60 秒）。</li>
<li>悬浮球不进入录制截图，也不计入步骤。</li>
</ul>`
                },
                {
                  id: "annotation",
                  title: "录制中屏幕标注",
                  html: `<p>新增可配置全局快捷键「屏幕标注」（默认 <code>Ctrl+Shift+F6</code>）。仅在录制中可用，未录制时按下会给出明确提示。按下后截取当前屏幕作为底图，打开全屏标注窗口：</p>
<ul>
<li>支持自由画笔、矩形、圆形与 5 种颜色，可撤销、清空、保存或取消（Esc）。</li>
<li>保存后把带标注的画面作为当前录制文档的新步骤「屏幕标注」并关联截图。</li>
<li>取消 / 关闭窗口或结束录制时自动清理并恢复录制输入钩子。</li>
</ul>`
                },
                {
                  id: "overlay-settings",
                  title: "悬浮窗设置",
                  html: `<p>设置 →「悬浮窗」可配置：是否在录制时显示悬浮球、是否显示录制时长与步骤数量、是否自动贴边及贴边等待时长（1–60 秒）。配置持久化到 <code>settings.json</code> 并即时生效，旧版配置缺失时自动补齐默认值。</p>`
                },
              ],
            },
          ],
        },
        {
          id: "editing",
          title: "编辑与导出",
          pages: [
            {
              id: "editor",
              title: "编辑器与步骤管理",
              lead: "编辑器采用三栏布局：左侧步骤列表、中间截图与悬浮工具条、右侧步骤详情。",
              sections: [
                {
                  id: "three-panes",
                  title: "三栏布局",
                  html: `<ul>
<li><strong>步骤列表</strong>：展示每步缩略图、标题与说明，点击切换预览；可拖拽排序、隐藏或删除，隐藏的步骤不会出现在导出里。</li>
<li><strong>截图预览</strong>：支持在截图上框选、打码、添加文字标注，修改后自动保存。</li>
<li><strong>步骤详情</strong>：编辑步骤标题、说明文字、圈选大小、文字标注与控件路径，并展示「识别详情」。</li>
</ul>`
                },
                {
                  id: "document-share",
                  title: "最近文档与分享",
                  leadHtml: "",
                  html: `<p>首页的每张文档卡片在保留「打开」功能旁提供「分享」按钮。点击后读取完整文档并生成适合粘贴到任意 agent 对话的结构化分享文本（文档标题、应用 / 窗口、可见步骤的操作类型、说明、按键、目标控件 / 位置、备注与执行提示），通过 <code>copy_text</code> 命令复制到系统剪贴板，复制成功或失败均有 toast 提示。</p>`
                },
                {
                  id: "editor-save",
                  title: "自动保存",
                  html: `<p>编辑器的修改会自动保存到文档文件夹内的 <code>document.json</code>，无需手动保存；截图保存在同目录的 <code>shots/</code> 中。</p>`
                },
              ],
            },
            {
              id: "markup",
              title: "标注与打码",
              lead: "该强调的强调，该隐藏的隐藏：手动框选、打码遮挡、可拖动文字标注，修改后自动保存。",
              sections: [
                {
                  id: "markup-tools",
                  title: "标注工具",
                  html: `<div class="docs-cards">
<div class="docs-card"><b>框选标注</b><span>手动框出需要强调的区域，颜色与样式可调。</span></div>
<div class="docs-card"><b>打码遮挡</b><span>覆盖敏感信息，导出时会一并合成到截图中。</span></div>
<div class="docs-card"><b>文字标注</b><span>添加可拖动的文字说明，定位到截图任意位置。</span></div>
<div class="docs-card"><b>清除标注</b><span>一键清除当前截图上的手动标注。</span></div>
</div>
<p>自动圈选来自控件外框；当容器级控件退回固定小圆时，可在编辑器里用滑杆调整大小，或切换到圆形 / 方形手动补标。</p>`
                },
                {
                  id: "markup-export",
                  title: "导出时的处理",
                  html: `<p>截图上的圈选、打码与文字会一并合成到导出图像中，同时保留原始截图到所选目录的 <code>shots/</code> 文件夹。</p>`
                },
              ],
            },
            {
              id: "export",
              title: "多格式导出与分享",
              lead: "同一份步骤、说明与叠加标注，可导出 HTML 分享页、Markdown、Word（.docx）或 PDF。",
              sections: [
                {
                  id: "export-formats",
                  title: "支持的导出格式",
                  html: `<div class="docs-table-wrap"><table>
<thead><tr><th>格式</th><th>适用场景</th></tr></thead>
<tbody>
<tr><td>HTML 分享页</td><td>单个可离线打开的网页，适合直接发给同事或嵌入知识库</td></tr>
<tr><td>Markdown</td><td>纯文本步骤与图片链接，便于版本管理与二次编辑</td></tr>
<tr><td>HTML + Markdown</td><td>同时产出两种格式</td></tr>
<tr><td>Word（.docx）</td><td>正式文档与流程手册</td></tr>
<tr><td>PDF</td><td>固定版式分发与归档</td></tr>
</tbody>
</table></div>`
                },
                {
                  id: "export-settings",
                  title: "导出设置",
                  html: `<p>设置 →「导出设置」可同时配置「导出位置」与「默认保存格式」（HTML 分享页 / Markdown / HTML + Markdown / Word / PDF）。导出对话框打开时按默认保存格式预选，仍可临时改选其他格式。</p>
<p>旧版 <code>settings.json</code> 缺失 <code>exportFormat</code> 时自动补齐为 HTML，其余配置保持不变。</p>`
                },
                {
                  id: "export-files",
                  title: "导出产物",
                  html: `<ul>
<li>步骤列表、说明文字与叠加标注会写入导出文件。</li>
<li>截图同时复制到导出目录的 <code>shots/</code> 文件夹。</li>
<li>隐藏的步骤不会出现在导出结果中。</li>
</ul>`
                },
              ],
            },
          ],
        },
        {
          id: "ai",
          title: "AI 能力",
          pages: [
            {
              id: "ai-copy",
              title: "AI 文案",
              lead: "标题与说明也可以交给 AI：支持可配置的 OpenAI 兼容接口（默认 DeepSeek）。",
              sections: [
                {
                  id: "ai-copy-usage",
                  title: "使用方式",
                  html: `<ul>
<li>在设置 →「AI 文案」中启用 AI 并填写 API Key，选择接口与模型（默认预设 DeepSeek）。</li>
<li>录制结束后可自动生成文案，或在编辑器里手动点击「AI 优化文案」。</li>
<li>支持「优化全文」覆盖文档标题与全部文案，或「在原基础上优化」保留原意润色。</li>
</ul>`
                },
                {
                  id: "ai-copy-fallback",
                  title: "失败回退",
                  html: `<div class="docs-note"><b>不中断</b>未启用 AI 或接口调用失败时，自动回退到本地规则文案，不影响录制、编辑与导出。</div>
<p>只有你主动启用 AI 文案时才会请求所配置的接口；其余录制、脱敏、编排与导出都在本机完成。</p>`
                },
                {
                  id: "ai-copy-prompts",
                  title: "提示词模板",
                  html: `<p>提示词模板的配置并入「AI 文案」配置页内，可切换与编辑模板，原有模板数据与选中项保持不变。</p>`
                },
              ],
            },
            {
              id: "ai-auto",
              title: "AI 自动生成（Windows 预览）",
              lead: "描述教程需求，由 LLM 规划受约束的操作计划；确认后在 Windows 上真实执行并逐步截图成文。",
              sections: [
                {
                  id: "ai-auto-flow",
                  title: "工作流程",
                  html: `<ol class="docs-steps">
<li><b>描述需求</b><br>在首页切到「AI 自动生成」，输入教程需求（例如「生成一个 Java 环境配置教程」）。</li>
<li><b>生成计划并确认</b><br>产品用 LLM 生成操作计划，列出每一步供你确认；下载 / 启动程序等高危动作会在确认弹窗中标注。</li>
<li><b>真实执行并成文</b><br>确认后在 Windows 上逐步执行并截图，生成与手动录制一致的文档，可在编辑器中查看、编辑与导出。</li>
</ol>
<div class="docs-note warn"><b>仅 Windows 预览</b>「AI 自动生成」需先启用 AI 并配置 API Key，且执行前必须确认；macOS 暂不支持自动执行（返回明确提示），Linux 与移动端未实现。执行期间请勿操作鼠标键盘。</div>`
                },
                {
                  id: "ai-auto-browser",
                  title: "网页步骤与浏览器方案",
                  html: `<p>在设置 →「AI 文案」→「浏览器」可选择「内置浏览器」（默认）或「系统默认浏览器」，并实时检测所选方案的控制插件 / 扩展是否已安装。</p>
<ul>
<li><strong>内置浏览器</strong>：计划以 <code>open_url</code> 开头后进入网页上下文，后续点击 / 填写 / 按键由 StepLens 内置浏览器窗口（WebView）按页面可见文字、占位符或标签执行；支持搜索提交、打开第一条结果等常见页面操作，并自动高亮与截图。</li>
<li><strong>系统默认浏览器</strong>：需要安装 StepLens 浏览器控制扩展，未安装时会在执行前给出明确提示。</li>
</ul>`
                },
                {
                  id: "ai-auto-desktop",
                  title: "本机步骤与执行优先级",
                  html: `<p>计划以 <code>launch_app</code> 开头后进入桌面上下文，后续步骤按以下优先级执行：</p>
<div class="docs-table-wrap"><table>
<thead><tr><th>优先级</th><th>执行方式</th><th>说明</th></tr></thead>
<tbody>
<tr><td>1</td><td>computer-use（<code>agent-desktop</code> CLI）</td><td>启动程序、按控件名称点击 / 填写、按键与输入</td></tr>
<tr><td>2</td><td>Windows CLI（<code>wincli</code>）</td><td>启动程序、快照 / 点击 / 填写、键盘输入</td></tr>
<tr><td>3</td><td>内置 Windows UI Automation</td><td>前两者不可用时的兜底</td></tr>
</tbody>
</table></div>
<p>设置 →「屏幕操控」提供两项环境检测（路径 / 版本或失败原因 / 缺失提示，可重新检测），并提供「快速安装并自动配置」入口。安装后自动写入 <code>%APPDATA%\\StepLens\\tools.json</code>、用户环境变量（<code>STEPLENS_COMPUTER_USE_BIN</code> / <code>STEPLENS_WINDOWS_CLI_BIN</code>）与用户 PATH。</p>`
                },
                {
                  id: "ai-auto-limits",
                  title: "已知限制",
                  html: `<ul>
<li>第三方安装器 / 自绘界面的 UI 自动化不保证覆盖所有界面；点击依赖控件的可访问名称，部分应用可能失败并给出错误状态。</li>
<li>网页步骤依赖所选浏览器的页面文字匹配或控制扩展。</li>
</ul>`
                },
              ],
            },
          ],
        },
        {
          id: "ecosystem",
          title: "扩展与集成",
          pages: [
            {
              id: "skill",
              title: "Agent Skill 教程制作",
              lead: "安装 StepLens 教程制作 Skill 后，在另一台已安装 Python 3 的电脑上，也可以让 Agent 把真实操作整理成带截图与标注的分步教程，输出 StepLens 兼容项目、HTML 与 Markdown。",
              tags: ["Agent Skill", "跨电脑使用", "Python 3"],
              sections: [
                {
                  id: "skill-what",
                  title: "它能做什么",
                  html: `<ul>
<li>Agent 按照 Skill 指引采集操作步骤与截图，并编写 <code>tutorial.json</code>（标题、说明、操作类型、归一化高亮 / 打码坐标）。</li>
<li>自带 Python 3 标准库脚本生成 <strong>StepLens 兼容项目</strong>（<code>document.json</code> + <code>shots/</code>）、<strong>单文件 HTML</strong> 与 <strong>Markdown</strong> 教程。</li>
<li>目标电脑无需安装 StepLens 也能直接产出可分享的教程；若装有 StepLens，可一键安装到应用项目目录继续编辑、打码并导出 Word / PDF。</li>
</ul>`
                },
                {
                  id: "skill-install",
                  title: "下载与安装",
                  html: `<p><a href="downloads/steplens-skill.zip"><strong>下载 StepLens Agent Skill（steplens-skill.zip）</strong></a></p>
<ol class="docs-steps">
<li><b>解压</b><br>解压后得到 <code>steplens-tutorial/</code> 目录，内含 <code>SKILL.md</code>、<code>scripts/build_tutorial.py</code>、<code>references/spec.md</code> 与示例。</li>
<li><b>安装到 Agent 的 skills 目录</b><br>用户名下安装：<code>~/.claude/skills/steplens-tutorial/</code>（Windows 为 <code>%USERPROFILE%\\.claude\\skills\\steplens-tutorial\\</code>）；或放到某个项目的 <code>.claude/skills/steplens-tutorial/</code> 中，仅该项目可用。</li>
<li><b>确认环境</b><br>目标电脑只需要 Python 3（脚本仅使用标准库），其他位于该电脑上的 Agent 工具只要支持 <code>SKILL.md</code> 格式即可加载。</li>
</ol>`
                },
                {
                  id: "skill-usage",
                  title: "使用方式与产物",
                  html: `<p>安装后直接对 Agent 说「用 stepslens-tutorial Skill 帮我做一个 XX 的图文教程」即可。Agent 会收集步骤与截图、生成 <code>tutorial.json</code>，然后运行：</p>
<pre><code>python scripts/build_tutorial.py tutorial.json --out ./tutorial-output</code></pre>
<p>常用参数：<code>--install-steplens</code> 自动安装到本机 StepLens 项目目录；<code>--name</code> 自定义输出文件名；<code>--no-html</code> / <code>--no-markdown</code> 跳过对应格式。输出目录包含：</p>
<pre><code>tutorial-output/
├── tutorial.html              # 单文件自包含教程页
├── tutorial.md                # Markdown 教程
├── shots/                     # Markdown 引用的截图
└── steplens-project/
    └── &lt;id&gt;/
        ├── document.json      # StepLens 文档数据
        └── shots/             # 文档截图</code></pre>
<p>将 <code>steplens-project/&lt;id&gt;</code> 文件夹复制到 StepLens 项目目录（Windows <code>%APPDATA%\\StepLens\\projects\\</code>，macOS <code>~/Library/Application Support/StepLens/projects/</code>），重新打开 StepLens 即可看到该教程。</p>`
                },
              ],
            },
            {
              id: "browser-extension",
              title: "浏览器录制扩展",
              lead: "适用于 Chrome / Edge 的 Manifest V3 扩展，用于更方便地录制网页操作：自动截取每一步画面并导出 StepLens 兼容教程包。",
              tags: ["Chrome / Edge", "Manifest V3", "网页录制"],
              sections: [
                {
                  id: "extension-features",
                  title: "功能特性",
                  html: `<ul>
<li>录制网页上的点击、双击、右键、输入 / 选择、滚动、快捷键与页面跳转。</li>
<li>每一步自动截取当前标签页视口截图，并记录控件在截图中的归一化位置用于自动圈选。</li>
<li>弹窗内可修改教程标题、步骤标题与说明，删除或清空步骤。</li>
<li>导出教程包（.zip）：包含单文件 HTML、Markdown、<code>shots/</code> 截图，以及可直接放入 StepLens 桌面端的 <code>StepLens-project/&lt;id&gt;/document.json</code> + <code>shots/</code>。</li>
</ul>
<div class="docs-note"><b>说明</b>本扩展用于手动录制网页操作；与安装版「AI 自动生成」中系统默认浏览器所需的控制扩展相互独立。</div>`
                },
                {
                  id: "extension-install",
                  title: "安装扩展",
                  html: `<p><a href="downloads/steplens-browser-extension.zip"><strong>下载 StepLens 浏览器录制扩展（steplens-browser-extension.zip）</strong></a></p>
<ol class="docs-steps">
<li><b>解压</b><br>解压得到 <code>steplens-browser-extension/</code> 目录（包含 <code>manifest.json</code> 等文件）。</li>
<li><b>打开扩展管理页</b><br>Chrome 访问 <code>chrome://extensions</code>，Edge 访问 <code>edge://extensions</code>。</li>
<li><b>加载扩展</b><br>开启右上角「开发者模式」，点击「加载已解压的扩展程序」，选择解压后的 <code>steplens-browser-extension</code> 目录，并把 StepLens 图标固定到工具栏。</li>
</ol>`
                },
                {
                  id: "extension-usage",
                  title: "录制与导出",
                  html: `<ol class="docs-steps">
<li><b>开始录制</b><br>打开要演示的网页，点击工具栏中的 StepLens 扩展图标，填写教程标题后点击「开始录制」。</li>
<li><b>正常操作网页</b><br>点击、输入、滚动或跳转到新页面都会被自动记录并截图；完成后回到弹窗点击「停止录制」。</li>
<li><b>编辑与导出</b><br>在弹窗中修改标题、步骤标题与说明，点击「导出教程包 (.zip)」（也可单独导出 HTML / Markdown）。</li>
<li><b>在 StepLens 中继续编辑（可选）</b><br>解压教程包，把 <code>StepLens-project/&lt;id&gt;</code> 文件夹复制到 StepLens 项目目录（Windows <code>%APPDATA%\\StepLens\\projects\\</code>，macOS <code>~/Library/Application Support/StepLens/projects/</code>），重新打开 StepLens 即可在文档列表看到该教程，继续打码或导出 Word / PDF。</li>
</ol>`
                },
                {
                  id: "extension-privacy",
                  title: "权限与隐私",
                  html: `<ul>
<li><code>storage</code> / <code>unlimitedStorage</code>：保存录制步骤与截图到浏览器本地存储。</li>
<li><code>&lt;all_urls&gt;</code> / <code>activeTab</code> / <code>scripting</code>：在网页中捕获操作事件并截取当前标签页可见区域。</li>
<li>所有步骤与截图仅保存在本机浏览器中，扩展不会上传任何数据；停止录制后可随时在弹窗中清空。</li>
</ul>`
                },
              ],
            },
            {
              id: "plugins",
              title: "内置插件与快速发布",
              lead: "首页侧栏插件区可添加、移除并持久化管理本地插件；针对 CSDN、微信公众号、知乎、掘金提供快速发布准备流程，安装版与便携版均可使用。",
              tags: ["本地插件", "快速发布", "安装版 / 便携版通用"],
              sections: [
                {
                  id: "plugin-mechanism",
                  title: "插件机制",
                  html: `<ul>
<li>首页侧栏「插件」区展示已添加插件，点击「添加插件」可启用或移除；配置持久化到本地存储。</li>
<li>所有插件在本机完成内容生成与文件写出，不保存 Cookie / AppSecret、不自动登录、不自动发布，也不调用 AI 自动操控 / 屏幕操控 / MCP。</li>
<li>安装版与便携版均可使用；便携版仍不包含 AI 自动操控功能。</li>
<li>点击插件后选择文档，可预览内容、复制到剪贴板、保存到默认目录或选择文件夹；面向发布的插件会生成发布包（正文文件 + <code>shots/</code> + <code>发布说明.txt</code>）。</li>
</ul>`
                },
                {
                  id: "plugin-publish-blogs",
                  title: "CSDN / 知乎 / 掘金快速发布",
                  html: `<ol class="docs-steps">
<li><b>选择文档并检查预览</b><br>在插件窗口选择要发布的文档，检查生成的 Markdown 文章与文件名（如 <code>&lt;标题&gt;.csdn.md</code>）。</li>
<li><b>勾选确认</b><br>阅读平台能力与限制说明，勾选「我了解……由我手动上传截图并确认发布」后才能点击发布准备按钮。</li>
<li><b>一键准备并前往编辑器</b><br>点击「复制正文并打开 CSDN / 知乎 / 掘金编辑器」：自动保存发布包到默认导出目录、复制 Markdown 正文到剪贴板，并打开对应编辑器（<code>editor.csdn.net/md/</code>、<code>zhuanlan.zhihu.com/write</code>、<code>juejin.cn/editor/drafts/new</code>）。</li>
<li><b>粘贴、上传截图并发布</b><br>登录平台账号，粘贴正文，填写标题 / 摘要 / 标签等平台必填项，从发布包的 <code>shots/</code> 文件夹上传截图，检查后手动点击发布。</li>
</ol>
<div class="docs-note warn"><b>合规提示</b>CSDN、知乎、掘金均无官方公开文章写入 API；插件不会保存 Cookie、逆向接口或自动发布，避免账号风控与封禁风险。编辑器改版时可随时回到插件重新复制正文。</div>`
                },
                {
                  id: "plugin-publish-wechat",
                  title: "微信公众号发布准备",
                  html: `<ol class="docs-steps">
<li><b>选择文档并勾选确认</b><br>阅读图片与平台限制说明，勾选确认。</li>
<li><b>保存发布包并打开 HTML 预览</b><br>点击「保存发布包并打开 HTML 预览」：写出内联样式 HTML、<code>shots/</code> 与 <code>发布说明.txt</code>，并用浏览器打开本地预览。</li>
<li><b>复制到公众号后台</b><br>在预览页全选复制，点击「打开公众号后台」进入 <code>mp.weixin.qq.com</code> 新建图文并粘贴。</li>
<li><b>上传图片并手动发布</b><br>正文图片需在后台重新上传（JPG / PNG，单张 &lt;1MB），填写封面与摘要，检查后手动保存草稿或发布。</li>
</ol>
<p>如需通过官方 API 自动创建草稿，推荐使用外部伴随工具（<code>media/uploadimg</code> → <code>material/add_material</code> → <code>draft/add</code>），凭据放环境变量 / 系统钥匙串并配置 IP 白名单；2025-07 起个人主体与未认证账号等已回收 <code>freepublish/*</code> 发布权限，因此不自动发布或群发。</p>`
                },
                {
                  id: "plugin-local-tools",
                  title: "PDF 手册与演示大纲",
                  html: `<ul>
<li><b>PDF 手册导出</b>：复用内置 PDF 导出，标注、打码与文字会合成进截图；截图同时复制到导出目录的 <code>shots/</code>。</li>
<li><b>演示大纲生成</b>：生成按幻灯片分页的 Markdown 大纲（<code>---</code> 分隔），可用于 Marp、Slidev、飞书文档等。</li>
</ul>
<p>各平台官方 API 能力、登录授权、内容 / 图片限制与封禁风险详见仓库文档 <code>docs/research/publishing-feasibility.md</code>。</p>`
                },
              ],
            },
          ],
        },
        {
          id: "settings",
          title: "设置",
          pages: [
            {
              id: "hotkeys",
              title: "全局快捷键",
              lead: "在任意界面通过全局快捷键开始 / 结束录制、新建文档、切换窗口与发起屏幕标注。",
              sections: [
                {
                  id: "default-hotkeys",
                  title: "默认快捷键",
                  html: `<div class="docs-table-wrap"><table>
<thead><tr><th>功能</th><th>默认组合</th><th>行为说明</th></tr></thead>
<tbody>
<tr><td>开始录制</td><td><code>Ctrl+Shift+F9</code></td><td>仅在编辑器中生效，未打开文档时提示先新建或打开</td></tr>
<tr><td>结束录制</td><td><code>Ctrl+Shift+F10</code></td><td>录制中停止并保存，否则忽略</td></tr>
<tr><td>新建录制文档</td><td><code>Ctrl+Shift+F8</code></td><td>任意页面创建「未命名文档」并进入编辑器</td></tr>
<tr><td>新建 AI 文档</td><td><code>Ctrl+Shift+F7</code></td><td>回到主页并切换到「AI 自动生成」模式，聚焦需求输入框</td></tr>
<tr><td>显示 / 隐藏主窗口</td><td><code>Ctrl+Shift+F11</code></td><td>按当前可见性隐藏，或显示并聚焦</td></tr>
<tr><td>屏幕标注</td><td><code>Ctrl+Shift+F6</code></td><td>仅在录制中生效，截取当前屏幕进入标注，保存后作为新步骤</td></tr>
</tbody>
</table></div>`
                },
                {
                  id: "hotkeys-edit",
                  title: "录制与冲突校验",
                  html: `<ul>
<li>在设置 →「全局快捷键」点击快捷键录制框，直接按下组合键即可设为新快捷键；Esc 或失焦取消。</li>
<li>支持 Ctrl / Alt / Shift / Win 修饰键与功能键，录制期间暂停已注册的全局快捷键，避免旧组合被系统截获。</li>
<li>保存时校验格式、重复与冲突；组合冲突会给出「A 与 B 冲突」提示，后端失败时回滚旧快捷键且不写入设置。</li>
<li>录制中触发新建类快捷键会提示先结束录制。</li>
</ul>`
                },
              ],
            },
            {
              id: "preferences",
              title: "偏好设置",
              lead: "设置页集中管理外观、悬浮窗、导出、AI 文案、屏幕操控、全局快捷键、版本检测与网络配置。",
              sections: [
                {
                  id: "pref-appearance",
                  title: "外观 / 主题",
                  html: `<p>桌面端提供「跟随系统 / 浅色 / 深色」三个主题选项，新安装与缺失 <code>theme</code> 字段的旧配置默认使用浅色主题。配置持久化到 <code>settings.json</code>。</p>`
                },
                {
                  id: "pref-overlay",
                  title: "悬浮窗",
                  html: `<p>配置是否在录制时显示悬浮球、是否显示录制时长与步骤数量、是否自动贴边及贴边等待时长（1–60 秒）。</p>`
                },
                {
                  id: "pref-export",
                  title: "导出设置",
                  html: `<p>同时配置「导出位置」与「默认保存格式」（HTML 分享页 / Markdown / HTML + Markdown / Word / PDF）；导出对话框打开时按默认格式预选。</p>`
                },
                {
                  id: "pref-update",
                  title: "版本检测",
                  html: `<ul>
<li><strong>安装版</strong>：点击「检查更新」访问 GitHub Releases，展示当前版本、最新版本与是否有更新；发现新版本时自动解析并展示对应 Release 的更新说明（新增 / 修复 / 变更等条目）。</li>
<li><strong>下载进度与自动安装</strong>：下载新版本安装包时实时展示已下载大小、总大小与百分比进度条；下载完成后校验文件大小与 <code>SHA256SUMS.txt</code> 中的 SHA256，校验通过后 Windows 安装版自动静默覆盖安装并重启进入新版本。</li>
<li><strong>便携版</strong>：点击「检查更新」进行只读版本检查，展示最新版本、更新说明与 Windows 便携版资产链接；点击「下载便携版」在浏览器打开下载，手动替换 exe 即可升级，不会自动下载或安装。</li>
</ul>`
                },
                {
                  id: "pref-network",
                  title: "网络配置",
                  html: `<p>设置 →「网络配置」支持四种代理模式：</p>
<ul>
<li>不使用代理（直连，默认）</li>
<li>使用系统代理</li>
<li>手动代理配置：代理地址、端口、协议（HTTP，支持通过 CONNECT 访问 HTTPS 目标）与可选用户名 / 密码</li>
<li>使用自动配置脚本（PAC）：填写脚本地址</li>
</ul>
<p>配置持久化到 <code>settings.json</code> 的 <code>network</code> 字段，旧版缺失时自动补齐默认直连配置。版本检查、更新包下载、AI 文案、AI 规划与屏幕操控工具下载均统一使用该网络配置。</p>`
                },
              ],
            },
          ],
        },
        {
          id: "data-privacy",
          title: "数据与隐私",
          pages: [
            {
              id: "data",
              title: "数据存储与隐私",
              lead: "纯本地操作：你的操作只留在你的电脑上。文档就是本地的一个文件夹，整个目录可以直接迁移。",
              sections: [
                {
                  id: "document-folder",
                  title: "文档文件夹",
                  html: `<pre><code>my-doc/
├── document.json   # 文档标题、步骤、说明与标注
└── shots/          # 每一步对应的截图</code></pre>
<p>Rust 共享核心，录制、脱敏、编排与导出都在本机完成；默认无需联网，0 云端。</p>`
                },
                {
                  id: "privacy-notes",
                  title: "网络请求说明",
                  html: `<ul>
<li>只有你主动启用 AI 文案时，才会请求所配置的 AI 接口。</li>
<li>启用 AI 自动生成时，会按配置请求 LLM 服务；网页步骤由本机浏览器执行。</li>
<li>设置 →「版本检测」检查更新时会访问 GitHub Releases；下载屏幕操控工具时会访问对应软件源，均遵循「网络配置」中的代理设置。</li>
<li>其余功能均在本机完成，不经过云端。</li>
</ul>`
                },
              ],
            },
          ],
        },
        {
          id: "help",
          title: "帮助",
          pages: [
            {
              id: "faq",
              title: "常见问题",
              lead: "汇总使用 StepLens 时最常见的问题与排查方式。",
              sections: [
                {
                  id: "faq-permissions",
                  title: "权限相关",
                  html: `<p><strong>macOS 已授权但仍提示无权限？</strong>请确认授予的是 StepLens.app 本身，并在首次录制前完成屏幕录制、辅助功能与输入监控三项授权；如产物重建后授权失效，可在「系统设置 → 隐私与安全性」中重新允许。</p>
<p><strong>录制悬浮球消失或无法点击？</strong>请检查是否被安全软件拦截，或当前处于更高权限的窗口之上；可在设置 →「悬浮窗」关闭或调整悬浮球显示。</p>`
                },
                {
                  id: "faq-recording",
                  title: "录制与导出",
                  html: `<ul>
<li><strong>截图黑屏</strong>：GDI 截屏对部分硬件加速 / 独占全屏窗口可能黑屏，可尝试切换窗口模式后重新录制。</li>
<li><strong>浏览器内控件无法准确圈选</strong>：浏览器内部的控件树通常不完整，圈选可能退化为窗口级；可在编辑器里调整圈选大小或手动框选。</li>
<li><strong>导出缺少某些步骤</strong>：被隐藏的步骤不会出现在导出里，请在步骤列表中检查可见性。</li>
</ul>`
                },
                {
                  id: "faq-ai",
                  title: "AI 能力",
                  html: `<ul>
<li><strong>macOS 为什么不能 AI 自动生成？</strong>该功能当前为 Windows 预览，macOS 暂不支持自动执行，会返回明确提示。</li>
<li><strong>AI 文案调用失败怎么办？</strong>会自动回退到本地规则文案，不中断操作；请检查 API Key 有效性与网络配置。</li>
<li><strong>AI 自动生成执行失败？</strong>第三方安装器 / 自绘界面的 UI 自动化不保证覆盖所有界面，可查看「屏幕操控」环境检测与错误提示，或改用手动录制。</li>
</ul>`
                },
                {
                  id: "faq-install",
                  title: "安装与更新",
                  html: `<ul>
<li><strong>Windows 首次打开出现 SmartScreen 提示</strong>：安装包未做代码签名，请选择「更多信息 → 仍要运行」。</li>
<li><strong>macOS 首次打开被阻止</strong>：产物使用本地自签名、未做 Apple 公证，需在「系统设置 → 隐私与安全性」中允许。</li>
<li><strong>便携版为什么不能自动更新？</strong>便携版不执行应用内下载与安装，检查更新只展示更新说明与便携版下载链接；下载新版便携版后退出应用、替换当前 exe 即可，数据目录 <code>StepLensData/</code> 保留不动。</li>
</ul>`
                },
              ],
            },
            {
              id: "mcp",
              title: "MCP 服务与进阶",
              lead: "StepLens 内置本地 HTTP MCP 服务，供本机其他 agent 协同操控屏幕和软件。",
              sections: [
                {
                  id: "mcp-service",
                  title: "启动与连接",
                  html: `<p>在设置 →「屏幕操控」页下方可启动 / 停止 MCP 服务，查看运行状态、服务地址、可用工具列表，并一键复制连接配置。服务默认监听 <code>http://127.0.0.1:18756/mcp</code>（仅本机回环地址）。</p>
<pre><code>{
  "mcpServers": {
    "stepslens": {
      "type": "http",
      "url": "http://127.0.0.1:18756/mcp"
    }
  }
}</code></pre>`
                },
                {
                  id: "mcp-tools",
                  title: "可用工具",
                  html: `<div class="docs-table-wrap"><table>
<thead><tr><th>工具</th><th>作用</th></tr></thead>
<tbody>
<tr><td><code>sl_status</code></td><td>查询服务与运行状态</td></tr>
<tr><td><code>sl_screenshot</code></td><td>智能窗口截图，返回 <code>scope: "window" | "desktop"</code> 与窗口元数据</td></tr>
<tr><td><code>sl_launch_app</code></td><td>启动本机应用</td></tr>
<tr><td><code>sl_click_element</code></td><td>按无障碍名称点击控件</td></tr>
<tr><td><code>sl_set_value</code></td><td>填写输入框 / 表单控件</td></tr>
<tr><td><code>sl_type_text</code></td><td>向当前焦点输入文本</td></tr>
<tr><td><code>sl_press_keys</code></td><td>发送按键组合</td></tr>
<tr><td><code>sl_wait</code></td><td>等待界面稳定</td></tr>
</tbody>
</table></div>`
                },
                {
                  id: "advanced-env",
                  title: "环境变量",
                  html: `<div class="docs-table-wrap"><table>
<thead><tr><th>变量</th><th>说明</th></tr></thead>
<tbody>
<tr><td><code>STEPLENS_COMPUTER_USE_BIN</code></td><td>指定 computer-use（agent-desktop）可执行文件路径</td></tr>
<tr><td><code>STEPLENS_WINDOWS_CLI_BIN</code></td><td>指定 Windows CLI（wincli）可执行文件路径</td></tr>
<tr><td><code>STEPLENS_UPDATE_RELEASES_URL</code></td><td>覆盖版本信息接口（默认 GitHub Releases API）</td></tr>
<tr><td><code>STEPLENS_WINCLI_BIN_ARCHIVE_URL</code></td><td>指定包含 wincli.exe 的压缩包镜像地址</td></tr>
</tbody>
</table></div>`
                },
              ],
            },
          ],
        },
      ],
    },

    en: {
      groups: [
        {
          id: "getting-started",
          title: "Getting started",
          pages: [
            {
              id: "overview",
              title: "Overview",
              lead: "StepLens quietly records every click while you work normally, highlights the clicked control on the screenshot, and writes the description. When recording stops, you have a shareable step-by-step guide.",
              tags: ["Fully local", "Rust core", "Desktop + Android preview"],
              sections: [
                {
                  id: "what-is-steplens",
                  title: "What is StepLens",
                  html: `<p>StepLens turns real work into clear, illustrated step-by-step guides. Clicks, double-clicks, right-clicks, shortcuts, scrolling, plus multi-select, text selection, zoom and drag gestures are recognised and merged into steps.</p>
<p>The core is written in <strong>Rust</strong>, with a <strong>Tauri 2 + React</strong> desktop shell: one cross-platform core with fast startup and low memory use while recording. Documents and screenshots live in a plain local folder that you can move anywhere.</p>
<div class="docs-note"><b>Fully local</b>Recording, screenshots, redaction, editing and export all stay on your machine. AI copy is optional; when disabled, local rule-based copy is used without network requests.</div>`
                },
                {
                  id: "highlights",
                  title: "Highlights",
                  html: `<ul>
<li><strong>Control-level auto highlight</strong>: highlights come from accessibility tree / UI Automation control bounds, centered on the clicked control — not guessed by AI.</li>
<li><strong>Richer action capture</strong>: checkbox toggles, list and table multi-select, text selection, zoom and drag are captured as structured details.</li>
<li><strong>One story, four formats</strong>: the same steps and overlays export to an HTML page, Markdown, Word (.docx) or PDF.</li>
<li><strong>Optional AI</strong>: AI copy polish and AI auto-generate (Windows preview) with automatic fallback when not configured or when requests fail.</li>
<li><strong>Fully local</strong>: offline by default, 0 cloud — documents and screenshots stay on your machine.</li>
</ul>`
                },
                {
                  id: "platforms",
                  title: "Supported platforms",
                  html: `<div class="docs-table-wrap"><table>
<thead><tr><th>Platform</th><th>Build</th><th>Notes</th></tr></thead>
<tbody>
<tr><td>Windows 10 / 11 x64</td><td>NSIS installer / portable</td><td>Installer has the full feature set including AI auto-generate (preview) and screen-control tools; portable keeps manual recording only</td></tr>
<tr><td>macOS 13+</td><td>Universal DMG (Apple Silicon / Intel)</td><td>Record → auto-highlight → edit → export; AI auto-generate not supported yet</td></tr>
<tr><td>Android Beta</td><td>APK (Android 7.0+)</td><td>Accessibility screen recording with steps and screenshots, document browsing, editing and quick sharing; the export flow is a demo, real file export is coming soon</td></tr>
</tbody>
</table></div>`
                },
                {
                  id: "where-to-start",
                  title: "Where to start",
                  html: `<ul>
<li>First time here: read <a href="#install">Install &amp; platforms</a>, then follow <a href="#first-recording">First recording</a> to produce a document.</li>
<li>Want to know what is captured: see <a href="#auto-highlight">Auto highlight &amp; screenshots</a> and <a href="#actions">Action recognition</a>.</li>
<li>Ready to deliver: read <a href="#editor">Editor &amp; steps</a> and <a href="#export">Export &amp; sharing</a>.</li>
<li>Desktop automation: see <a href="#ai-auto">AI auto-generate</a> and <a href="#mcp">MCP service</a>.</li>
<li>Other ways to create: see <a href="#skill">Agent Skill tutorial creator</a> and <a href="#browser-extension">Browser recording extension</a>.</li>
</ul>`
                },
              ],
            },
            {
              id: "install",
              title: "Install & platforms",
              lead: "StepLens ships a Windows installer and portable build, a universal macOS DMG and an Android preview APK.",
              tags: ["Download", "Requirements"],
              sections: [
                {
                  id: "install-windows",
                  title: "Windows",
                  html: `<ul>
<li><strong>Installer</strong> (<code>StepLens_&lt;version&gt;_x64-setup.exe</code>): run the wizard, custom install directory supported; in-app update checks can download and install new versions.</li>
<li><strong>Portable</strong> (<code>StepLens_&lt;version&gt;_x64-portable.exe</code>): no installation, run directly; manual recording only (no AI auto-generate / computer control, screen-control tools or MCP service); update checks prompt to open the GitHub release page.</li>
</ul>
<p>The installer is not code-signed. If Windows SmartScreen appears on first launch, choose “More info → Run anyway”.</p>`
                },
                {
                  id: "install-macos",
                  title: "macOS",
                  html: `<ul>
<li>Download the universal DMG (<code>StepLens_&lt;version&gt;_universal.dmg</code>), supporting both Apple Silicon and Intel, macOS 13 or later.</li>
<li>Open the DMG and drag <code>StepLens.app</code> into Applications.</li>
<li>The build is locally self-signed and not notarized by Apple; on first launch allow it in System Settings → Privacy &amp; Security.</li>
</ul>
<p>Before recording, grant Screen Recording, Accessibility and Input Monitoring permissions; the app shows permission status and guidance.</p>`
                },
                {
                  id: "install-android",
                  title: "Android preview",
                  html: `<p>Android (Android 7.0+) supports screen recording based on the accessibility service and MediaProjection: tap Start recording in the editor and grant screen sharing, then tap or long-press controls in other apps to record steps and screenshots automatically; return to StepLens and tap Stop recording to get a document. Browsing, editing, quick sharing and an export flow demo are also available.</p><p>Permission settings only include Accessibility (required) and Overlay (optional); Root and Shizuku are not required in the current version. See <a href="#android-permissions">Android permissions &amp; background recording</a>.</p>`
                },
                {
                  id: "data-location",
                  title: "Data locations",
                  html: `<div class="docs-table-wrap"><table>
<thead><tr><th>Platform</th><th>Settings &amp; app data</th></tr></thead>
<tbody>
<tr><td>macOS</td><td><code>~/Library/Application Support/StepLens/</code></td></tr>
<tr><td>Windows</td><td><code>%APPDATA%\\StepLens\\</code></td></tr>
</tbody>
</table></div>
<p>Each document is its own folder (<code>document.json</code> + <code>shots/</code>) that can live anywhere and be moved as a whole.</p>`
                },
              ],
            },
            {
              id: "android-permissions",
              title: "Android permissions & background recording",
              lead: "Android recording only requires the accessibility service and screen capture consent; neither Root nor Shizuku is required.",
              tags: ["Android", "Permissions", "Background recording"],
              sections: [
                {
                  id: "android-permission-accessibility",
                  title: "Accessibility service (required)",
                  html: `<p>Used to capture taps / long-presses, control text and screen position, and to highlight controls automatically. Recording cannot start until “StepLens 操作采集” is enabled.</p>
<p>How to enable: Settings → Permissions → Accessibility service → Open, then enable “StepLens 操作采集” in the system Accessibility settings.</p>`
                },
                {
                  id: "android-permission-overlay",
                  title: "Overlay (optional)",
                  html: `<p>The overlay permission displays controls above other apps. The current version controls recording from the foreground service notification, so recording works without overlay; the permission is reserved for a future floating control bar.</p>`
                },
                {
                  id: "android-screen-capture",
                  title: "Screen capture consent & foreground service",
                  html: `<p>Every time you tap Start recording, the system asks for screen sharing consent and lets you share the whole screen or a single app. Recording is maintained by a foreground service (MediaProjection capture) and the accessibility service. On Android 10 and later a persistent “StepLens 正在录制” notification is shown; tap it to return to StepLens or use End recording in the notification.</p>
<div class="docs-note"><b>Permissions</b>The current version does not require Root or Shizuku and never calls su or Shizuku privileged APIs. Recording, editing, export and sharing work without installing Shizuku, rooting the device or granting those permissions.</div>`
                },
                {
                  id: "android-background",
                  title: "Background recording",
                  html: `<p>Recording continues when StepLens is in the background or you switch to another app. Settings → Permissions includes “Move to background automatically after recording starts” (key <code>background.autoMoveToBack</code>, on by default):</p>
<ul>
<li><strong>On</strong>: after recording starts and screen capture is granted, StepLens moves to the background so you can operate the target app directly.</li>
<li><strong>Off</strong>: StepLens stays in the editor after recording starts; switch to the target app manually. Recording is still maintained by the foreground service.</li>
</ul>
<p>Locking the screen, system process reclamation or OEM battery/background restrictions may interrupt recording; keep the device unlocked and allow StepLens to run in the background. The setting is stored in local storage and persists across restarts.</p>`
                },
              ],
            },
            {
              id: "first-recording",
              title: "First recording",
              lead: "From a new document to an exported guide in three steps: record, edit, export.",
              sections: [
                {
                  id: "record-steps",
                  title: "Steps",
                  html: `<ol class="docs-steps">
<li><b>Create a document and start recording</b><br>Click Start recording on the home screen (or press <code>Ctrl+Shift+F9</code>). The main window tucks away.</li>
<li><b>Work normally</b><br>Clicks, shortcuts and scrolling are captured with screenshots while the floating ball shows elapsed time and step count.</li>
<li><b>Stop and refine in the editor</b><br>Controls are highlighted automatically, scrolls are merged and titles and descriptions are generated; adjust copy and callouts on the right.</li>
<li><b>Pick a format and export</b><br>Export to an HTML page, Markdown, Word or PDF, or share the document as structured text for other agents.</li>
</ol>`
                },
                {
                  id: "recording-tips",
                  title: "Tips while recording",
                  html: `<ul>
<li>The floating ball can be dragged, tapped to pause/resume, long-pressed to finish, and snaps to screen edges; it never appears in screenshots or steps.</li>
<li>Press the screen annotation shortcut (default <code>Ctrl+Shift+F6</code>) during recording to annotate the current screen; saving adds it as a new step.</li>
<li>Avoid unrelated window switching while recording to keep steps tidy.</li>
</ul>`
                },
              ],
            },
          ],
        },
        {
          id: "recording",
          title: "Capture & recognition",
          pages: [
            {
              id: "auto-highlight",
              title: "Auto highlight & screenshots",
              lead: "StepLens captures a frame at every action and automatically highlights the relevant control.",
              sections: [
                {
                  id: "how-highlight-works",
                  title: "How highlights are computed",
                  html: `<p>Highlight bounds come from the accessibility tree / UI Automation, centered on the clicked control. Oversized container controls or incomplete browser trees fall back to a small fixed circle or a window-level highlight; adjust the size with the slider or add manual box / redaction callouts in the editor.</p>
<p>Rapid consecutive scrolls are merged into one step by rule so the document stays readable.</p>`
                },
                {
                  id: "smart-window-capture",
                  title: "Smart window capture (Windows)",
                  html: `<ul>
<li>Before capturing, the target window is resolved from the action point / foreground window: operations inside one application window (including the built-in browser) capture only that window and record its title and app name.</li>
<li>When the target is the desktop, the whole display is captured.</li>
<li>Switching target windows inserts a “Switch to <window title>” step and captures the new window separately.</li>
</ul>`
                },
                {
                  id: "capture-limits",
                  title: "Known limits",
                  html: `<ul>
<li>GDI capture may be black for some hardware-accelerated or exclusive fullscreen windows.</li>
<li>Excluding the floating ball from screenshots relies on newer Windows versions; older systems only guarantee it is not counted as a step.</li>
</ul>`
                },
              ],
            },
            {
              id: "actions",
              title: "Action recognition",
              lead: "Beyond click, double-click, right-click, shortcuts and scrolling, StepLens recognises multi-select, text selection, zoom and drag, stored as structured details.",
              sections: [
                {
                  id: "action-types",
                  title: "Recognised actions",
                  html: `<div class="docs-table-wrap"><table>
<thead><tr><th>Action</th><th>Captured details</th></tr></thead>
<tbody>
<tr><td>Click / double-click / right-click</td><td>Position, target control name and role, control bounds</td></tr>
<tr><td>Shortcut</td><td>Key combination and focused control</td></tr>
<tr><td>Scroll</td><td>Direction, with consecutive scrolls merged</td></tr>
<tr><td>Multi-select</td><td>Checkbox check / uncheck, list and table selection with Ctrl multi-select; records item names, roles and state, with a snapshot for list multi-select</td></tr>
<tr><td>Text selection</td><td>Mouse drag and Ctrl+A select-all, recording selected text and selection rectangle</td></tr>
<tr><td>Zoom in / out</td><td>Ctrl + wheel (including trackpad pinch) and Ctrl + <code>+</code> / <code>-</code> / <code>0</code>, merged into one step for continuous gestures</td></tr>
<tr><td>Drag</td><td>Slider, scrollbar and general drags, recording start and end coordinates</td></tr>
</tbody>
</table></div>`
                },
                {
                  id: "detail-field",
                  title: "Recognition details",
                  html: `<p>Steps carry an optional <code>detail</code> field for these results. The editor shows a “Recognition details” block, and rule copy, AI prompts, HTML / Markdown exports and shared document text all include them.</p>
<div class="docs-note"><b>Compatibility</b>Older documents without <code>detail</code> are treated as empty and still open and export normally.</div>`
                },
              ],
            },
            {
              id: "overlay",
              title: "Floating ball & annotation",
              lead: "The floating ball shows status and controls recording, while screen annotation puts explanations directly into the document.",
              sections: [
                {
                  id: "floating-ball",
                  title: "Recording floating ball",
                  html: `<ul>
<li>Shows elapsed recording time and the number of steps captured in this session.</li>
<li><strong>Tap to pause / resume</strong>: pauses timing and ignores mouse, keyboard and scroll events without creating steps.</li>
<li><strong>Long-press (~0.7 s) to finish</strong>: with a progress ring hint.</li>
<li>Draggable and always on top; after a period of inactivity it smoothly snaps to the nearest screen edge (configurable 1–60 s).</li>
<li>Never included in screenshots or counted as a step.</li>
</ul>`
                },
                {
                  id: "annotation",
                  title: "Screen annotation while recording",
                  html: `<p>A configurable global shortcut “Screen annotation” (default <code>Ctrl+Shift+F6</code>) works only while recording; pressing it otherwise shows a clear hint. It captures the current screen as a canvas and opens a full-screen annotation window:</p>
<ul>
<li>Freehand pen, rectangle, circle and 5 colours; undo, clear, save or cancel (Esc).</li>
<li>Saving adds the annotated image as a new “Screen annotation” step linked to the screenshot.</li>
<li>Cancelling, closing the window or ending recording cleans up and restores recording hooks.</li>
</ul>`
                },
                {
                  id: "overlay-settings",
                  title: "Overlay settings",
                  html: `<p>Settings → Overlay controls whether the floating ball appears while recording, whether elapsed time and step count are shown, whether auto-snap is enabled and its delay (1–60 s). Changes persist to <code>settings.json</code> and apply immediately; older settings backfill defaults.</p>`
                },
              ],
            },
          ],
        },
        {
          id: "editing",
          title: "Edit & export",
          pages: [
            {
              id: "editor",
              title: "Editor & steps",
              lead: "The editor has three panes: step list on the left, screenshot and toolbar in the middle, step details on the right.",
              sections: [
                {
                  id: "three-panes",
                  title: "Three-pane layout",
                  html: `<ul>
<li><strong>Step list</strong>: thumbnails, titles and descriptions; click to preview. Drag to reorder, hide or delete — hidden steps never appear in exports.</li>
<li><strong>Screenshot preview</strong>: box callouts, redaction and text callouts on the screenshot, saved automatically.</li>
<li><strong>Step details</strong>: edit title, description, highlight size, text callout and control path, and view “Recognition details”.</li>
</ul>`
                },
                {
                  id: "document-share",
                  title: "Recent documents & sharing",
                  html: `<p>Each document card on the home screen has a Share button next to Open. It reads the full document and builds structured text ready to paste into any agent chat (document title, app / window, visible steps with action type, description, keys, target control / position, notes and execution hints), copied via the <code>copy_text</code> command with a toast on success or failure.</p>`
                },
                {
                  id: "editor-save",
                  title: "Autosave",
                  html: `<p>Edits are saved automatically to <code>document.json</code> inside the document folder; screenshots live in the sibling <code>shots/</code> directory.</p>`
                },
              ],
            },
            {
              id: "markup",
              title: "Callouts & redaction",
              lead: "Emphasise what matters and hide what doesn't: manual box callouts, redactions and draggable text callouts are saved automatically.",
              sections: [
                {
                  id: "markup-tools",
                  title: "Markup tools",
                  html: `<div class="docs-cards">
<div class="docs-card"><b>Box callout</b><span>Manually frame an area to emphasise, with adjustable colour and style.</span></div>
<div class="docs-card"><b>Redaction</b><span>Cover sensitive information, baked into screenshots on export.</span></div>
<div class="docs-card"><b>Text callout</b><span>Add draggable text anywhere on the screenshot.</span></div>
<div class="docs-card"><b>Clear marks</b><span>Remove manual marks from the current screenshot in one click.</span></div>
</div>
<p>Auto highlights come from control bounds; when oversized containers fall back to a small circle, adjust with the slider or switch to circle / square manual callouts.</p>`
                },
                {
                  id: "markup-export",
                  title: "At export time",
                  html: `<p>Highlights, redactions and text are baked into exported images, while original screenshots are also copied to the <code>shots/</code> folder in your chosen directory.</p>`
                },
              ],
            },
            {
              id: "export",
              title: "Export & sharing",
              lead: "The same steps, descriptions and overlays export to an HTML page, Markdown, Word (.docx) or PDF.",
              sections: [
                {
                  id: "export-formats",
                  title: "Supported formats",
                  html: `<div class="docs-table-wrap"><table>
<thead><tr><th>Format</th><th>Best for</th></tr></thead>
<tbody>
<tr><td>HTML page</td><td>One offline-ready web page to send to colleagues or embed in a knowledge base</td></tr>
<tr><td>Markdown</td><td>Plain-text steps and image links for version control and further editing</td></tr>
<tr><td>HTML + Markdown</td><td>Produces both formats</td></tr>
<tr><td>Word (.docx)</td><td>Formal documents and process manuals</td></tr>
<tr><td>PDF</td><td>Fixed-layout distribution and archiving</td></tr>
</tbody>
</table></div>`
                },
                {
                  id: "export-settings",
                  title: "Export settings",
                  html: `<p>Settings → Export controls both the export location and default format (HTML page / Markdown / HTML + Markdown / Word / PDF). The export dialog preselects the default but you can still pick another format for a single export.</p>
<p>Older <code>settings.json</code> without <code>exportFormat</code> backfills HTML and keeps other settings intact.</p>`
                },
                {
                  id: "export-files",
                  title: "Export output",
                  html: `<ul>
<li>Steps, descriptions and overlays are written into the exported file.</li>
<li>Screenshots are copied to the export folder's <code>shots/</code> directory.</li>
<li>Hidden steps never appear in exports.</li>
</ul>`
                },
              ],
            },
          ],
        },
        {
          id: "ai",
          title: "AI",
          pages: [
            {
              id: "ai-copy",
              title: "AI copy",
              lead: "Let AI polish titles and descriptions with any configurable OpenAI-compatible API (DeepSeek by default).",
              sections: [
                {
                  id: "ai-copy-usage",
                  title: "How to use",
                  html: `<ul>
<li>Enable AI in Settings → AI copy and enter an API key; choose endpoint and model (DeepSeek preset by default).</li>
<li>Copy can be generated automatically after recording, or manually with “AI copy optimisation” in the editor.</li>
<li>“Rewrite all” replaces the document title and every description; “Refine” polishes while keeping the original meaning.</li>
</ul>`
                },
                {
                  id: "ai-copy-fallback",
                  title: "Fallback",
                  html: `<div class="docs-note"><b>No interruption</b>When AI is disabled or a request fails, StepLens falls back to local rule-based copy without affecting recording, editing or export.</div>
<p>Only when you explicitly enable AI copy does it call the configured endpoint; everything else runs locally.</p>`
                },
                {
                  id: "ai-copy-prompts",
                  title: "Prompt templates",
                  html: `<p>Prompt templates live inside the AI copy settings page, where you can switch and edit templates; existing template data and selection are preserved.</p>`
                },
              ],
            },
            {
              id: "ai-auto",
              title: "AI auto-generate (Windows preview)",
              lead: "Describe the tutorial you want; the LLM plans a constrained action sequence, and after you confirm it runs on Windows and captures each step into a document.",
              sections: [
                {
                  id: "ai-auto-flow",
                  title: "Workflow",
                  html: `<ol class="docs-steps">
<li><b>Describe the task</b><br>Switch to AI Generate on the home screen and enter your request (for example “Generate a Java environment setup tutorial”).</li>
<li><b>Review and confirm the plan</b><br>The LLM produces a plan listed step by step for confirmation; risky actions such as downloads or launching apps are flagged in the confirm dialog.</li>
<li><b>Run and document</b><br>After confirmation it actually runs on Windows and captures screenshots, producing a document identical to manual recording that you can edit and export.</li>
</ol>
<div class="docs-note warn"><b>Windows preview only</b>AI auto-generate requires an AI key and explicit confirmation before execution. macOS does not support auto execution yet (it returns a clear message); Linux and mobile are not implemented. Avoid using the mouse and keyboard while it runs.</div>`
                },
                {
                  id: "ai-auto-browser",
                  title: "Web steps and browser options",
                  html: `<p>Settings → AI copy → Browser selects the built-in browser (default) or the system default browser, with live detection of whether the control plugin / extension is installed.</p>
<ul>
<li><strong>Built-in browser</strong>: plans starting with <code>open_url</code> run in the web context; subsequent click / fill / key actions are performed in the StepLens built-in browser window (WebView) by visible text, placeholder or label, with search submission, first-result handling and automatic highlighting and screenshots.</li>
<li><strong>System default browser</strong>: requires the StepLens browser control extension; a clear hint appears before execution if it is missing.</li>
</ul>`
                },
                {
                  id: "ai-auto-desktop",
                  title: "Local steps and execution priority",
                  html: `<p>Plans starting with <code>launch_app</code> enter the desktop context; subsequent steps run in this priority order:</p>
<div class="docs-table-wrap"><table>
<thead><tr><th>Priority</th><th>Engine</th><th>Notes</th></tr></thead>
<tbody>
<tr><td>1</td><td>computer-use (<code>agent-desktop</code> CLI)</td><td>Launch apps, click / fill by control name, keys and typing</td></tr>
<tr><td>2</td><td>Windows CLI (<code>wincli</code>)</td><td>Launch apps, snapshot / click / fill, keyboard input</td></tr>
<tr><td>3</td><td>Built-in Windows UI Automation</td><td>Fallback when the above are unavailable</td></tr>
</tbody>
</table></div>
<p>Settings → Screen control provides environment checks (path / version or failure reason, re-checkable) and a “Quick install &amp; configure” action. Successful installs write <code>%APPDATA%\\StepLens\\tools.json</code>, user environment variables (<code>STEPLENS_COMPUTER_USE_BIN</code> / <code>STEPLENS_WINDOWS_CLI_BIN</code>) and update the user PATH.</p>`
                },
                {
                  id: "ai-auto-limits",
                  title: "Known limits",
                  html: `<ul>
<li>UI automation does not guarantee coverage of every third-party installer or custom-drawn UI; clicking relies on accessible control names and some apps may fail with an error state.</li>
<li>Web steps depend on page text matching or the control extension of the selected browser.</li>
</ul>`
                },
              ],
            },
          ],
        },
        {
          id: "ecosystem",
          title: "Extensions & integrations",
          pages: [
            {
              id: "skill",
              title: "Agent Skill tutorial creator",
              lead: "Install the StepLens tutorial Skill and any agent on another computer with Python 3 can turn real operations into illustrated step-by-step tutorials, exporting a StepLens-compatible project, HTML and Markdown.",
              tags: ["Agent Skill", "Cross-machine", "Python 3"],
              sections: [
                {
                  id: "skill-what",
                  title: "What it does",
                  html: `<ul>
<li>The agent follows the Skill to capture steps and screenshots and writes <code>tutorial.json</code> (titles, descriptions, action kinds, normalized highlight / redaction rectangles).</li>
<li>A bundled Python 3 stdlib-only script generates a <strong>StepLens-compatible project</strong> (<code>document.json</code> + <code>shots/</code>), a <strong>single-file HTML</strong> tutorial and <strong>Markdown</strong>.</li>
<li>The target machine does not need StepLens installed to produce shareable tutorials. If StepLens is installed, the project can be installed into its documents folder for further editing, redaction and Word / PDF export.</li>
</ul>`
                },
                {
                  id: "skill-install",
                  title: "Download & install",
                  html: `<p><a href="downloads/steplens-skill.zip"><strong>Download the StepLens Agent Skill (steplens-skill.zip)</strong></a></p>
<ol class="docs-steps">
<li><b>Unzip</b><br>Unzip to get the <code>steplens-tutorial/</code> folder with <code>SKILL.md</code>, <code>scripts/build_tutorial.py</code>, <code>references/spec.md</code> and an example.</li>
<li><b>Install into your agent's skills folder</b><br>User-level: <code>~/.claude/skills/steplens-tutorial/</code> (Windows: <code>%USERPROFILE%\\.claude\\skills\\steplens-tutorial\\</code>); or project-level <code>.claude/skills/steplens-tutorial/</code>.</li>
<li><b>Requirements</b><br>Only Python 3 is needed (standard library only). Any agent client that supports <code>SKILL.md</code> skills can load it.</li>
</ol>`
                },
                {
                  id: "skill-usage",
                  title: "Usage & output",
                  html: `<p>Ask your agent: “Use the stepslens-tutorial Skill to create a visual guide for …”. The agent captures steps and screenshots, writes <code>tutorial.json</code>, then runs:</p>
<pre><code>python scripts/build_tutorial.py tutorial.json --out ./tutorial-output</code></pre>
<p>Options: <code>--install-steplens</code> installs the generated project into the local StepLens projects folder; <code>--name</code> sets the output file name; <code>--no-html</code> / <code>--no-markdown</code> skip a format. Output layout:</p>
<pre><code>tutorial-output/
├── tutorial.html              # self-contained tutorial page
├── tutorial.md                # Markdown tutorial
├── shots/                     # screenshots referenced by Markdown
└── steplens-project/
    └── &lt;id&gt;/
        ├── document.json      # StepLens document data
        └── shots/             # document screenshots</code></pre>
<p>Copy <code>steplens-project/&lt;id&gt;</code> into the StepLens projects folder (Windows <code>%APPDATA%\\StepLens\\projects\\</code>, macOS <code>~/Library/Application Support/StepLens/projects/</code>) and reopen StepLens to see the tutorial.</p>`
                },
              ],
            },
            {
              id: "browser-extension",
              title: "Browser recording extension",
              lead: "A Manifest V3 extension for Chrome / Edge that makes recording web operations easier: capture each step automatically and export a StepLens-compatible tutorial package.",
              tags: ["Chrome / Edge", "Manifest V3", "Web recording"],
              sections: [
                {
                  id: "extension-features",
                  title: "Features",
                  html: `<ul>
<li>Records clicks, double-clicks, right-clicks, inputs / selects, scrolling, shortcuts and page navigation.</li>
<li>Captures a viewport screenshot for each step and stores the control's normalized position for automatic highlighting.</li>
<li>Edit the tutorial title, step titles and descriptions in the popup; delete steps or clear the session.</li>
<li>Exports a .zip tutorial package containing single-file HTML, Markdown, <code>shots/</code>, and a ready-to-use <code>StepLens-project/&lt;id&gt;/document.json</code> + <code>shots/</code> for the StepLens desktop app.</li>
</ul>
<div class="docs-note"><b>Note</b>This extension is for manually recording web operations; it is separate from the browser control extension used by AI auto-generate with the system default browser.</div>`
                },
                {
                  id: "extension-install",
                  title: "Install",
                  html: `<p><a href="downloads/steplens-browser-extension.zip"><strong>Download the StepLens browser recording extension (steplens-browser-extension.zip)</strong></a></p>
<ol class="docs-steps">
<li><b>Unzip</b><br>Unzip to get <code>steplens-browser-extension/</code> containing <code>manifest.json</code> and the other files.</li>
<li><b>Open the extensions page</b><br>Chrome: <code>chrome://extensions</code>; Edge: <code>edge://extensions</code>.</li>
<li><b>Load the extension</b><br>Enable Developer mode, click “Load unpacked”, select the unzipped <code>steplens-browser-extension</code> folder, and pin the StepLens icon to the toolbar.</li>
</ol>`
                },
                {
                  id: "extension-usage",
                  title: "Record & export",
                  html: `<ol class="docs-steps">
<li><b>Start recording</b><br>Open the page to demonstrate, click the StepLens extension icon, enter a title and press “开始录制” (Start recording).</li>
<li><b>Use the page normally</b><br>Clicks, typing, scrolling and navigation are captured with screenshots. Return to the popup and press “停止录制” (Stop recording).</li>
<li><b>Edit & export</b><br>Adjust titles and descriptions, then export the tutorial package (.zip) or HTML / Markdown individually.</li>
<li><b>Continue in StepLens (optional)</b><br>Unzip, copy <code>StepLens-project/&lt;id&gt;</code> into the StepLens projects folder (Windows <code>%APPDATA%\\StepLens\\projects\\</code>, macOS <code>~/Library/Application Support/StepLens/projects/</code>) and reopen StepLens to edit, redact or export Word / PDF.</li>
</ol>`
                },
                {
                  id: "extension-privacy",
                  title: "Permissions & privacy",
                  html: `<ul>
<li><code>storage</code> / <code>unlimitedStorage</code>: store recording steps and screenshots locally in the browser.</li>
<li><code>&lt;all_urls&gt;</code> / <code>activeTab</code> / <code>scripting</code>: capture page events and the active tab's visible area.</li>
<li>All steps and screenshots stay in local browser storage; nothing is uploaded. Clear the session anytime from the popup.</li>
</ul>`
                },
              ],
            },
            {
              id: "plugins",
              title: "Built-in plugins & quick publishing",
              lead: "Add, remove and persist local plugins from the sidebar plugin area. CSDN, WeChat Official Accounts, Zhihu and Juejin include a quick publishing preparation flow that works in both installer and portable builds.",
              tags: ["Local plugins", "Quick publishing", "Installer / portable"],
              sections: [
                {
                  id: "plugin-mechanism",
                  title: "Plugin model",
                  html: `<ul>
<li>The sidebar Plugins area lists enabled plugins; use Add plugin to enable or remove them. The selection persists in local storage.</li>
<li>All plugins generate content and write files locally. They never store cookies / AppSecret, never log in automatically, never publish automatically, and never call AI auto-generate / screen-control / MCP features.</li>
<li>Available in both installer and portable builds; the portable build still excludes AI auto-generate.</li>
<li>Pick a document to preview content, copy to clipboard, save to the default folder or choose a folder. Publishing plugins also write a publish package (content file + <code>shots/</code> + <code>发布说明.txt</code>).</li>
</ul>`
                },
                {
                  id: "plugin-publish-blogs",
                  title: "Quick publish to CSDN / Zhihu / Juejin",
                  html: `<ol class="docs-steps">
<li><b>Choose a document and review</b><br>Select the document in the plugin dialog and review the generated Markdown and file name (e.g. <code>&lt;title&gt;.csdn.md</code>).</li>
<li><b>Confirm</b><br>Read the platform capability and limits note, then tick the confirmation checkbox before the prepare button becomes available.</li>
<li><b>Prepare and open the editor</b><br>Click “Copy content and open the CSDN / Zhihu / Juejin editor”: the publish package is saved to the default export folder, Markdown is copied to the clipboard, and the matching editor opens (<code>editor.csdn.net/md/</code>, <code>zhuanlan.zhihu.com/write</code>, <code>juejin.cn/editor/drafts/new</code>).</li>
<li><b>Paste, upload screenshots and publish</b><br>Log in, paste the content, fill in the platform fields (title / summary / tags), upload screenshots from the package's <code>shots/</code> folder, review and click Publish manually.</li>
</ol>
<div class="docs-note warn"><b>Compliance</b>CSDN, Zhihu and Juejin have no official public write API. Plugins never store cookies, reverse-engineer APIs or auto-publish, avoiding account risk controls and bans. If an editor changes, simply copy again from the plugin.</div>`
                },
                {
                  id: "plugin-publish-wechat",
                  title: "WeChat Official Account preparation",
                  html: `<ol class="docs-steps">
<li><b>Choose a document and confirm</b><br>Read the image and platform limits, then tick the confirmation checkbox.</li>
<li><b>Save package and open HTML preview</b><br>Click “Save package and open HTML preview”: inline-styled HTML, <code>shots/</code> and <code>发布说明.txt</code> are written and the local preview opens in the browser.</li>
<li><b>Copy into the Official Account backend</b><br>Select all and copy from the preview, click “Open Official Account backend” to open <code>mp.weixin.qq.com</code>, create a new article and paste.</li>
<li><b>Upload images and publish manually</b><br>Re-upload body images in the backend (JPG / PNG, under 1MB each), set cover and digest, review and save as draft or publish manually.</li>
</ol>
<p>For official API draft automation, use an external companion tool (<code>media/uploadimg</code> → <code>material/add_material</code> → <code>draft/add</code>) with credentials in environment variables / OS keychain and an IP allowlist. Since July 2025 personal accounts and unverified accounts lost <code>freepublish/*</code> permissions, so publishing and mass-sending are left manual.</p>`
                },
                {
                  id: "plugin-local-tools",
                  title: "PDF manual & slide outline",
                  html: `<ul>
<li><b>PDF manual export</b>: reuses the built-in PDF export with annotations, redactions and text baked into screenshots; images are also copied to <code>shots/</code>.</li>
<li><b>Slide outline</b>: generates a slide-separated Markdown outline (<code>---</code>) for Marp, Slidev, Feishu Docs and similar tools.</li>
</ul>
<p>For official API capabilities, authentication, content / image limits and ban risks per platform, see <code>docs/research/publishing-feasibility.md</code> in the repository.</p>`
                },
              ],
            },
          ],
        },
        {
          id: "settings",
          title: "Settings",
          pages: [
            {
              id: "hotkeys",
              title: "Global shortcuts",
              lead: "Start or stop recording, create documents, toggle the window and start screen annotation from anywhere with global shortcuts.",
              sections: [
                {
                  id: "default-hotkeys",
                  title: "Default shortcuts",
                  html: `<div class="docs-table-wrap"><table>
<thead><tr><th>Action</th><th>Default</th><th>Behaviour</th></tr></thead>
<tbody>
<tr><td>Start recording</td><td><code>Ctrl+Shift+F9</code></td><td>Only in the editor; prompts to create or open a document first</td></tr>
<tr><td>Stop recording</td><td><code>Ctrl+Shift+F10</code></td><td>Stops and saves while recording, ignored otherwise</td></tr>
<tr><td>New recording document</td><td><code>Ctrl+Shift+F8</code></td><td>Creates an “Untitled document” from any page and opens the editor</td></tr>
<tr><td>New AI document</td><td><code>Ctrl+Shift+F7</code></td><td>Returns to home in AI Generate mode and focuses the prompt box</td></tr>
<tr><td>Show / hide main window</td><td><code>Ctrl+Shift+F11</code></td><td>Hides when visible, shows and focuses otherwise</td></tr>
<tr><td>Screen annotation</td><td><code>Ctrl+Shift+F6</code></td><td>Only while recording; captures the screen for annotation and adds the result as a new step</td></tr>
</tbody>
</table></div>`
                },
                {
                  id: "hotkeys-edit",
                  title: "Recording and conflict checks",
                  html: `<ul>
<li>In Settings → Global shortcuts, click a shortcut field and press the combination to record a new binding; Esc or blur cancels.</li>
<li>Ctrl / Alt / Shift / Win modifiers and function keys are supported; registered shortcuts are paused while recording to avoid intercepting the old combination.</li>
<li>Format, duplicates and conflicts are validated on save; conflicting combinations show an “A conflicts with B” hint, and backend failures roll back without saving.</li>
<li>Create-type shortcuts trigger a hint to finish recording first while recording is active.</li>
</ul>`
                },
              ],
            },
            {
              id: "preferences",
              title: "Preferences",
              lead: "Settings manages appearance, overlay, export, AI copy, screen control, global shortcuts, update checks and network configuration.",
              sections: [
                {
                  id: "pref-appearance",
                  title: "Appearance / theme",
                  html: `<p>The desktop app offers Follow system / Light / Dark themes. New installs and older settings without a <code>theme</code> field default to light. Settings persist to <code>settings.json</code>.</p>`
                },
                {
                  id: "pref-overlay",
                  title: "Overlay",
                  html: `<p>Configure whether the floating ball appears while recording, whether elapsed time and step count are shown, auto-snap and its delay (1–60 s).</p>`
                },
                {
                  id: "pref-export",
                  title: "Export",
                  html: `<p>Configure the export location and default format (HTML page / Markdown / HTML + Markdown / Word / PDF); the export dialog preselects it.</p>`
                },
                {
                  id: "pref-update",
                  title: "Update checks",
                  html: `<ul>
<li><strong>Installed build</strong>: Check for updates queries GitHub Releases, showing current and latest versions and whether an update exists, plus the parsed release notes of that version.</li>
<li><strong>Download progress &amp; auto-install</strong>: downloading shows real-time received size, total size and percentage; on completion the Windows installed build silently installs over the current version and restarts into it.</li>
<li><strong>Portable build</strong>: Check for updates explains the limitation and asks whether to open the latest GitHub Release page.</li>
</ul>`
                },
                {
                  id: "pref-network",
                  title: "Network configuration",
                  html: `<p>Settings → Network supports four proxy modes:</p>
<ul>
<li>No proxy (direct, default)</li>
<li>Use system proxy</li>
<li>Manual proxy: address, port, protocol (HTTP, supporting HTTPS targets via CONNECT) and optional username / password</li>
<li>Automatic configuration script (PAC): script URL</li>
</ul>
<p>Settings persist to the <code>network</code> field of <code>settings.json</code>, backfilling direct mode for older configs. Update checks, update downloads, AI copy, AI planning and screen-control tool downloads all use this network configuration.</p>`
                },
              ],
            },
          ],
        },
        {
          id: "data-privacy",
          title: "Data & privacy",
          pages: [
            {
              id: "data",
              title: "Storage & privacy",
              lead: "Fully local: your work stays on your machine. A document is just a local folder that can be moved anywhere.",
              sections: [
                {
                  id: "document-folder",
                  title: "Document folder",
                  html: `<pre><code>my-doc/
├── document.json   # title, steps, descriptions and markup
└── shots/          # screenshot for each step</code></pre>
<p>The shared Rust core handles recording, redaction, editing and export locally; offline by default, 0 cloud.</p>`
                },
                {
                  id: "privacy-notes",
                  title: "Network requests",
                  html: `<ul>
<li>Only when you explicitly enable AI copy does StepLens call the configured AI endpoint.</li>
<li>With AI auto-generate enabled, the configured LLM service is called; web steps run in the local browser.</li>
<li>Settings → Update checks contacts GitHub Releases; downloading screen-control tools contacts the respective sources — both follow the proxy in Network configuration.</li>
<li>Everything else runs locally and never goes through the cloud.</li>
</ul>`
                },
              ],
            },
          ],
        },
        {
          id: "help",
          title: "Help",
          pages: [
            {
              id: "faq",
              title: "FAQ",
              lead: "Common questions and troubleshooting for StepLens.",
              sections: [
                {
                  id: "faq-permissions",
                  title: "Permissions",
                  html: `<p><strong>macOS still reports missing permission after granting it?</strong> Make sure Screen Recording, Accessibility and Input Monitoring are granted to StepLens.app itself before recording. If permissions stop working after rebuilding the app, re-allow it in System Settings → Privacy &amp; Security.</p>
<p><strong>Floating ball missing or unclickable?</strong> Check whether security software is blocking it or a higher-privilege window is above it; you can also disable or adjust the ball in Settings → Overlay.</p>`
                },
                {
                  id: "faq-recording",
                  title: "Recording & export",
                  html: `<ul>
<li><strong>Black screenshots</strong>: GDI capture may be black for some hardware-accelerated or exclusive fullscreen windows; try windowed mode and record again.</li>
<li><strong>Inaccurate highlight inside browsers</strong>: browser control trees are often incomplete and highlights may fall back to window level; adjust the highlight size or add a manual box callout in the editor.</li>
<li><strong>Missing steps in export</strong>: hidden steps never appear in exports — check visibility in the step list.</li>
</ul>`
                },
                {
                  id: "faq-ai",
                  title: "AI",
                  html: `<ul>
<li><strong>Why can't macOS use AI auto-generate?</strong> It is a Windows preview; macOS does not support auto execution yet and returns a clear message.</li>
<li><strong>What if AI copy fails?</strong> It falls back to local rule-based copy without interrupting you; check the API key and network configuration.</li>
<li><strong>AI auto-generate failed?</strong> UI automation does not guarantee coverage of third-party installers or custom-drawn UI. Check the Screen control environment checks and error hints, or fall back to manual recording.</li>
</ul>`
                },
                {
                  id: "faq-install",
                  title: "Install & updates",
                  html: `<ul>
<li><strong>Windows SmartScreen on first launch</strong>: the installer is not code-signed; choose “More info → Run anyway”.</li>
<li><strong>macOS blocks the first launch</strong>: the build is locally self-signed and not notarized; allow it in System Settings → Privacy &amp; Security.</li>
<li><strong>Why can't the portable build auto-update?</strong> Update checks only prompt and open the GitHub Release page; download the new version manually.</li>
</ul>`
                },
              ],
            },
            {
              id: "mcp",
              title: "MCP service & advanced",
              lead: "StepLens includes a local HTTP MCP service so other local agents can cooperate on screen and software automation.",
              sections: [
                {
                  id: "mcp-service",
                  title: "Start and connect",
                  html: `<p>At the bottom of Settings → Screen control, start / stop the MCP service, view status, service URL and available tools, and copy the connection config in one click. It listens on <code>http://127.0.0.1:18756/mcp</code> (loopback only).</p>
<pre><code>{
  "mcpServers": {
    "stepslens": {
      "type": "http",
      "url": "http://127.0.0.1:18756/mcp"
    }
  }
}</code></pre>`
                },
                {
                  id: "mcp-tools",
                  title: "Available tools",
                  html: `<div class="docs-table-wrap"><table>
<thead><tr><th>Tool</th><th>Purpose</th></tr></thead>
<tbody>
<tr><td><code>sl_status</code></td><td>Query service and runtime status</td></tr>
<tr><td><code>sl_screenshot</code></td><td>Smart window screenshot returning <code>scope: "window" | "desktop"</code> with window metadata</td></tr>
<tr><td><code>sl_launch_app</code></td><td>Launch a local application</td></tr>
<tr><td><code>sl_click_element</code></td><td>Click a control by accessible name</td></tr>
<tr><td><code>sl_set_value</code></td><td>Fill inputs and form controls</td></tr>
<tr><td><code>sl_type_text</code></td><td>Type text into the focused element</td></tr>
<tr><td><code>sl_press_keys</code></td><td>Send key combinations</td></tr>
<tr><td><code>sl_wait</code></td><td>Wait for the UI to settle</td></tr>
</tbody>
</table></div>`
                },
                {
                  id: "advanced-env",
                  title: "Environment variables",
                  html: `<div class="docs-table-wrap"><table>
<thead><tr><th>Variable</th><th>Purpose</th></tr></thead>
<tbody>
<tr><td><code>STEPLENS_COMPUTER_USE_BIN</code></td><td>Path to the computer-use (agent-desktop) executable</td></tr>
<tr><td><code>STEPLENS_WINDOWS_CLI_BIN</code></td><td>Path to the Windows CLI (wincli) executable</td></tr>
<tr><td><code>STEPLENS_UPDATE_RELEASES_URL</code></td><td>Override the update releases endpoint (default GitHub Releases API)</td></tr>
<tr><td><code>STEPLENS_WINCLI_BIN_ARCHIVE_URL</code></td><td>Mirror archive URL containing wincli.exe</td></tr>
</tbody>
</table></div>`
                },
              ],
            },
          ],
        },
      ],
    },
  };

  /* ---------------- 状态 ---------------- */
  let currentLang = safeGet(LANG_KEY) === "en" ? "en" : "zh";
  let currentTheme = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
  let currentPageId = "";
  let currentSearch = "";
  const collapsedGroups = new Set();

  const els = {
    nav: document.getElementById("docsNav"),
    navEmpty: document.getElementById("docsNavEmpty"),
    search: document.getElementById("docsSearch"),
    article: document.getElementById("docsArticle"),
    tocList: document.getElementById("docsTocList"),
    tocAside: document.getElementById("docsTocAside"),
    mobileTitle: document.getElementById("docsMobileTitle"),
    mobileBar: document.querySelector(".docs-mobile-bar"),
    menuBtn: document.getElementById("docsMenuBtn"),
    sidebar: document.getElementById("docsSidebar"),
    scrim: document.getElementById("docsScrim"),
    langToggle: document.getElementById("docsLangToggle"),
    langOpts: Array.from(document.querySelectorAll(".lang-opt")),
    themeToggle: document.getElementById("docsThemeToggle"),
    metaDesc: document.querySelector('meta[name="description"]'),
    topbar: document.querySelector(".docs-topbar"),
  };

  const groupsOf = () => (DOCS[currentLang] || DOCS.zh).groups;

  function flattenPages(lang) {
    const out = [];
    (DOCS[lang] || DOCS.zh).groups.forEach((g) => {
      g.pages.forEach((p) => out.push({ ...p, groupId: g.id, groupTitle: g.title }));
    });
    return out;
  }

  function stripHtml(html) {
    return String(html || "")
      .replace(/<[^>]+>/g, " ")
      .replace(/&[a-z]+;/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function pageText(page) {
    return [page.title, page.lead, ...(page.sections || []).map((s) => `${s.title} ${stripHtml(s.html)}`)]
      .join(" ")
      .toLowerCase();
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /* ---------------- 侧边栏 ---------------- */
  function renderNav() {
    if (!els.nav) return;
    const ui = UI[currentLang];
    const groups = groupsOf();
    const query = currentSearch.trim().toLowerCase();
    els.nav.innerHTML = "";
    let shown = 0;

    groups.forEach((group) => {
      const pages = query
        ? group.pages.filter((p) => pageText(p).includes(query))
        : group.pages;
      if (query && !pages.length) return;

      const groupEl = document.createElement("div");
      groupEl.className = "docs-group";
      const isCollapsed = !query && collapsedGroups.has(group.id);
      if (isCollapsed) groupEl.classList.add("collapsed");

      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "docs-group-toggle";
      toggle.setAttribute("aria-expanded", String(!isCollapsed));
      toggle.innerHTML = `<span>${escapeHtml(group.title)}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>`;
      toggle.addEventListener("click", () => {
        if (query) return;
        if (collapsedGroups.has(group.id)) collapsedGroups.delete(group.id);
        else collapsedGroups.add(group.id);
        groupEl.classList.toggle("collapsed");
        toggle.setAttribute("aria-expanded", String(!groupEl.classList.contains("collapsed")));
      });

      const list = document.createElement("div");
      list.className = "docs-group-pages";
      pages.forEach((page) => {
        const a = document.createElement("a");
        a.className = "docs-page-link" + (page.id === currentPageId ? " is-active" : "");
        a.href = `#${page.id}`;
        a.textContent = page.title;
        a.addEventListener("click", () => closeDrawer());
        list.appendChild(a);
        shown += 1;
      });

      groupEl.appendChild(toggle);
      groupEl.appendChild(list);
      els.nav.appendChild(groupEl);
    });

    if (els.navEmpty) {
      els.navEmpty.hidden = shown > 0;
      els.navEmpty.textContent = ui.empty;
    }
    if (query && shown > 0) {
      // 搜索时自动展开全部匹配组
      els.nav.querySelectorAll(".docs-group").forEach((g) => {
        g.classList.remove("collapsed");
        const t = g.querySelector(".docs-group-toggle");
        if (t) t.setAttribute("aria-expanded", "true");
      });
    }
  }

  /* ---------------- 文章 ---------------- */
  function renderArticle(page, pages) {
    const ui = UI[currentLang];
    const idx = pages.findIndex((p) => p.id === page.id);
    const prev = idx > 0 ? pages[idx - 1] : null;
    const next = idx < pages.length - 1 ? pages[idx + 1] : null;

    const sectionsHtml = (page.sections || [])
      .map(
        (sec) => `<h2 id="${escapeHtml(sec.id)}">${escapeHtml(sec.title)}<a class="docs-anchor" href="#${escapeHtml(sec.id)}" aria-label="链接到 ${escapeHtml(sec.title)}">#</a></h2>${sec.html}`
      )
      .join("\n");

    const tagsHtml = page.tags && page.tags.length
      ? `<div class="docs-tags">${page.tags.map((t) => `<span class="docs-tag">${escapeHtml(t)}</span>`).join("")}</div>`
      : "";

    const prevHtml = prev
      ? `<a class="docs-prev" href="#${prev.id}"><small>← ${ui.prevLabel}</small><b>${escapeHtml(prev.title)}</b></a>`
      : `<span class="docs-prev placeholder" aria-hidden="true"></span>`;
    const nextHtml = next
      ? `<a class="docs-next" href="#${next.id}"><small>${ui.nextLabel} →</small><b>${escapeHtml(next.title)}</b></a>`
      : `<span class="docs-next placeholder" aria-hidden="true"></span>`;

    els.article.innerHTML = `
      <div class="docs-crumb"><b>${escapeHtml(page.groupTitle)}</b><span>/</span><span>${escapeHtml(ui.docsBrand)}</span></div>
      <h1>${escapeHtml(page.title)}</h1>
      <p class="docs-lead">${escapeHtml(page.lead)}</p>
      ${tagsHtml}
      ${sectionsHtml}
      <nav class="docs-pager" aria-label="${escapeHtml(currentLang === "en" ? "Page navigation" : "文档翻页")}">
        ${prevHtml}
        ${nextHtml}
      </nav>`;

    // 本页目录
    if (els.tocList) {
      els.tocList.innerHTML = "";
      (page.sections || []).forEach((sec) => {
        const li = document.createElement("li");
        const a = document.createElement("a");
        a.href = `#${sec.id}`;
        a.dataset.sectionId = sec.id;
        a.textContent = sec.title;
        a.addEventListener("click", (e) => {
          e.preventDefault();
          const target = document.getElementById(sec.id);
          if (target) {
            const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            target.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
          }
        });
        li.appendChild(a);
        els.tocList.appendChild(li);
      });
      if (els.tocAside) els.tocAside.hidden = !(page.sections || []).length;
    }
    if (els.mobileTitle) els.mobileTitle.textContent = `${page.groupTitle} / ${page.title}`;
  }

  function setupScrollSpy() {
    if (!("IntersectionObserver" in window)) return;
    if (window.__docsSpyObserver) window.__docsSpyObserver.disconnect();
    const headings = Array.from(els.article.querySelectorAll("h2[id]"));
    const links = Array.from(els.tocList ? els.tocList.querySelectorAll("a") : []);
    if (!headings.length || !links.length) return;
    const map = new Map(links.map((a) => [a.dataset.sectionId, a]));
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          links.forEach((a) => a.classList.remove("is-active"));
          const active = map.get(entry.target.id);
          if (active) active.classList.add("is-active");
        });
      },
      { rootMargin: "-90px 0px -70% 0px", threshold: 0 }
    );
    headings.forEach((h) => observer.observe(h));
    window.__docsSpyObserver = observer;
  }

  /* ---------------- 路由与渲染 ---------------- */
  function currentPage(pages) {
    const id = (location.hash || "").replace(/^#\/?/, "");
    return pages.find((p) => p.id === id) || pages.find((p) => p.id === currentPageId) || pages[0];
  }

  function render() {
    const pages = flattenPages(currentLang);
    const page = currentPage(pages);
    currentPageId = page.id;
    renderNav();
    renderArticle(page, pages);
    setupScrollSpy();
    const ui = UI[currentLang];
    document.title = ui.pageTitle(page.title);
    if (els.metaDesc) els.metaDesc.setAttribute("content", ui.metaDesc);
  }

  window.addEventListener("hashchange", () => {
    const pages = flattenPages(currentLang);
    const page = currentPage(pages);
    if (page.id !== currentPageId) {
      render();
      window.scrollTo({ top: 0 });
    } else {
      // hash 指向小节锚点时平滑滚动
      const id = (location.hash || "").replace(/^#\/?/, "");
      const target = document.getElementById(id);
      if (target) {
        const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        target.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
      }
    }
  });

  /* ---------------- 搜索 ---------------- */
  if (els.search) {
    els.search.addEventListener("input", () => {
      currentSearch = els.search.value || "";
      renderNav();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "/" && document.activeElement !== els.search && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) {
        e.preventDefault();
        els.search.focus();
      }
    });
  }

  /* ---------------- 移动端抽屉 ---------------- */
  function openDrawer() {
    if (!els.sidebar) return;
    els.sidebar.classList.add("open");
    if (els.scrim) els.scrim.hidden = false;
    if (els.menuBtn) els.menuBtn.setAttribute("aria-expanded", "true");
    document.body.classList.add("docs-drawer-open");
  }
  function closeDrawer() {
    if (!els.sidebar) return;
    els.sidebar.classList.remove("open");
    if (els.scrim) els.scrim.hidden = true;
    if (els.menuBtn) els.menuBtn.setAttribute("aria-expanded", "false");
    document.body.classList.remove("docs-drawer-open");
  }
  if (els.menuBtn) {
    els.menuBtn.addEventListener("click", () => {
      if (els.sidebar.classList.contains("open")) closeDrawer();
      else openDrawer();
    });
  }
  if (els.scrim) els.scrim.addEventListener("click", closeDrawer);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeDrawer();
  });

  /* ---------------- 主题切换（圆形扩散动效） ---------------- */
  const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
  let themeRevealToken = 0;
  let themeRevealBusy = false;

  function applyThemeUi() {
    const ui = UI[currentLang];
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", currentTheme === "dark" ? "#0b1013" : "#2f6f7f");
    if (els.themeToggle) {
      els.themeToggle.title = ui.themeTitle;
      els.themeToggle.setAttribute("aria-label", currentTheme === "dark" ? ui.themeToLight : ui.themeToDark);
      els.themeToggle.setAttribute("aria-pressed", String(currentTheme === "dark"));
    }
  }

  function applyTheme(theme) {
    currentTheme = theme === "dark" ? "dark" : "light";
    document.documentElement.dataset.theme = currentTheme;
    safeSet(THEME_KEY, currentTheme);
    applyThemeUi();
  }

  function clearThemeReveal() {
    const root = document.documentElement;
    root.classList.remove("theme-revealing");
    root.style.removeProperty("--theme-reveal-x");
    root.style.removeProperty("--theme-reveal-y");
    root.style.removeProperty("--theme-reveal-radius");
    root.style.removeProperty("--theme-reveal-feather");
  }

  function themeTransitionAllowed() {
    if (typeof document.startViewTransition !== "function") return false;
    if (window.matchMedia && window.matchMedia(REDUCED_MOTION_QUERY).matches) return false;
    return true;
  }

  function toggleThemeWithReveal() {
    const next = currentTheme === "dark" ? "light" : "dark";
    if (!themeTransitionAllowed()) {
      clearThemeReveal();
      applyTheme(next);
      return;
    }
    if (themeRevealBusy) return;

    const rect = els.themeToggle.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    const feather = Math.min(Math.max(radius * 0.22, 48), 220);
    const root = document.documentElement;
    root.style.setProperty("--theme-reveal-x", `${x}px`);
    root.style.setProperty("--theme-reveal-y", `${y}px`);
    root.style.setProperty("--theme-reveal-radius", `${radius}px`);
    root.style.setProperty("--theme-reveal-feather", `${feather}px`);
    root.classList.add("theme-revealing");

    themeRevealBusy = true;
    const token = ++themeRevealToken;
    const transition = document.startViewTransition(() => applyTheme(next));
    const finish = () => {
      if (token !== themeRevealToken) return;
      themeRevealBusy = false;
      clearThemeReveal();
    };
    transition.finished.then(finish, finish);
  }

  if (els.themeToggle) els.themeToggle.addEventListener("click", toggleThemeWithReveal);

  /* ---------------- 语言切换 ---------------- */
  function applyLanguage(lang) {
    currentLang = lang === "en" ? "en" : "zh";
    safeSet(LANG_KEY, currentLang);
    document.documentElement.lang = currentLang === "en" ? "en" : "zh-CN";
    const ui = UI[currentLang];
    if (els.langToggle) {
      els.langToggle.setAttribute("aria-label", ui.langAria);
      els.langToggle.title = ui.langTitle;
    }
    if (els.langOpts.length) els.langOpts.forEach((el) => el.classList.toggle("on", el.dataset.lang === currentLang));
    if (els.menuBtn) els.menuBtn.setAttribute("aria-label", ui.menuAria);
    if (els.search) {
      els.search.placeholder = ui.searchPlaceholder;
      els.search.setAttribute("aria-label", ui.searchLabel);
    }
    document.querySelectorAll("[data-docs-i18n]").forEach((el) => {
      const key = el.getAttribute("data-docs-i18n");
      if (typeof ui[key] === "string") el.textContent = ui[key];
    });
    render();
    applyThemeUi();
  }

  if (els.langToggle) {
    els.langToggle.addEventListener("click", () => applyLanguage(currentLang === "zh" ? "en" : "zh"));
  }

  /* ---------------- 初始化 ---------------- */
  applyLanguage(currentLang);
  // 桌面页脚语义：顶部栏滚动态不加类，保持与落地页顶部一致的玻璃效果
  if (els.topbar) els.topbar.classList.add("is-static");
})();