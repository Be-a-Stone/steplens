// StepLens 落地页下载渠道配置（集中修改入口）
// ------------------------------------------------------------
// 1. 各渠道链接：把对应 channel 的 url 改成真实链接即可。
//    - 链接留空、或仍包含 REPLACE / TODO / PLACEHOLDER 时，页面会显示“链接待补充”，不会跳转。
//    - 支持为不同平台/版本单独设置链接：在 overrides 中填写
//      windowsInstaller / windowsPortable / macos / android 任一项，
//      overrides 中的链接优先于 url。
// 2. 当前版本号与安装文件名也在这里统一定义；发布新版本时修改 version 与 targets 文件名即可
//    （GitHub 渠道的默认直链会按 version 自动生成）。
// 3. 修改后刷新本地预览，确认无误再同步到阿里云官网。

(function () {
  var version = "1.0.0-preview.19";
  var githubReleaseBase = "https://github.com/Be-a-Stone/steplens/releases/download/v" + version + "/";

  window.STEPLENS_DOWNLOAD_CONFIG = {
    version: version,
    targets: {
      windowsInstaller: {
        zh: "Windows 安装包",
        en: "Windows installer",
        file: "StepLens_" + version + "_x64-setup.exe",
      },
      windowsPortable: {
        zh: "Windows 便携版",
        en: "Windows portable",
        file: "StepLens_" + version + "_x64-portable.exe",
      },
      macos: {
        zh: "macOS DMG（arm64）",
        en: "macOS DMG (arm64)",
        file: "StepLens_1.0.0-preview.7_aarch64.dmg",
      },
      android: {
        zh: "Android APK",
        en: "Android APK",
        file: "StepLens_" + version + "_android.apk",
      },
    },
    // 按页面展示顺序排列；新增/删除渠道直接改这个数组即可。
    channels: [
      {
        id: "baidu",
        name: "百度网盘",
        nameEn: "Baidu Netdisk",
        desc: "国内网盘下载",
        descEn: "Baidu Netdisk download",
        mark: "百",
        // TODO: 替换为百度网盘分享链接（如有提取码请写在链接说明中或直接使用带提取码的链接）
        url: "",
        overrides: {},
      },
      {
        id: "quark",
        name: "夸克网盘",
        nameEn: "Quark Netdisk",
        desc: "夸克网盘下载",
        descEn: "Quark Netdisk download",
        mark: "夸",
        // TODO: 替换为夸克网盘分享链接
        url: "",
        overrides: {},
      },
      {
        id: "lanzou",
        name: "蓝奏网盘",
        nameEn: "Lanzou Cloud",
        desc: "蓝奏云下载",
        descEn: "Lanzou Cloud download",
        mark: "蓝",
        // TODO: 替换为蓝奏网盘分享链接
        url: "",
        overrides: {},
      },
      {
        id: "github",
        name: "GitHub",
        nameEn: "GitHub",
        desc: "官方 Release 直链",
        descEn: "Official GitHub release download",
        mark: "GH",
        url: "",
        overrides: {
          windowsInstaller: githubReleaseBase + "StepLens_" + version + "_x64-setup.exe",
          windowsPortable: githubReleaseBase + "StepLens_" + version + "_x64-portable.exe",
          macos:
            "https://github.com/Be-a-Stone/steplens/releases/download/v1.0.0-preview.7/StepLens_1.0.0-preview.7_aarch64.dmg",
          android: githubReleaseBase + "StepLens_" + version + "_android.apk",
        },
      },
      {
        id: "githubMirror",
        name: "GitHub 镜像站下载版本",
        nameEn: "GitHub mirror download",
        desc: "GitHub 镜像站加速下载",
        descEn: "Accelerated GitHub mirror download",
        mark: "镜",
        // TODO: 替换为 GitHub 镜像站下载链接（如需按平台区分请填写 overrides）
        url: "",
        overrides: {},
      },
      {
        id: "gitee",
        name: "Gitee",
        nameEn: "Gitee",
        desc: "Gitee 仓库 / Release",
        descEn: "Gitee repository / release",
        mark: "G",
        // TODO: 替换为 Gitee 仓库或 Release 下载链接
        url: "",
        overrides: {},
      },
    ],
  };
})();
