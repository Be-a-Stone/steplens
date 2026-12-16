//! 屏幕操控工具（computer-use / Windows CLI）快速安装与自动配置。
//!
//! 安装到应用数据目录 `tools/` 下，写入 `tools.json` 记录可执行路径，并把
//! 路径写入用户环境变量（`STEPLENS_COMPUTER_USE_BIN` / `STEPLENS_WINDOWS_CLI_BIN`），
//! 同时把工具目录追加到用户 PATH。

use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use steplens_core::settings::NetworkSettings;

#[cfg(windows)]
use std::os::windows::process::CommandExt;
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ToolConfig {
    pub computer_use_bin: String,
    pub windows_cli_bin: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallProgress {
    pub tool: String,
    pub phase: String,
    pub message: String,
    pub percent: u8,
    pub done: bool,
    pub ok: Option<bool>,
    pub path: Option<String>,
    pub version: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallResult {
    pub tool: String,
    pub available: bool,
    pub path: Option<String>,
    pub version: Option<String>,
    pub message: String,
}

impl InstallProgress {
    fn step(tool: &str, phase: &str, percent: u8, message: impl Into<String>) -> Self {
        InstallProgress {
            tool: tool.to_string(),
            phase: phase.to_string(),
            message: message.into(),
            percent: percent.min(100),
            done: false,
            ok: None,
            path: None,
            version: None,
            error: None,
        }
    }
}

fn data_root() -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        if let Ok(appdata) = std::env::var("APPDATA") {
            return PathBuf::from(appdata).join("StepLens");
        }
    }
    if let Ok(home) = std::env::var("HOME") {
        return PathBuf::from(home).join("Library").join("Application Support").join("StepLens");
    }
    PathBuf::from(".").join("StepLens")
}

pub fn tools_dir() -> PathBuf {
    data_root().join("tools")
}

fn config_path() -> PathBuf {
    data_root().join("tools.json")
}

pub fn load_config() -> ToolConfig {
    fs::read_to_string(config_path())
        .ok()
        .and_then(|t| serde_json::from_str::<ToolConfig>(&t).ok())
        .unwrap_or_default()
}

fn save_config(cfg: &ToolConfig) -> Result<(), String> {
    let path = config_path();
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| format!("创建配置目录失败：{e}"))?;
    }
    let json = serde_json::to_string_pretty(cfg).map_err(|e| e.to_string())?;
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, json).map_err(|e| format!("写入工具配置失败：{e}"))?;
    fs::rename(&tmp, &path).map_err(|e| format!("保存工具配置失败：{e}"))?;
    Ok(())
}

/// 读取已配置的工具可执行文件路径（存在才返回）。
pub fn configured_bin(tool: &str) -> Option<PathBuf> {
    let cfg = load_config();
    let raw = match tool {
        "computer_use" => cfg.computer_use_bin,
        "windows_cli" => cfg.windows_cli_bin,
        _ => String::new(),
    };
    let raw = raw.trim();
    if raw.is_empty() {
        return None;
    }
    let p = PathBuf::from(raw);
    if p.is_file() {
        Some(p)
    } else {
        None
    }
}

fn unix_ms() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

fn temp_dir(tag: &str) -> PathBuf {
    std::env::temp_dir().join(format!("stepslens-{tag}-{}-{}", std::process::id(), unix_ms()))
}

fn hidden_command(program: impl AsRef<std::ffi::OsStr>) -> Command {
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

fn tail(s: &str, max: usize) -> String {
    let t = s.trim();
    let chars: Vec<char> = t.chars().collect();
    if chars.len() <= max {
        return t.to_string();
    }
    chars[chars.len() - max..].iter().collect()
}

fn find_in_path(names: &[&str]) -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path) {
        for name in names {
            let c = dir.join(name);
            if c.is_file() {
                return Some(c);
            }
        }
    }
    None
}

fn find_file_recursive(dir: &Path, file_name: &str) -> Option<PathBuf> {
    let entries = fs::read_dir(dir).ok()?;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_file() {
            if path.file_name().and_then(|s| s.to_str()).map(|s| s.eq_ignore_ascii_case(file_name)).unwrap_or(false) {
                return Some(path);
            }
        } else if path.is_dir() {
            if let Some(found) = find_file_recursive(&path, file_name) {
                return Some(found);
            }
        }
    }
    None
}

fn download_file(
    tool: &str,
    url: &str,
    dest: &Path,
    label: &str,
    start: u8,
    end: u8,
    emit: &dyn Fn(InstallProgress),
    network: &NetworkSettings,
) -> Result<(), String> {
    let agent = crate::network::agent_for_url(network, url)?;
    let resp = agent
        .get(url)
        .set("User-Agent", "StepLens-Installer")
        .timeout(Duration::from_secs(900))
        .call()
        .map_err(|e| format!("{label}失败：{e}"))?;
    let total: u64 = resp
        .header("Content-Length")
        .and_then(|s| s.parse::<u64>().ok())
        .unwrap_or(0);
    let mut reader = resp.into_reader();
    let mut file = fs::File::create(dest).map_err(|e| format!("创建临时文件失败：{e}"))?;
    let mut buf = [0u8; 64 * 1024];
    let mut downloaded: u64 = 0;
    let mut last_percent: i32 = -1;
    loop {
        let n = reader.read(&mut buf).map_err(|e| format!("{label}中断：{e}"))?;
        if n == 0 {
            break;
        }
        file.write_all(&buf[..n]).map_err(|e| format!("写入临时文件失败：{e}"))?;
        downloaded += n as u64;
        let frac = if total > 0 { (downloaded as f64 / total as f64).min(1.0) } else { 0.0 };
        let pct = start + ((end.saturating_sub(start)) as f64 * frac) as u8;
        if pct as i32 >= last_percent + 4 || last_percent < 0 {
            last_percent = pct as i32;
            let size_mb = total as f64 / 1024.0 / 1024.0;
            let msg = if total > 0 {
                format!("{label}：{:.1} / {:.1} MB", downloaded as f64 / 1024.0 / 1024.0, size_mb)
            } else {
                format!("{label}：{:.1} MB", downloaded as f64 / 1024.0 / 1024.0)
            };
            emit(InstallProgress::step(tool, "downloading", pct, msg));
        }
    }
    file.flush().map_err(|e| format!("写入临时文件失败：{e}"))?;
    emit(InstallProgress::step(tool, "downloading", end, format!("{label}完成（{:.1} MB）", downloaded as f64 / 1024.0 / 1024.0)));
    Ok(())
}

fn extract_zip(zip: &Path, dest: &Path) -> Result<(), String> {
    fs::create_dir_all(dest).map_err(|e| format!("创建解压目录失败：{e}"))?;
    // 优先使用 Windows 自带 bsdtar；失败再用 PowerShell Expand-Archive。
    let tar = std::env::var("SystemRoot")
        .map(|r| PathBuf::from(r).join("System32").join("tar.exe"))
        .ok()
        .filter(|p| p.is_file());
    let mut tried = Vec::new();
    if let Some(tar) = tar {
        let out = hidden_command(tar)
            .arg("-xf")
            .arg(zip)
            .arg("-C")
            .arg(dest)
            .output();
        match out {
            Ok(o) if o.status.success() => return Ok(()),
            Ok(o) => tried.push(format!("tar: {}", tail(&String::from_utf8_lossy(&o.stderr), 200))),
            Err(e) => tried.push(format!("tar: {e}")),
        }
    }
    let script = format!(
        "Expand-Archive -LiteralPath '{}' -DestinationPath '{}' -Force",
        zip.display().to_string().replace('\'', "''"),
        dest.display().to_string().replace('\'', "''")
    );
    let ps = hidden_command("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-Command", &script])
        .output();
    match ps {
        Ok(o) if o.status.success() => Ok(()),
        Ok(o) => {
            tried.push(format!("Expand-Archive: {}", tail(&String::from_utf8_lossy(&o.stderr), 200)));
            Err(format!("解压失败：{}", tried.join("；")))
        }
        Err(e) => {
            tried.push(format!("Expand-Archive: {e}"));
            Err(format!("解压失败：{}", tried.join("；")))
        }
    }
}

fn verify_and_version(tool: &str, exe: &Path) -> Result<Option<String>, String> {
    let args: &[&str] = if tool == "computer_use" { &["version"] } else { &["--version"] };
    let out = hidden_command(exe)
        .args(args)
        .output()
        .map_err(|e| format!("无法启动已安装的工具：{e}"))?;
    if !out.status.success() {
        return Err(format!(
            "工具自检失败（退出码 {:?}）：{}",
            out.status.code(),
            tail(&String::from_utf8_lossy(&out.stderr), 240)
        ));
    }
    let stdout = String::from_utf8_lossy(&out.stdout);
    if tool == "computer_use" {
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(stdout.trim()) {
            return Ok(v
                .get("data")
                .and_then(|d| d.get("version"))
                .and_then(|x| x.as_str())
                .map(|s| s.to_string()));
        }
    }
    Ok(stdout
        .lines()
        .map(|l| l.trim())
        .find(|l| !l.is_empty())
        .map(|l| l.chars().take(120).collect()))
}

fn configure_environment(tool: &str, exe: &Path) -> Result<(), String> {
    let env_name = if tool == "computer_use" {
        "STEPLENS_COMPUTER_USE_BIN"
    } else {
        "STEPLENS_WINDOWS_CLI_BIN"
    };
    let exe_str = exe.display().to_string();
    let dir = exe.parent().unwrap_or_else(|| Path::new("."));

    // 1) 写入应用自己的工具配置文件。
    let mut cfg = load_config();
    if tool == "computer_use" {
        cfg.computer_use_bin = exe_str.clone();
    } else {
        cfg.windows_cli_bin = exe_str.clone();
    }
    save_config(&cfg)?;

    // 2) 当前进程环境变量立即生效。
    std::env::set_var(env_name, &exe_str);

    #[cfg(target_os = "windows")]
    {
        // 3) 写入用户环境变量（HKCU\Environment）。
        let out = hidden_command("reg.exe")
            .args([
                "add",
                "HKCU\\Environment",
                "/v",
                env_name,
                "/t",
                "REG_SZ",
                "/d",
                &exe_str,
                "/f",
            ])
            .output()
            .map_err(|e| format!("写入用户环境变量失败：{e}"))?;
        if !out.status.success() {
            return Err(format!(
                "写入用户环境变量失败：{}",
                tail(&String::from_utf8_lossy(&out.stderr), 240)
            ));
        }
        // 4) 把工具目录追加到用户 PATH（已存在则跳过）。
        let dir_s = dir.display().to_string().replace('\'', "''");
        let script = format!(
            "$d='{dir_s}'; $p=[Environment]::GetEnvironmentVariable('Path','User'); if($null -eq $p){{$p=''}}; $parts=@($p -split ';' | Where-Object {{ $_ -ne '' }}); if(-not ($parts | Where-Object {{ $_.TrimEnd('\\').ToLower() -eq $d.TrimEnd('\\').ToLower() }})){{ [Environment]::SetEnvironmentVariable('Path', (($parts + $d) -join ';'), 'User') }}"
        );
        let out = hidden_command("powershell.exe")
            .args(["-NoProfile", "-NonInteractive", "-Command", &script])
            .output()
            .map_err(|e| format!("配置用户 PATH 失败：{e}"))?;
        if !out.status.success() {
            return Err(format!(
                "配置用户 PATH 失败：{}",
                tail(&String::from_utf8_lossy(&out.stderr), 240)
            ));
        }
    }
    Ok(())
}

/// 安装并配置指定工具：`computer_use` 或 `windows_cli`。
pub fn install_tool(
    tool: &str,
    emit: &dyn Fn(InstallProgress),
    network: &NetworkSettings,
) -> Result<InstallResult, String> {
    match tool {
        "computer_use" => install_computer_use(emit, network),
        "windows_cli" => install_windows_cli(emit, network),
        _ => Err(format!("未知的屏幕操控工具：{tool}")),
    }
}

fn install_computer_use(
    emit: &dyn Fn(InstallProgress),
    network: &NetworkSettings,
) -> Result<InstallResult, String> {
    let tool = "computer_use";
    emit(InstallProgress::step(tool, "checking", 5, "正在检查 computer-use 安装源（npm / registry）…"));
    let final_dir = tools_dir().join("agent-desktop");
    fs::create_dir_all(&final_dir).map_err(|e| format!("创建安装目录失败：{e}"))?;
    let final_exe = final_dir.join("agent-desktop.exe");
    let tmp = temp_dir("agent-desktop");
    fs::create_dir_all(&tmp).map_err(|e| format!("创建临时目录失败：{e}"))?;

    let install_result = (|| -> Result<PathBuf, String> {
        let npm = find_in_path(&["npm.cmd", "npm.exe", "npm"]);
        if let Some(npm) = npm {
            let prefix = tmp.display().to_string();
            emit(InstallProgress::step(
                tool,
                "downloading",
                20,
                format!("正在通过 npm 安装 agent-desktop（{}）…", npm.display()),
            ));
            let out = hidden_command("cmd.exe")
                .args([
                    "/C",
                    "npm",
                    "install",
                    "--prefix",
                    &prefix,
                    "agent-desktop@latest",
                    "--no-audit",
                    "--no-fund",
                    "--ignore-scripts",
                ])
                .output()
                .map_err(|e| format!("无法启动 npm：{e}"))?;
            if out.status.success() {
                emit(InstallProgress::step(tool, "downloading", 65, "npm 包安装完成，正在查找 Windows 可执行文件…"));
                let arch = if cfg!(target_arch = "aarch64") { "arm64" } else { "x64" };
                let bin_name = format!("agent-desktop-win32-{arch}.exe");
                if let Some(found) = find_file_recursive(&tmp.join("node_modules"), &bin_name) {
                    return Ok(found);
                }
                return Err(format!("npm 安装完成但未找到 {bin_name}"));
            }
            let msg = format!(
                "{}\n{}",
                String::from_utf8_lossy(&out.stdout),
                String::from_utf8_lossy(&out.stderr)
            );
            emit(InstallProgress::step(
                tool,
                "downloading",
                25,
                format!("npm 安装失败，尝试直接从 npm registry 下载：{}", tail(&msg, 160)),
            ));
        } else {
            emit(InstallProgress::step(
                tool,
                "downloading",
                15,
                "未检测到 npm，正在从 npm registry 直接下载 agent-desktop…",
            ));
        }

        // 兜底：直接从 npm registry 下载 tarball 并用系统 tar 解压。
        let meta_url = "https://registry.npmjs.org/agent-desktop/latest";
        let meta_agent = crate::network::agent_for_url(network, meta_url)?;
        let meta_text = meta_agent
            .get(meta_url)
            .set("User-Agent", "StepLens-Installer")
            .timeout(Duration::from_secs(20))
            .call()
            .map_err(|e| format!("获取 agent-desktop 版本信息失败：{e}"))?
            .into_string()
            .map_err(|e| format!("读取 agent-desktop 版本信息失败：{e}"))?;
        let meta: serde_json::Value = serde_json::from_str(&meta_text)
            .map_err(|e| format!("解析 agent-desktop 版本信息失败：{e}"))?;
        let tarball = meta
            .get("dist")
            .and_then(|d| d.get("tarball"))
            .and_then(|v| v.as_str())
            .ok_or_else(|| "agent-desktop registry 未返回下载地址".to_string())?
            .to_string();
        let tgz = tmp.join("agent-desktop.tgz");
        download_file(tool, &tarball, &tgz, "下载 agent-desktop 安装包", 25, 65, emit, network)?;
        emit(InstallProgress::step(tool, "extracting", 70, "正在解压 agent-desktop…"));
        let extract_dir = tmp.join("extract");
        fs::create_dir_all(&extract_dir).map_err(|e| format!("创建解压目录失败：{e}"))?;
        let tar_bin = std::env::var("SystemRoot")
            .map(|r| PathBuf::from(r).join("System32").join("tar.exe"))
            .ok()
            .filter(|p| p.is_file())
            .unwrap_or_else(|| PathBuf::from("tar.exe"));
        let out = hidden_command(tar_bin)
            .arg("-xzf")
            .arg(&tgz)
            .arg("-C")
            .arg(&extract_dir)
            .output()
            .map_err(|e| format!("无法启动 tar 解压 agent-desktop：{e}"))?;
        if !out.status.success() {
            return Err(format!("解压 agent-desktop 失败：{}", tail(&String::from_utf8_lossy(&out.stderr), 240)));
        }
        let arch = if cfg!(target_arch = "aarch64") { "arm64" } else { "x64" };
        let bin_name = format!("agent-desktop-win32-{arch}.exe");
        find_file_recursive(&extract_dir, &bin_name)
            .ok_or_else(|| format!("解压后未找到 {bin_name}"))
    })();

    let installed = match install_result {
        Ok(p) => p,
        Err(e) => {
            let _ = fs::remove_dir_all(&tmp);
            return Err(e);
        }
    };
    emit(InstallProgress::step(tool, "installing", 75, "正在安装 agent-desktop.exe 到应用工具目录…"));
    fs::copy(&installed, &final_exe).map_err(|e| format!("复制 agent-desktop 失败：{e}"))?;
    let _ = fs::remove_dir_all(&tmp);

    emit(InstallProgress::step(tool, "verifying", 85, "正在验证 agent-desktop 可执行性…"));
    let version = verify_and_version(tool, &final_exe)?;

    emit(InstallProgress::step(tool, "configuring", 93, "正在写入可执行路径与环境变量…"));
    configure_environment(tool, &final_exe)?;

    let msg = format!(
        "computer-use 安装完成并已自动配置（版本 {}）",
        version.clone().unwrap_or_else(|| "未知".into())
    );
    Ok(InstallResult {
        tool: tool.to_string(),
        available: true,
        path: Some(final_exe.display().to_string()),
        version,
        message: msg,
    })
}

fn dotnet_has_sdk(dotnet: &Path) -> bool {
    match hidden_command(dotnet).args(["--list-sdks"]).output() {
        Ok(o) if o.status.success() => {
            let s = String::from_utf8_lossy(&o.stdout);
            s.lines().any(|l| l.trim_start().starts_with("10."))
        }
        _ => false,
    }
}

fn install_windows_cli(
    emit: &dyn Fn(InstallProgress),
    network: &NetworkSettings,
) -> Result<InstallResult, String> {
    let tool = "windows_cli";
    emit(InstallProgress::step(tool, "checking", 5, "正在检查 Windows CLI（wincli）安装源…"));
    let final_dir = tools_dir().join("wincli");
    fs::create_dir_all(&final_dir).map_err(|e| format!("创建安装目录失败：{e}"))?;
    let final_exe = final_dir.join("wincli.exe");
    let tmp = temp_dir("wincli");
    fs::create_dir_all(&tmp).map_err(|e| format!("创建临时目录失败：{e}"))?;

    let build = (|| -> Result<(), String> {
        // 测试/离线镜像覆盖：直接提供包含 wincli.exe 的 zip。
        if let Ok(archive) = std::env::var("STEPLENS_WINCLI_BIN_ARCHIVE_URL") {
            let archive = archive.trim().to_string();
            if !archive.is_empty() {
                let zip = tmp.join("wincli-bin.zip");
                download_file(tool, &archive, &zip, "下载 Windows CLI 安装包", 15, 70, emit, network)?;
                emit(InstallProgress::step(tool, "extracting", 75, "正在解压 Windows CLI 安装包…"));
                let extract_dir = tmp.join("bin-extract");
                extract_zip(&zip, &extract_dir)?;
                let found = find_file_recursive(&extract_dir, "wincli.exe")
                    .ok_or_else(|| "安装包中未找到 wincli.exe".to_string())?;
                let parent = found.parent().unwrap_or(&extract_dir);
                for entry in fs::read_dir(parent).map_err(|e| e.to_string())?.flatten() {
                    let p = entry.path();
                    if p.is_file() {
                        fs::copy(&p, final_dir.join(entry.file_name())).map_err(|e| format!("复制 Windows CLI 文件失败：{e}"))?;
                    }
                }
                return Ok(());
            }
        }

        // 官方发布包不包含 wincli，需要安装 .NET SDK 并从源码构建 CLI。
        emit(InstallProgress::step(tool, "checking", 10, "正在获取 Windows CLI 最新版本…"));
        let release_url = "https://api.github.com/repos/sbroenne/mcp-windows/releases/latest";
        let release_agent = crate::network::agent_for_url(network, release_url)?;
        let release_text = release_agent
            .get(release_url)
            .set("User-Agent", "StepLens-Installer")
            .set("Accept", "application/vnd.github+json")
            .timeout(Duration::from_secs(20))
            .call()
            .map_err(|e| format!("获取 wincli 版本信息失败：{e}"))?
            .into_string()
            .map_err(|e| format!("读取 wincli 版本信息失败：{e}"))?;
        let release: serde_json::Value = serde_json::from_str(&release_text)
            .map_err(|e| format!("解析 wincli 版本信息失败：{e}"))?;
        let tag = release
            .get("tag_name")
            .and_then(|v| v.as_str())
            .ok_or_else(|| "wincli Release 缺少 tag".to_string())?
            .to_string();
        let source_url = format!("https://github.com/sbroenne/mcp-windows/archive/refs/tags/{tag}.zip");
        let source_zip = tmp.join("source.zip");
        download_file(tool, &source_url, &source_zip, "下载 wincli 源码包", 15, 40, emit, network)?;

        emit(InstallProgress::step(tool, "extracting", 43, "正在解压 wincli 源码…"));
        let source_dir = tmp.join("source");
        extract_zip(&source_zip, &source_dir)?;
        let csproj = find_file_recursive(&source_dir, "Sbroenne.WindowsMcp.Cli.csproj")
            .ok_or_else(|| "源码包中未找到 Sbroenne.WindowsMcp.Cli.csproj".to_string())?;

        // 寻找可用的 .NET 10 SDK；没有则下载安装到应用工具目录。
        let existing_sdk = find_in_path(&["dotnet.exe", "dotnet"])
            .or_else(|| {
                let p = PathBuf::from(r"C:\Program Files\dotnet\dotnet.exe");
                p.is_file().then_some(p)
            })
            .filter(|p| dotnet_has_sdk(p));
        let dotnet = if let Some(d) = existing_sdk {
            emit(InstallProgress::step(tool, "checking", 48, format!("已找到 .NET SDK：{}", d.display())));
            d
        } else {
            emit(InstallProgress::step(
                tool,
                "downloading",
                50,
                "未找到 .NET 10 SDK，正在下载 .NET SDK 安装脚本…",
            ));
            let script = tmp.join("dotnet-install.ps1");
            download_file(
                tool,
                "https://dot.net/v1/dotnet-install.ps1",
                &script,
                "下载 .NET SDK 安装脚本",
                50,
                55,
                emit,
                network,
            )?;
            let dotnet_dir = tools_dir().join("dotnet");
            fs::create_dir_all(&dotnet_dir).map_err(|e| format!("创建 .NET 目录失败：{e}"))?;
            emit(InstallProgress::step(
                tool,
                "downloading",
                56,
                "正在下载并安装 .NET 10 SDK（首次安装体积较大，请稍候）…",
            ));
            let out = hidden_command("powershell.exe")
                .args([
                    "-NoProfile",
                    "-ExecutionPolicy",
                    "Bypass",
                    "-File",
                    &script.display().to_string(),
                    "-Channel",
                    "10.0",
                    "-InstallDir",
                    &dotnet_dir.display().to_string(),
                    "-NoPath",
                ])
                .output()
                .map_err(|e| format!("启动 .NET SDK 安装失败：{e}"))?;
            if !out.status.success() {
                return Err(format!(
                    ".NET SDK 安装失败：{}",
                    tail(
                        &format!(
                            "{}\n{}",
                            String::from_utf8_lossy(&out.stdout),
                            String::from_utf8_lossy(&out.stderr)
                        ),
                        300
                    )
                ));
            }
            let d = dotnet_dir.join("dotnet.exe");
            if !d.is_file() {
                return Err(" .NET SDK 安装完成但未找到 dotnet.exe".into());
            }
            d
        };

        emit(InstallProgress::step(tool, "building", 65, "正在编译 wincli（dotnet publish，首次可能需要几分钟）…"));
        let out = hidden_command(&dotnet)
            .env("DOTNET_CLI_TELEMETRY_OPTOUT", "1")
            .env("DOTNET_NOLOGO", "1")
            .env("DOTNET_SKIP_FIRST_TIME_EXPERIENCE", "1")
            .args([
                "publish",
                &csproj.display().to_string(),
                "-c",
                "Release",
                "-r",
                if cfg!(target_arch = "aarch64") { "win-arm64" } else { "win-x64" },
                "--self-contained",
                "true",
                "-o",
                &final_dir.display().to_string(),
                "-p:PublishReadyToRun=false",
            ])
            .output()
            .map_err(|e| format!("启动 dotnet publish 失败：{e}"))?;
        if !out.status.success() || !final_exe.is_file() {
            return Err(format!(
                "wincli 编译失败：{}",
                tail(
                    &format!(
                        "{}\n{}",
                        String::from_utf8_lossy(&out.stdout),
                        String::from_utf8_lossy(&out.stderr)
                    ),
                    320
                )
            ));
        }
        Ok(())
    })();

    if let Err(e) = build {
        let _ = fs::remove_dir_all(&tmp);
        return Err(e);
    }
    let _ = fs::remove_dir_all(&tmp);

    emit(InstallProgress::step(tool, "verifying", 88, "正在验证 wincli 可执行性…"));
    let version = verify_and_version(tool, &final_exe)?;
    emit(InstallProgress::step(tool, "configuring", 94, "正在写入可执行路径与环境变量…"));
    configure_environment(tool, &final_exe)?;
    let msg = format!(
        "Windows CLI（wincli）安装完成并已自动配置（版本 {}）",
        version.clone().unwrap_or_else(|| "未知".into())
    );
    Ok(InstallResult {
        tool: tool.to_string(),
        available: true,
        path: Some(final_exe.display().to_string()),
        version,
        message: msg,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn config_roundtrip_and_lookup() {
        let tmp = temp_dir("cfg-test");
        fs::create_dir_all(&tmp).unwrap();
        let exe = tmp.join("fake.exe");
        fs::write(&exe, b"x").unwrap();
        assert!(exe.is_file());
        // 仅验证路径配置结构序列化与查找逻辑，不触碰真实用户配置。
        let cfg = ToolConfig {
            computer_use_bin: exe.display().to_string(),
            windows_cli_bin: String::new(),
        };
        let json = serde_json::to_string(&cfg).unwrap();
        let back: ToolConfig = serde_json::from_str(&json).unwrap();
        assert_eq!(back.computer_use_bin, cfg.computer_use_bin);
        assert!(Path::new(&back.computer_use_bin).is_file());
        let _ = fs::remove_dir_all(&tmp);
    }
}
