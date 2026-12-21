//! 版本检测与更新下载（GitHub Releases）。
//!
//! 安装版可检查更新、下载安装包（SHA256 校验后安装）；便携版仅做只读版本检查，
//! 展示更新说明与便携版资产下载链接，不自动下载或安装。

use sha2::{Digest, Sha256};
use std::cmp::Ordering;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use steplens_core::settings::NetworkSettings;
use tauri::{AppHandle, Emitter};
use crate::network;

pub const RELEASES_API: &str =
    "https://api.github.com/repos/Be-a-Stone/steplens/releases?per_page=30";
const INSTALL_MARKER: &str = "install-mode.txt";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Edition {
    Installer,
    Portable,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppVersionInfo {
    pub current_version: String,
    pub edition: Edition,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheck {
    pub edition: Edition,
    pub current_version: String,
    pub latest_version: Option<String>,
    pub has_update: bool,
    pub download_url: Option<String>,
    pub download_name: Option<String>,
    pub release_url: String,
    /// 对应 Release 的更新说明（Markdown）。
    pub release_notes: Option<String>,
    pub message: Option<String>,
}

/// 更新包下载/安装进度事件（`sl://update-progress`）。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgress {
    pub phase: String,
    pub downloaded: u64,
    pub total: Option<u64>,
    pub percent: Option<f64>,
    pub message: Option<String>,
}

fn emit_progress(
    app: &AppHandle,
    phase: &str,
    downloaded: u64,
    total: Option<u64>,
    message: Option<String>,
) {
    let percent = total
        .filter(|t| *t > 0)
        .map(|t| ((downloaded as f64 / t as f64) * 100.0).clamp(0.0, 100.0));
    let _ = app.emit(
        "sl://update-progress",
        UpdateProgress {
            phase: phase.to_string(),
            downloaded,
            total,
            percent,
            message,
        },
    );
}

pub fn current_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[cfg_attr(feature = "portable", allow(dead_code))]
fn install_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    #[cfg(target_os = "windows")]
    {
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            dirs.push(PathBuf::from(local).join("StepLens"));
        }
        if let Ok(pf) = std::env::var("PROGRAMFILES") {
            dirs.push(PathBuf::from(pf).join("StepLens"));
        }
        if let Ok(pf86) = std::env::var("PROGRAMFILES(X86)") {
            dirs.push(PathBuf::from(pf86).join("StepLens"));
        }
    }
    dirs
}

fn norm_dir(p: &Path) -> String {
    p.to_string_lossy()
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_lowercase()
}

/// macOS：可执行文件位于 `*.app/Contents/MacOS/` 内即视为 `.app` 安装版。
#[cfg(target_os = "macos")]
fn is_macos_app_bundle(exe: &Path) -> bool {
    let path = exe.to_string_lossy();
    if path.contains(".app/Contents/MacOS/") {
        return true;
    }
    exe.ancestors().any(|p| {
        p.extension()
            .and_then(|e| e.to_str())
            .map(|e| e.eq_ignore_ascii_case("app"))
            .unwrap_or(false)
    })
}

/// 区分安装版与便携版：文件名含 portable、安装目录（含 NSIS 安装标记）、macOS `.app` 包等。
#[cfg_attr(feature = "portable", allow(dead_code))]
pub fn detect_edition_for(exe: Option<&Path>, dirs: &[PathBuf]) -> Edition {
    let Some(exe) = exe else {
        return Edition::Portable;
    };
    // macOS 的 *.app 安装包（例如 /Applications/StepLens.app/Contents/MacOS/steplens-desktop）
    // 视为安装版；开发构建（target/...）或散落的独立可执行文件仍按便携版处理。
    #[cfg(target_os = "macos")]
    if is_macos_app_bundle(exe) {
        return Edition::Installer;
    }
    let file = exe
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase();
    if file.contains("portable") {
        return Edition::Portable;
    }
    if let Some(parent) = exe.parent() {
        if parent.join(INSTALL_MARKER).is_file() {
            return Edition::Installer;
        }
        let parent_norm = norm_dir(parent);
        if dirs.iter().any(|d| norm_dir(d) == parent_norm) {
            return Edition::Installer;
        }
    }
    Edition::Portable
}

pub fn detect_edition() -> Edition {
    // 构建变体 feature 是版本的编译期真源：portable 构建即使用户重命名/移动 exe
    // 也始终按便携版处理；非 portable 构建保留运行时兜底以兼容旧产物与开发构建。
    #[cfg(feature = "portable")]
    {
        Edition::Portable
    }
    #[cfg(not(feature = "portable"))]
    {
        let exe = std::env::current_exe().ok();
        detect_edition_for(exe.as_deref(), &install_dirs())
    }
}

pub fn app_version_info() -> AppVersionInfo {
    AppVersionInfo {
        current_version: current_version(),
        edition: detect_edition(),
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Ver {
    major: u64,
    minor: u64,
    patch: u64,
    /// 预发布标识：如 ("preview", 10)。
    pre: Option<(String, u64)>,
}

fn parse_version(raw: &str) -> Option<Ver> {
    let s = raw.trim();
    let s = s.strip_prefix('v').or_else(|| s.strip_prefix('V')).unwrap_or(s);
    let s = s.split('+').next().unwrap_or(s);
    let (base, pre) = match s.split_once('-') {
        Some((b, p)) => (b, Some(p)),
        None => (s, None),
    };
    let mut parts = base.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next()?.parse::<u64>().ok()?;
    let patch = parts.next()?.parse::<u64>().ok()?;
    if parts.next().is_some() {
        return None;
    }
    let pre = pre.map(|p| {
        let p = p.to_lowercase();
        match p.split_once('.') {
            Some((name, num)) => (name.to_string(), num.parse::<u64>().unwrap_or(0)),
            None => (p, 0),
        }
    });
    Some(Ver { major, minor, patch, pre })
}

/// 预发布阶段优先级：dev < preview < alpha < beta < rc < 未知名称（按字母序）。
fn pre_stage_rank(name: &str) -> u8 {
    match name {
        "dev" => 0,
        "preview" => 1,
        "alpha" => 2,
        "beta" => 3,
        "rc" => 4,
        _ => 5,
    }
}

fn compare_pre(
    a: &Option<(String, u64)>,
    b: &Option<(String, u64)>,
) -> Ordering {
    match (a, b) {
        (None, None) => Ordering::Equal,
        (None, Some(_)) => Ordering::Greater,
        (Some(_), None) => Ordering::Less,
        (Some((na, oa)), Some((nb, ob))) => {
            let ra = pre_stage_rank(na);
            let rb = pre_stage_rank(nb);
            if ra != rb {
                return ra.cmp(&rb);
            }
            if na != nb {
                // 同为未知名称时按字母序；同为已知阶段则只比较序号。
                return na.cmp(nb);
            }
            oa.cmp(ob)
        }
    }
}

/// 比较两个语义化版本：基础版本 -> 正式版高于预发布 -> 预发布阶段（preview < beta < rc）/ 序号。
pub fn compare_versions(a: &str, b: &str) -> Option<Ordering> {
    let va = parse_version(a)?;
    let vb = parse_version(b)?;
    Some(
        va.major
            .cmp(&vb.major)
            .then(va.minor.cmp(&vb.minor))
            .then(va.patch.cmp(&vb.patch))
            .then_with(|| compare_pre(&va.pre, &vb.pre)),
    )
}

#[derive(Debug, Clone, Deserialize)]
struct GhAsset {
    name: String,
    browser_download_url: String,
}

#[derive(Debug, Clone, Deserialize)]
struct GhRelease {
    tag_name: String,
    #[serde(default)]
    html_url: Option<String>,
    #[serde(default)]
    body: String,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    assets: Vec<GhAsset>,
}

/// 更新包形态：Windows 选择安装版 exe，macOS 选择通用 DMG。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum UpdatePlatform {
    Windows,
    Macos,
}

fn current_update_platform() -> UpdatePlatform {
    if cfg!(target_os = "macos") {
        UpdatePlatform::Macos
    } else {
        UpdatePlatform::Windows
    }
}

fn pick_installer_asset_for(
    platform: UpdatePlatform,
    assets: &[GhAsset],
    version: &str,
) -> Option<GhAsset> {
    match platform {
        UpdatePlatform::Macos => {
            let want = format!("StepLens_{version}_universal.dmg").to_lowercase();
            assets
                .iter()
                .find(|a| a.name.to_lowercase() == want)
                .or_else(|| {
                    assets
                        .iter()
                        .find(|a| a.name.to_lowercase().ends_with("_universal.dmg"))
                })
                .or_else(|| assets.iter().find(|a| a.name.to_lowercase().ends_with(".dmg")))
                .cloned()
        }
        UpdatePlatform::Windows => {
            let want = format!("StepLens_{version}_x64-setup.exe").to_lowercase();
            assets
                .iter()
                .find(|a| a.name.to_lowercase() == want)
                .or_else(|| assets.iter().find(|a| a.name.to_lowercase().contains("_x64-setup.exe")))
                .or_else(|| assets.iter().find(|a| a.name.to_lowercase().contains("setup.exe")))
                .cloned()
        }
    }
}

fn pick_windows_portable_asset(assets: &[GhAsset], version: &str) -> Option<GhAsset> {
    let want = format!("StepLens_{version}_x64-portable.exe").to_lowercase();
    assets
        .iter()
        .find(|a| a.name.to_lowercase() == want)
        .or_else(|| assets.iter().find(|a| a.name.to_lowercase().contains("_x64-portable.exe")))
        .or_else(|| assets.iter().find(|a| a.name.to_lowercase().contains("portable.exe")))
        .cloned()
}

fn select_latest_with_asset(
    releases: &[GhRelease],
    pick: impl Fn(&[GhAsset], &str) -> Option<GhAsset>,
) -> Option<(String, String, Option<GhAsset>, String)> {
    let mut best: Option<(Ver, &GhRelease, String)> = None;
    for rel in releases {
        if rel.draft {
            continue;
        }
        let latest = rel
            .tag_name
            .trim()
            .trim_start_matches('v')
            .trim_start_matches('V')
            .to_string();
        let Some(ver) = parse_version(&latest) else {
            continue;
        };
        let better = match &best {
            None => true,
            Some((cur, _, _)) => {
                let ord = ver
                    .major
                    .cmp(&cur.major)
                    .then(ver.minor.cmp(&cur.minor))
                    .then(ver.patch.cmp(&cur.patch))
                    .then_with(|| compare_pre(&ver.pre, &cur.pre));
                ord == Ordering::Greater
            }
        };
        if better {
            best = Some((ver, rel, latest));
        }
    }
    let (_, rel, latest) = best?;
    let html = rel
        .html_url
        .clone()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| {
            format!("https://github.com/Be-a-Stone/steplens/releases/tag/v{latest}")
        });
    let asset = pick(&rel.assets, &latest);
    Some((latest, html, asset, rel.body.clone()))
}

#[cfg(test)]
fn select_latest_for(
    platform: UpdatePlatform,
    releases: &[GhRelease],
) -> Option<(String, String, Option<GhAsset>, String)> {
    select_latest_with_asset(releases, |assets, latest| {
        pick_installer_asset_for(platform, assets, latest)
    })
}

fn releases_url() -> String {
    std::env::var("STEPLENS_UPDATE_RELEASES_URL")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| RELEASES_API.to_string())
}

/// 从 release 列表构造更新信息（便于单元测试复用）。
fn evaluate_update(
    edition: Edition,
    platform: UpdatePlatform,
    current: &str,
    releases: &[GhRelease],
) -> Result<UpdateCheck, String> {
    let Some((latest, release_url, asset, body)) = select_latest_with_asset(releases, |assets, ver| {
        if edition == Edition::Portable {
            if platform == UpdatePlatform::Windows {
                pick_windows_portable_asset(assets, ver)
            } else {
                None
            }
        } else {
            pick_installer_asset_for(platform, assets, ver)
        }
    }) else {
        return Err("没有找到可用的版本发布记录".into());
    };
    let has_update = matches!(compare_versions(&latest, current), Some(Ordering::Greater));
    let message = if has_update && asset.is_none() {
        Some(
            match (edition, platform) {
                (Edition::Portable, _) => {
                    "最新版本暂未找到 Windows 便携版安装包，请前往 Release 页面手动下载。"
                }
                (_, UpdatePlatform::Macos) => {
                    "最新版本暂未找到 macOS 安装包（DMG），请前往 Release 页面手动下载。"
                }
                (_, UpdatePlatform::Windows) => {
                    "最新版本暂未找到 Windows 安装包，请前往 Release 页面手动下载。"
                }
            }
            .into(),
        )
    } else {
        None
    };
    let notes = body.trim().to_string();
    Ok(UpdateCheck {
        edition,
        current_version: current.to_string(),
        latest_version: Some(latest),
        has_update,
        download_url: if has_update {
            asset.as_ref().map(|a| a.browser_download_url.clone())
        } else {
            None
        },
        download_name: if has_update {
            asset.as_ref().map(|a| a.name.clone())
        } else {
            None
        },
        release_url,
        release_notes: if has_update && !notes.is_empty() {
            Some(notes)
        } else {
            None
        },
        message,
    })
}

/// 检查更新：安装版可自动下载安装；便携版仅只读检查版本、更新说明与便携版资产链接。
pub fn check_update(edition: Edition, network: &NetworkSettings) -> Result<UpdateCheck, String> {
    let current = current_version();
    let url = releases_url();
    let agent = network::agent_for_url(network, &url)?;
    let resp = agent
        .get(&url)
        .set("User-Agent", "StepLens-Updater")
        .set("Accept", "application/vnd.github+json")
        .timeout(Duration::from_secs(20))
        .call()
        .map_err(|e| format!("无法获取版本信息：{e}"))?;
    let text = resp
        .into_string()
        .map_err(|e| format!("读取版本信息失败：{e}"))?;
    let releases: Vec<GhRelease> =
        serde_json::from_str(&text).map_err(|e| format!("解析版本信息失败：{e}"))?;
    let platform = current_update_platform();
    evaluate_update(edition, platform, &current, &releases)
}

fn downloads_dir() -> PathBuf {
    if let Ok(up) = std::env::var("USERPROFILE") {
        return PathBuf::from(up).join("Downloads");
    }
    if let Ok(home) = std::env::var("HOME") {
        return PathBuf::from(home).join("Downloads");
    }
    std::env::current_dir()
        .unwrap_or_else(|_| PathBuf::from("."))
        .join("Downloads")
}

fn hex_encode(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        use std::fmt::Write as _;
        let _ = write!(out, "{b:02x}");
    }
    out
}

#[cfg(test)]
fn sha256_hex(data: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(data);
    hex_encode(hasher.finalize().as_slice())
}

/// 从 `SHA256SUMS.txt` 中解析指定文件名的十六进制 SHA256。
fn parse_sha256_manifest(manifest: &str, file_name: &str) -> Option<String> {
    for line in manifest.lines() {
        let mut parts = line.split_whitespace();
        let Some(hash) = parts.next() else { continue };
        let Some(raw_name) = parts.next() else { continue };
        let name = raw_name.trim_start_matches('*').trim_start_matches("./");
        let name_matches = name.eq_ignore_ascii_case(file_name)
            || Path::new(name)
                .file_name()
                .and_then(|s| s.to_str())
                .map(|s| s.eq_ignore_ascii_case(file_name))
                .unwrap_or(false);
        if name_matches && hash.len() == 64 && hash.chars().all(|c| c.is_ascii_hexdigit()) {
            return Some(hash.to_ascii_lowercase());
        }
    }
    None
}

fn checksum_manifest_url(asset_url: &str) -> Option<String> {
    let idx = asset_url.rfind('/')?;
    if idx == 0 {
        return None;
    }
    Some(format!("{}/SHA256SUMS.txt", &asset_url[..idx]))
}

/// 下载安装包到系统下载目录；下载完成后在 Windows 安装版上自动静默安装并重启，
/// macOS 安装版下载 DMG 后自动挂载、替换当前 `.app` 并重新打开。
pub fn download_installer(
    app: &AppHandle,
    network: &NetworkSettings,
    url: &str,
    file_name: &str,
) -> Result<String, String> {
    let url = url.trim();
    if !(url.starts_with("https://github.com/") || url.starts_with("http://127.0.0.1")) {
        return Err("更新安装包地址不合法（仅允许 GitHub 发布地址）".into());
    }
    let name = Path::new(file_name.trim())
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or_else(|| "非法安装包文件名".to_string())?;
    #[cfg(target_os = "macos")]
    let allowed_ext = name.to_lowercase().ends_with(".dmg");
    #[cfg(not(target_os = "macos"))]
    let allowed_ext = name.to_lowercase().ends_with(".exe");
    if !allowed_ext
        || name.contains('/')
        || name.contains('\\')
        || name.contains("..")
    {
        return Err("非法安装包文件名".into());
    }
    let dir = downloads_dir();
    std::fs::create_dir_all(&dir).map_err(|e| format!("创建下载目录失败：{e}"))?;
    let path = dir.join(name);
    let agent = network::agent_for_url(network, url)?;
    let resp = agent
        .get(url)
        .set("User-Agent", "StepLens-Updater")
        .timeout(Duration::from_secs(600))
        .call()
        .map_err(|e| format!("下载失败：{e}"))?;
    let total = resp
        .header("Content-Length")
        .and_then(|s| s.trim().parse::<u64>().ok())
        .filter(|n| *n > 0);
    let mut reader = resp.into_reader().take(300 * 1024 * 1024);
    let mut out = std::fs::File::create(&path).map_err(|e| format!("写入安装包失败：{e}"))?;
    emit_progress(app, "downloading", 0, total, None);
    let mut buf = [0u8; 64 * 1024];
    let mut downloaded: u64 = 0;
    let mut last_emit = Instant::now();
    let mut last_percent: i32 = -1;
    let mut hasher = Sha256::new();
    loop {
        let n = match reader.read(&mut buf) {
            Ok(n) => n,
            Err(e) => {
                drop(out);
                let _ = std::fs::remove_file(&path);
                return Err(format!("下载更新包失败：{e}"));
            }
        };
        if n == 0 {
            break;
        }
        if let Err(e) = out.write_all(&buf[..n]) {
            drop(out);
            let _ = std::fs::remove_file(&path);
            return Err(format!("保存安装包失败：{e}"));
        }
        downloaded += n as u64;
        hasher.update(&buf[..n]);
        let pct = total
            .map(|t| ((downloaded as f64 / t as f64) * 100.0) as i32)
            .unwrap_or(-1);
        if last_emit.elapsed() >= Duration::from_millis(100) || pct != last_percent {
            last_percent = pct;
            last_emit = Instant::now();
            emit_progress(app, "downloading", downloaded, total, None);
        }
    }
    if let Err(e) = out.flush() {
        drop(out);
        let _ = std::fs::remove_file(&path);
        return Err(format!("保存安装包失败：{e}"));
    }
    drop(out);
    if let Some(expected_total) = total {
        if downloaded != expected_total {
            let _ = std::fs::remove_file(&path);
            return Err(format!(
                "下载文件大小不完整（期望 {expected_total} 字节，实际 {downloaded} 字节），已删除下载文件"
            ));
        }
    }
    let actual_sha = hex_encode(hasher.finalize().as_slice());
    emit_progress(
        app,
        "downloaded",
        downloaded,
        total,
        Some("下载完成，正在校验 SHA256…".into()),
    );
    let manifest_url = checksum_manifest_url(url)
        .ok_or_else(|| format!("无法推导校验文件地址（安装包已保存到 {}）", path.display()))?;
    let manifest_resp = agent
        .get(&manifest_url)
        .set("User-Agent", "StepLens-Updater")
        .timeout(Duration::from_secs(20))
        .call()
        .map_err(|e| {
            format!(
                "获取校验文件 SHA256SUMS.txt 失败：{e}（安装包已保存到 {}，未自动安装）",
                path.display()
            )
        })?;
    let manifest_text = manifest_resp
        .into_string()
        .map_err(|e| format!("读取校验文件失败：{e}"))?;
    let expected_sha = parse_sha256_manifest(&manifest_text, name).ok_or_else(|| {
        format!(
            "校验文件中未找到 {name} 的 SHA256，已取消自动安装（安装包已保存到 {}）",
            path.display()
        )
    })?;
    if expected_sha != actual_sha {
        let _ = std::fs::remove_file(&path);
        return Err(format!(
            "更新包 SHA256 校验失败，已删除下载文件（期望 {expected_sha}，实际 {actual_sha}）"
        ));
    }

    #[cfg(target_os = "windows")]
    {
        launch_installer(&path).map_err(|e| format!("{e}（安装包已保存到 {}）", path.display()))?;
        emit_progress(
            app,
            "installing",
            downloaded,
            total,
            Some("SHA256 校验通过，安装程序已启动，应用即将退出并自动完成更新…".into()),
        );
        let app2 = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(400));
            app2.exit(0);
        });
    }
    #[cfg(target_os = "macos")]
    {
        launch_macos_updater(&path)
            .map_err(|e| format!("{e}（安装包已保存到 {}）", path.display()))?;
        emit_progress(
            app,
            "installing",
            downloaded,
            total,
            Some("SHA256 校验通过，正在启动 DMG 更新，应用即将退出并自动完成更新…".into()),
        );
        let app2 = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(600));
            app2.exit(0);
        });
    }
    Ok(path.display().to_string())
}


/// 把字符串安全转义为 shell 单引号字面量。
#[cfg(target_os = "macos")]
fn sh_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', "'\\''"))
}

/// macOS 自动更新：等待当前应用退出后挂载 DMG、用新版本替换原 `.app` 并重新打开。
/// 当前产物为本地自签名、未做 Apple 公证；直接替换本地应用包不依赖 Apple 公证，
/// 但首次启动若被 Gatekeeper 拦截，需用户在「系统设置 → 隐私与安全性」中允许。
#[cfg(target_os = "macos")]
fn launch_macos_updater(dmg: &Path) -> Result<(), String> {
    use std::os::unix::fs::PermissionsExt;

    let exe = std::env::current_exe().map_err(|e| format!("无法定位当前应用：{e}"))?;
    let app_bundle = exe
        .ancestors()
        .find(|p| {
            p.extension()
                .and_then(|e| e.to_str())
                .map(|e| e.eq_ignore_ascii_case("app"))
                .unwrap_or(false)
        })
        .ok_or_else(|| "当前运行形态不是 .app 安装包，无法自动替换，请手动安装 DMG".to_string())?
        .to_path_buf();
    let target_dir = app_bundle
        .parent()
        .map(|p| p.to_path_buf())
        .unwrap_or_else(|| PathBuf::from("/Applications"));
    let app_name = app_bundle
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("StepLens.app");

    let script_path = std::env::temp_dir().join(format!("stepslens-macos-update-{}.sh", std::process::id()));
    let mount_point = std::env::temp_dir().join(format!("stepslens-update-mnt-{}", std::process::id()));
    let pid = std::process::id();
    let script = format!(
        r#"#!/bin/sh
set -e
PARENT_PID={pid}
i=0
while [ "$i" -lt 120 ]; do
  if ! kill -0 "$PARENT_PID" 2>/dev/null; then break; fi
  sleep 0.5
  i=$((i + 1))
done
DMG={dmg}
APP={app}
DEST_DIR={dest_dir}
DEST="$DEST_DIR"/{app_name}
MNT={mnt}
mkdir -p "$MNT"
hdiutil attach "$DMG" -nobrowse -readonly -mountpoint "$MNT" >/dev/null
if [ -d "$MNT/StepLens.app" ]; then
  SRC="$MNT/StepLens.app"
else
  SRC=$(find "$MNT" -maxdepth 2 -name "*.app" -type d | head -n 1)
fi
if [ -z "$SRC" ]; then
  hdiutil detach "$MNT" >/dev/null 2>&1 || true
  exit 1
fi
if [ -w "$DEST_DIR" ]; then
  rm -rf "$DEST"
  ditto "$SRC" "$DEST"
else
  osascript -e "do shell script \"rm -rf '$DEST' && ditto '$SRC' '$DEST'\" with administrator privileges"
fi
hdiutil detach "$MNT" >/dev/null 2>&1 || true
rmdir "$MNT" 2>/dev/null || true
open "$DEST"
rm -f "$0"
"#,
        pid = pid,
        dmg = sh_quote(&dmg.to_string_lossy()),
        app = sh_quote(&app_bundle.to_string_lossy()),
        dest_dir = sh_quote(&target_dir.to_string_lossy()),
        app_name = sh_quote(app_name),
        mnt = sh_quote(&mount_point.to_string_lossy()),
    );
    std::fs::write(&script_path, script)
        .map_err(|e| format!("写入 macOS 更新脚本失败：{e}"))?;
    let _ = std::fs::set_permissions(&script_path, std::fs::Permissions::from_mode(0o700));
    std::process::Command::new("/bin/sh")
        .arg(&script_path)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("启动 macOS 安装程序失败：{e}"))
}

#[cfg(target_os = "windows")]
fn launch_installer(path: &Path) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    // 先写入批处理并延迟约 2 秒再启动安装程序，让当前应用完成退出，
    // 避免 NSIS 安装器遇到仍在运行的旧进程而需要强制关闭。
    let bat = std::env::temp_dir().join("stepslens-update-run.bat");
    let content = format!(
        "@echo off\r\nping -n 3 127.0.0.1 >nul\r\nstart \"\" \"{}\" /S /UPDATE /R\r\n",
        path.display()
    );
    std::fs::write(&bat, content).map_err(|e| format!("启动安装程序失败：写入更新脚本失败（{e}）"))?;
    std::process::Command::new("cmd.exe")
        .arg("/C")
        .arg(&bat)
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("启动安装程序失败：{e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn version_comparison_handles_preview_numbers() {
        assert_eq!(compare_versions("1.0.0-preview.10", "1.0.0-preview.9"), Some(Ordering::Greater));
        assert_eq!(compare_versions("1.0.0-preview.10", "1.0.0-preview.10"), Some(Ordering::Equal));
        assert_eq!(compare_versions("1.0.0", "1.0.0-preview.11"), Some(Ordering::Greater));
        assert_eq!(compare_versions("v1.0.0-preview.11", "1.0.0-preview.10"), Some(Ordering::Greater));
        assert_eq!(compare_versions("0.9.0", "1.0.0-preview.1"), Some(Ordering::Less));
    }

    #[test]
    fn beta_is_newer_than_preview() {
        assert_eq!(compare_versions("1.0.0-beta.1", "1.0.0-preview.19"), Some(Ordering::Greater));
        assert_eq!(compare_versions("1.0.0-preview.19", "1.0.0-beta.1"), Some(Ordering::Less));
        assert_eq!(compare_versions("1.0.0-beta.2", "1.0.0-beta.1"), Some(Ordering::Greater));
        assert_eq!(compare_versions("1.0.0-rc.1", "1.0.0-beta.2"), Some(Ordering::Greater));
        assert_eq!(compare_versions("1.0.0", "1.0.0-rc.1"), Some(Ordering::Greater));
    }

    #[test]
    fn edition_detection_distinguishes_installer_and_portable() {
        assert_eq!(
            detect_edition_for(Some(Path::new("C:/Users/a/Desktop/StepLens_1.0.0-preview.10_x64-portable.exe")), &[]),
            Edition::Portable
        );
        let install_dir = PathBuf::from("C:/Users/a/AppData/Local/StepLens");
        assert_eq!(
            detect_edition_for(Some(&install_dir.join("steplens-desktop.exe")), &[install_dir.clone()]),
            Edition::Installer
        );
        // 不在安装目录且无标记（例如开发构建）按便携版处理。
        assert_eq!(
            detect_edition_for(Some(Path::new("C:/repo/target/debug/steplens-desktop.exe")), &[install_dir.clone()]),
            Edition::Portable
        );
    }

    #[test]
    fn selects_highest_semver_and_windows_installer_asset() {
        let releases: Vec<GhRelease> = serde_json::from_str(
            r#"[
              {"tag_name":"v1.0.0-preview.9","html_url":"https://github.com/Be-a-Stone/steplens/releases/tag/v1.0.0-preview.9","assets":[
                {"name":"StepLens_1.0.0-preview.9_x64-setup.exe","browser_download_url":"https://github.com/x/9.exe"}
              ]},
              {"tag_name":"v1.0.0-preview.10","html_url":"https://github.com/Be-a-Stone/steplens/releases/tag/v1.0.0-preview.10","assets":[
                {"name":"StepLens_1.0.0-preview.10_android.apk","browser_download_url":"https://github.com/x/a.apk"},
                {"name":"StepLens_1.0.0-preview.10_x64-portable.exe","browser_download_url":"https://github.com/x/p.exe"},
                {"name":"StepLens_1.0.0-preview.10_x64-setup.exe","browser_download_url":"https://github.com/x/setup.exe"}
              ]},
              {"tag_name":"draft-version","draft":true,"assets":[]}
            ]"#,
        )
        .unwrap();
        let (latest, url, asset, body) =
            select_latest_for(UpdatePlatform::Windows, &releases).unwrap();
        assert_eq!(latest, "1.0.0-preview.10");
        assert!(url.ends_with("v1.0.0-preview.10"));
        assert_eq!(body, "");
        let asset = asset.unwrap();
        assert_eq!(asset.name, "StepLens_1.0.0-preview.10_x64-setup.exe");
        assert_eq!(asset.browser_download_url, "https://github.com/x/setup.exe");

        let with_body: Vec<GhRelease> = serde_json::from_str(
            r#"[{"tag_name":"v2.0.0","body":"新增与修复","assets":[]}]"#,
        )
        .unwrap();
        let (_, _, _, body) = select_latest_for(UpdatePlatform::Windows, &with_body).unwrap();
        assert_eq!(body, "新增与修复");
    }

    #[test]
    fn macos_bundle_is_installer_and_selects_universal_dmg() {
        #[cfg(target_os = "macos")]
        {
            assert_eq!(
                detect_edition_for(
                    Some(Path::new("/Applications/StepLens.app/Contents/MacOS/steplens-desktop")),
                    &[]
                ),
                Edition::Installer
            );
            assert_eq!(
                detect_edition_for(
                    Some(Path::new("/Users/a/Downloads/StepLens.app/Contents/MacOS/steplens-desktop")),
                    &[]
                ),
                Edition::Installer
            );
            // 开发构建（未打包为 .app）仍不是安装版。
            assert_eq!(
                detect_edition_for(
                    Some(Path::new("/Users/a/repo/target/release/steplens-desktop")),
                    &[]
                ),
                Edition::Portable
            );
        }
        let releases: Vec<GhRelease> = serde_json::from_str(
            r#"[{"tag_name":"v1.0.0-preview.19","assets":[
                {"name":"StepLens_1.0.0-preview.19_x64-setup.exe","browser_download_url":"https://github.com/x/setup.exe"},
                {"name":"StepLens_1.0.0-preview.19_x64-portable.exe","browser_download_url":"https://github.com/x/portable.exe"},
                {"name":"StepLens_1.0.0-preview.19_universal.dmg","browser_download_url":"https://github.com/x/StepLens_1.0.0-preview.19_universal.dmg"},
                {"name":"StepLens_1.0.0-preview.19_android.apk","browser_download_url":"https://github.com/x/a.apk"}
            ]}]"#,
        )
        .unwrap();
        let asset = pick_installer_asset_for(UpdatePlatform::Macos, &releases[0].assets, "1.0.0-preview.19").unwrap();
        assert_eq!(asset.name, "StepLens_1.0.0-preview.19_universal.dmg");
        let asset = pick_installer_asset_for(UpdatePlatform::Windows, &releases[0].assets, "1.0.0-preview.19").unwrap();
        assert_eq!(asset.name, "StepLens_1.0.0-preview.19_x64-setup.exe");
    }

    #[test]
    fn sha256_manifest_parsing_and_known_vector() {
        assert_eq!(
            sha256_hex(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        let manifest = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa  StepLens_1.0.0_x64-setup.exe
bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb *StepLens_1.0.0_x64-portable.exe
";
        assert_eq!(
            parse_sha256_manifest(manifest, "StepLens_1.0.0_x64-setup.exe").as_deref(),
            Some("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")
        );
        assert_eq!(
            parse_sha256_manifest(manifest, "StepLens_1.0.0_x64-portable.exe").as_deref(),
            Some("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb")
        );
        assert_eq!(parse_sha256_manifest(manifest, "missing.exe"), None);
        assert_eq!(
            checksum_manifest_url("https://github.com/o/r/releases/download/v1/file.exe").as_deref(),
            Some("https://github.com/o/r/releases/download/v1/SHA256SUMS.txt")
        );
    }

    #[test]
    fn portable_evaluate_update_selects_portable_asset_and_notes() {
        let releases: Vec<GhRelease> = serde_json::from_str(
            r#"[{"tag_name":"v1.0.0-beta.2","body":"便携版说明","assets":[
                {"name":"StepLens_1.0.0-beta.2_x64-setup.exe","browser_download_url":"https://github.com/x/setup.exe"},
                {"name":"StepLens_1.0.0-beta.2_x64-portable.exe","browser_download_url":"https://github.com/x/portable.exe"}
            ]}]"#,
        )
        .unwrap();
        let r = evaluate_update(
            Edition::Portable,
            UpdatePlatform::Windows,
            "1.0.0-beta.1",
            &releases,
        )
        .unwrap();
        assert_eq!(r.edition, Edition::Portable);
        assert_eq!(r.latest_version.as_deref(), Some("1.0.0-beta.2"));
        assert!(r.has_update);
        assert_eq!(
            r.download_name.as_deref(),
            Some("StepLens_1.0.0-beta.2_x64-portable.exe")
        );
        assert_eq!(
            r.download_url.as_deref(),
            Some("https://github.com/x/portable.exe")
        );
        assert_eq!(r.release_notes.as_deref(), Some("便携版说明"));
        assert!(r.message.is_none());
    }

    #[test]
    fn portable_update_without_portable_asset_reports_message() {
        let releases: Vec<GhRelease> = serde_json::from_str(
            r#"[{"tag_name":"v1.0.0-beta.2","assets":[
                {"name":"StepLens_1.0.0-beta.2_x64-setup.exe","browser_download_url":"https://github.com/x/setup.exe"}
            ]}]"#,
        )
        .unwrap();
        let r = evaluate_update(
            Edition::Portable,
            UpdatePlatform::Windows,
            "1.0.0-beta.1",
            &releases,
        )
        .unwrap();
        assert!(r.has_update);
        assert!(r.download_url.is_none());
        assert!(r.message.unwrap().contains("便携版"));
    }

    #[cfg(feature = "portable")]
    #[test]
    fn portable_feature_forces_portable_edition() {
        assert_eq!(detect_edition(), Edition::Portable);
    }
}
