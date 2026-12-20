# StepLens 一键发布到博客平台与微信公众号可行性调研

调研日期：2026-12-18
范围：CSDN、微信公众号、知乎、掘金、简书、博客园、WordPress 等自建/开放平台。结论用于指导 StepLens 插件与外部发布工具的设计，不构成任何平台对自动化发布的授权。

## 结论摘要

| 平台 | 官方发布 API | 授权/登录方式 | 内容与图片限制 | 封禁/合规风险 | 推荐路径 |
| --- | --- | --- | --- | --- | --- |
| CSDN | **无公开写入 API** | 只能复用浏览器登录 Cookie；Web 编辑器内部 `saveArticle` 接口使用 `x-ca-*` 签名头 | 标题约 5–100 字；标签最多 5 个（部分页面 7 个）；摘要 ≤256 字；图片走内部上传接口，无稳定公开文档 | 高：用户协议禁止未经授权的自动化/批量发布，存在验证码、限流、删文、封号风险 | 本地 Markdown/HTML 导出 + 复制；可选浏览器扩展在用户已登录页面辅助填充，默认草稿、人工确认发布 |
| 微信公众号 | **有官方服务端 API**（草稿箱、素材、发布） | 服务端调用；AppID + AppSecret 换取 `access_token` / 稳定 token；需配置 IP 白名单 | 标题 ≤32 字、作者 ≤16、摘要 ≤120；正文 HTML <2 万字符且 <1MB，去 JS；正文图仅 jpg/png 且 <1MB，必须先用 `media/uploadimg` 换取微信 URL（外链图会被过滤）；封面必须永久素材 `thumb_media_id`（图片素材 ≤10MB）；图片消息最多 20 张 | 中：凭据泄露、IP 白名单、内容审核、频率与权限限制；2025-07 起个人主体/未认证企业等账号被回收 `freepublish/*` 发布接口权限 | 外部工具/服务端通过官方 API **仅创建草稿**（上传素材+图片+草稿），用户在公众号后台核对后手动发布；不在桌面端保存 AppSecret |
| 知乎 | **无公开写入 API**（2026 开放平台仅读取类能力） | 浏览器 Cookie / 内部接口 | 标题、话题数、图片等以编辑器为准，无公开文档 | 高：内部接口不稳定，Cookie 失效，自动化/批量发布可能触发风控 | 手动复制粘贴；或浏览器扩展辅助在编辑器内填草稿，人工发布 |
| 掘金 | **无官方公开写入 API** | 浏览器 Cookie / 内部草稿接口 | Markdown 优先，标签、封面等有平台规则，无公开文档 | 高：内部接口易变，Cookie 依赖，频繁操作触发风控 | 浏览器扩展辅助草稿 + 人工确认；或使用成熟第三方同步工具 |
| 简书 | **无官方公开 API** | 浏览器 Cookie | 以编辑器为准 | 高：接口稀少易变，自动化风险 | 手动复制粘贴 / 浏览器扩展辅助 |
| 博客园 | 支持 MetaWeblog XML-RPC（`rpc.cnblogs.com/metaweblog/<blog>`）及 OAuth2 Open API | 用户名 + MetaWeblog API Key / OAuth token | HTML 或 Markdown（需 `[Markdown]` 分类）；图片可用 MetaWeblog 媒体接口上传 | 中低：官方接口但协议较老，需注意密钥保管与频率 | 外部工具适配官方 API，默认草稿 |
| WordPress / Typecho 等自建站 | REST API / XML-RPC / MetaWeblog | WordPress Application Password / OAuth / API Key | 由站点配置决定；REST 支持 `/wp-json/wp/v2/posts` 与 `/wp-json/wp/v2/media` | 低：站点自有、官方接口，注意口令保管 | 外部工具适配，直接发布或草稿 |
| Dev.to 等海外平台 | 官方 REST API（`POST /api/articles`，API Key） | API Key | Markdown/HTML，图片上传能力以官方文档为准 | 低 | 外部工具适配 |

**总体结论**：真正意义上的“一键发布”只能对提供官方发布 API 的平台（微信公众号草稿、博客园、WordPress、Dev.to 等）稳定实现；对 CSDN、知乎、掘金、简书等无公开写入 API 的平台，只能做到“本地生成 + 用户登录态下的浏览器辅助填充 + 人工确认发布”，无法保证长期稳定的全自动发布。

## 已落地的快速发布方案（桌面插件）

围绕“录完教程 → 尽快发布宣传”的目标，StepLens 桌面端插件不再只导出文件，而是提供「发布准备」工作流。所有桌面端动作均在用户勾选确认后执行，不保存 Cookie/AppSecret，不自动登录，不自动提交发布，也不调用 AI 自动操控/屏幕操控/MCP，因此安装版与便携版行为一致且不绕过便携版限制。

### 平台分层

1. **一键辅助发布（已落地为桌面插件）**
   - **CSDN**：一键保存发布包（Markdown + `shots/` + `发布说明.txt`）→ 复制 Markdown 正文到剪贴板 → 打开 `https://editor.csdn.net/md/`。用户登录后粘贴正文、从 `shots/` 上传截图、填写摘要与标签并手动点击发布。CSDN 无公开写入 API，这是最稳妥且最快的合规路径。
   - **知乎**：一键保存发布包 → 复制 Markdown → 打开 `https://zhuanlan.zhihu.com/write`；用户登录、粘贴、上传截图与发布。
   - **掘金**：一键保存发布包 → 复制 Markdown → 打开 `https://juejin.cn/editor/drafts/new`；用户登录、粘贴、上传截图与发布。
   - **微信公众号**：一键保存 HTML 发布包（内联样式 HTML + `shots/` + `发布说明.txt`）→ 用浏览器打开本地 HTML 预览；用户全选复制到公众号后台、重新上传 JPG/PNG 图片（单张 <1MB）、填写封面与摘要并手动保存草稿/发布。另提供「打开公众号后台」按钮。
2. **官方 API 一键草稿/发布（推荐外部伴随工具，不在桌面插件内保存凭据）**
   - **微信公众号**：官方 `media/uploadimg`（正文图 JPG/PNG <1MB）→ `material/add_material`（封面永久素材）→ `draft/add`（仅创建草稿）；需要 AppID/AppSecret 与 IP 白名单，推荐由外部 CLI/服务端读取环境变量或系统钥匙串调用。2025-07 起个人主体/未认证企业等账号被回收 `freepublish/*` 发布权限，因此不调用 `freepublish/submit` 或群发接口，草稿由用户在后台手动发布。
   - **博客园**：MetaWeblog XML-RPC（`rpc.cnblogs.com/metaweblog/<blog>`，用户名 + API Key）或 OAuth2 Open API，支持草稿/发布与图片媒体上传；Markdown 需加 `[Markdown]` 分类。
   - **WordPress / Typecho 等自建站**：REST API（`/wp-json/wp/v2/posts`、`/wp-json/wp/v2/media`）配合 Application Password / OAuth；合规风险低，可直接创建草稿或发布。
   - **Dev.to**：官方 `POST /api/articles` + API Key，适合海外技术社区。
3. **受限平台替代路径**
   - CSDN、知乎、掘金、简书均无官方公开写入 API。不要使用逆向签名接口（如 CSDN `saveArticle` 的 `x-ca-*` 签名）或抓取 Cookie 的无人值守脚本，存在违反用户协议、封号与频繁改版失效风险。
   - 替代路径优先级：① 桌面插件「一键复制 + 打开编辑器 + 发布包」；② 浏览器扩展在用户已登录的编辑器页面辅助填充正文与上传图片，默认保存草稿，由用户点击发布；③ 手动复制粘贴。涉及图片的平台可先由本地脚本压缩到 <1MB 再上传。

### 简化后的发布流程

- **CSDN / 知乎 / 掘金**：选择文档 → 勾选确认 → 点击「复制正文并打开 XX 编辑器」→ 粘贴 → 上传 `shots/` 截图 → 手动发布。共 4–5 个动作。
- **微信公众号**：选择文档 → 勾选确认 → 点击「保存发布包并打开 HTML 预览」→ 全选复制 → 打开公众号后台粘贴 → 上传图片（可先压缩）→ 手动保存草稿/发布。
- **官方 API 平台（外部工具）**：配置一次凭据 → 读取 StepLens 发布包 → 创建草稿（默认）→ 用户后台核对后发布。

### 用户确认与授权环节

- **桌面插件**：每个平台的一键发布准备按钮前有强制确认复选框，明确说明“只复制正文/打开预览并打开编辑器，图片上传与发布由用户手动完成”；不读取/保存任何平台登录凭据。
- **微信公众号官方 API（外部工具）**：用户需显式提供 AppID/AppSecret 并在公众平台配置 IP 白名单；工具首次执行与每次创建草稿前记录/确认目标账号；只调用草稿接口，不自动发布或群发。
- **浏览器扩展辅助**：必须由用户主动点击触发，只使用浏览器已有登录态，不导出/上传 Cookie，默认保存草稿，最终发布必须由用户手动确认。
- **内容合规**：发布前检查是否包含敏感信息、公司内部资料或个人隐私；StepLens 编辑器中的打码应在上传截图前确认已合成或使用处理后的图片。

## 各平台详细结论

### 1. CSDN

- **官方开放能力**：CSDN 没有面向第三方的公开文章发布 API/开放平台写入接口。现有工具（开源 Skill、MCP、CLI）普遍采用两类方案：
  1. 抓取浏览器编辑器的 `POST https://bizapi.csdn.net/blog-console-api/v3/mdeditor/saveArticle` 请求头（Cookie、`x-ca-key`、`x-ca-nonce`、`x-ca-signature`、`x-ca-signature-headers`），逆向 `X-Ca` HMAC-SHA256 签名后直接调用内部接口；
  2. 使用 Playwright / CDP / 浏览器扩展驱动已登录的 CSDN Markdown 编辑器。
- **授权与登录**：官方仅支持账号登录（Cookie 会话），没有 OAuth 或长期 API Token；内部接口签名头会随会话/页面变化，Cookie 过期即失效。
- **内容与图片限制**（来自社区实测，非官方文档）：标题约 5–100 字；标签最多 5 个（部分入口显示 7 个）；摘要 ≤256 字，发布时必填；Markdown 正文以 `markdowncontent` 为准；图片需走 CSDN 内部上传接口，没有公开、稳定的图床 API。
- **封禁/合规风险**：
  - 《CSDN 用户协议》与《CSDN 帐号管理规范》禁止干扰网络服务、发布垃圾广告，以及恶意绕过规则批量操作，平台可采取删除内容、限制功能乃至永久封禁账号的措施。
  - 社区经验表明 CSDN 对批量/频繁发文有风控与限流，可能要求滑块验证码；逆向内部接口在页面改版后极易失效，且属于未经授权的自动化访问。
- **推荐路径**：StepLens 插件只负责**本地生成 CSDN 风格 Markdown 并导出 `shots/` 截图**（已完成）；用户在 CSDN 编辑器中粘贴正文并手动上传图片/发布。若要减少手工，可在浏览器扩展中新增“填充 CSDN 编辑器”能力：只在用户主动点击后运行、复用浏览器已有登录态、默认保存草稿、不读取或上传 Cookie 到第三方、不批量自动发布。

### 2. 微信公众号

- **官方开放能力**（官方文档）：
  - 草稿箱：`POST https://api.weixin.qq.com/cgi-bin/draft/add?access_token=ACCESS_TOKEN`（新增草稿）；
  - 正文图片：`POST https://api.weixin.qq.com/cgi-bin/media/uploadimg?access_token=ACCESS_TOKEN`（`multipart/form-data` 字段 `media`，返回 `url`，正文必须使用这些微信托管 URL，外部图片 URL 会被过滤）；
  - 封面/永久素材：`POST /cgi-bin/material/add_material?access_token=...&type=image`，微信返回 `media_id` 作为 `thumb_media_id`；
  - 发布：`/cgi-bin/freepublish/submit` 等（将草稿提交发布）。
- **授权与登录**：在微信公众平台「设置与开发 → 基本配置」获取 AppID / AppSecret；通过 `cgi-bin/token` 或稳定版 `cgi-bin/stable_token` 换取 `access_token`。官方要求**在服务器端调用，不可在前端（网页、APP 等）直接调用**，通常需配置服务器 IP 白名单，并注意 token 过期与刷新。
- **内容与图片限制**（官方文档）：
  - 新增草稿：`title` ≤32 字，`author` ≤16 字，`digest` ≤120 字，`content` 支持 HTML 但必须 <2 万字符且 <1MB（会去除 JS），`thumb_media_id` 图文消息必填且必须是永久素材 MediaID；`content_source_url` ≤1KB；图片消息最多 20 张、首张为封面，需永久 MediaID。
  - 正文图片：`media/uploadimg` 仅支持 jpg/png，单张 <1MB，不占素材库 10 万张配额；封面永久图片素材 ≤10MB（支持 bmp/png/jpeg/jpg/gif）。
  - 图片 URL 必须由 `uploadimg` 返回；直接用本地路径或外链图会被过滤，因此发布前需要把 StepLens 导出的 `shots/` 逐张压缩到 <1MB 并上传替换。
- **权限变化**：官方「发布能力」文档注明：**2025 年 7 月起，个人主体账号、企业主体未认证账号及不支持认证的账号将被回收发布接口（`freepublish/*`）的调用权限**。草稿箱接口官方标注适用公众号与服务号，但实际账号是否可用仍受权限与认证状态影响（可能返回 `48001` 等错误），不能承诺所有个人号都能调用。
- **封禁/合规风险**：AppSecret 泄露风险高；IP 白名单与调用频次限制；多媒体内容需经过平台审核；群发/发布接口受严格权限和运营规范约束。只调用草稿接口、由人工在公众号后台核对并发布，可把风险降到最低。
- **推荐路径**：使用**外部伴随工具/自托管服务**（而非直接内置在桌面端）通过官方 API 只创建草稿：
  1. 用户提供 AppID/AppSecret（从系统钥匙串或环境变量读取，不写入 StepLens 普通设置文件）；
  2. 将 StepLens 导出的 `shots/` 压缩/转码为 jpg/png 且 <1MB，调用 `media/uploadimg` 获取 URL；
  3. 上传封面永久素材获得 `thumb_media_id`；
  4. 调用 `draft/add` 创建草稿，保存 `media_id`；
  5. 用户在公众号后台或「公众号助手」App 检查并手动发布；工具不调用群发或 `freepublish/submit`。

### 3. 其他博客平台

- **知乎**：2026 年开放平台主要提供搜索、热榜、直答等读取能力，没有官方文章发布 API；社区工具普遍使用 Cookie + 内部接口或浏览器自动化，存在较高风控风险。推荐浏览器扩展辅助草稿或手动粘贴。
- **掘金 / 简书**：无官方公开写入 API；掘金内部草稿接口与 Markdown 支持较好（图片需走掘金图片 API），但均依赖 Cookie、易随改版失效。推荐浏览器扩展在已登录页面辅助填充，默认草稿、人工发布。
- **博客园**：保留 MetaWeblog XML-RPC API（`https://rpc.cnblogs.com/metaweblog/<blog>`，用户名 + MetaWeblog API Key），支持标题、正文、分类、草稿/发布，Markdown 内容需要添加 `[Markdown]` 分类；另有 OAuth2 Open API。适合作为外部发布工具的首批官方 API 适配平台，默认创建草稿。
- **WordPress / Typecho 等自建站**：WordPress REST API 支持 `POST /wp-json/wp/v2/posts` 创建文章、`POST /wp-json/wp/v2/media` 上传媒体，配合 Application Password（或插件 OAuth）；自建 Typecho 支持 XML-RPC/MetaWeblog。官方能力成熟、合规风险低，适合外部工具直接发布或存草稿。
- **Dev.to**：官方 API Key 即可通过 `POST /api/articles` 发布 Markdown 文章，适合海外技术社区，风险低。

## 推荐实现架构

1. **StepLens 桌面端插件（已实现，安装版与便携版均可用）**
   - 在纯本地确定性生成（公众号内联样式 HTML、CSDN/知乎/掘金 Markdown、演示大纲 Markdown、PDF 手册）基础上，增加面向发布的「发布准备」：保存发布包（正文文件 + `shots/` + `发布说明.txt`）、复制正文/打开 HTML 预览、打开目标平台编辑器，并展示步骤清单与确认复选框。
   - 不登录任何平台、不保存 Cookie/AppSecret、不发起自动发布请求、不调用 AI 自动操控/屏幕操控/MCP；因此天然满足便携版功能约束，也不会绕过版本差异。
2. **浏览器扩展方案（推荐用于 CSDN/知乎/掘金/简书等无官方写 API 的平台）**
   - 由用户主动触发，在浏览器已登录的编辑页中填充标题/正文/上传本地图片，默认保存草稿，由用户人工点击发布。
   - 不读取/上传 Cookie 到第三方，不模拟登录，不批量高速发布；适配器随平台 DOM 变化需维护。
   - 可与现有 StepLens 浏览器录制扩展集成（如“将导出包填充到 CSDN 编辑器”），复用其下载包能力。
3. **外部伴随 CLI / MCP / Skill 工具（推荐用于官方 API 平台）**
   - 读取 StepLens 导出目录（Markdown/HTML + `shots/`），按平台适配器调用官方 API：微信公众号仅草稿、博客园 MetaWeblog、WordPress REST、Dev.to。
   - 凭据来自环境变量/系统钥匙串；默认草稿模式；图片压缩/上传；明确记录请求结果与错误，避免重复创建。
4. **不建议**：在最坏情况下用逆向的 CSDN 签名接口、抓取 Cookie 的脚本或无人值守的自动发布/群发；这类方案违反平台协议风险高、稳定性差，也可能损害用户账号。

## 主要参考来源

- 微信开放文档：新增草稿 `draft/add` — https://developers.weixin.qq.com/doc/subscription/api/draftbox/draftmanage/api_draft_add.html
- 微信开放文档：上传发表内容中的图片 `media/uploadimg` — https://developers.weixin.qq.com/doc/subscription/api/material/permanent/api_uploadimage.html
- 微信开放文档：发布能力与 2025-07 权限回收说明 — https://developers.weixin.qq.com/doc/subscription/guide/product/publish.html
- CSDN 帐号管理规范 — https://blog.csdn.net/blogdevteam/article/details/126135357
- CSDN 用户协议 — https://blog.csdn.net/blogdevteam/article/details/105991211
- CSDN 内部发布接口逆向与风控讨论（社区资料，非官方） — https://bigleft.blog.csdn.net/article/details/170043430
- 社区 CSDN 发布 Skill / API 参考（非官方） — https://github.com/wuchubuzai2018/expert-skills-hub
- 多平台发布现状调研（社区汇总） — http://mp.weixin.qq.com/s?__biz=MzI0NzczMTA2NA==&mid=2247486953&idx=1&sn=4b1483cab2f9678fa708606ae1ea5ede
- 博客园 MetaWeblog API 实战（社区资料） — https://www.cnblogs.com/ningguang-ai/p/19858898
- WordPress REST API Posts — https://developer.wordpress.org/rest-api/reference/posts/
- WordPress REST API Media — https://developer.wordpress.org/rest-api/reference/media/
