//! 项目级 Git 管理：仅操作 `<数据目录>/projects/<项目 id>` 内的仓库。
//!
//! 设计取舍：
//! - 调用系统 `git`（不引第三方 git 库），Git 未安装时返回可读错误；
//! - 只做本地仓库状态、初始化、暂存/取消暂存与提交，不自动配置远程、不推送；
//! - 所有命令都通过 `-C`/current_dir 限定在项目目录，并校验相对路径防止越界。

use std::ffi::OsString;
use std::path::{Component, Path, PathBuf};
use std::process::{Command, Output};

use serde::Serialize;
use steplens_core::ProjectStore;
use tauri::State;

use crate::state::AppState;

type R<T> = Result<T, String>;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitChange {
    /// 相对项目目录的路径。
    pub path: String,
    /// porcelain 第一列（暂存区状态），例如 `M`、`A`、`?`。
    pub index_status: String,
    /// porcelain 第二列（工作区状态）。
    pub worktree_status: String,
    pub staged: bool,
    pub unstaged: bool,
    pub untracked: bool,
    pub conflicted: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitStatus {
    pub is_repo: bool,
    pub branch: Option<String>,
    pub changes: Vec<GitChange>,
    pub has_commits: bool,
    pub ahead: u32,
    pub behind: u32,
    pub repo_path: Option<String>,
}

impl GitStatus {
    fn not_repo() -> Self {
        GitStatus {
            is_repo: false,
            branch: None,
            changes: Vec::new(),
            has_commits: false,
            ahead: 0,
            behind: 0,
            repo_path: None,
        }
    }
}

fn project_dir(store: &ProjectStore, project_id: &str) -> R<PathBuf> {
    let dir = store
        .project_dir(project_id)
        .map_err(|e| e.to_string())?;
    if !dir.is_dir() {
        return Err("项目目录不存在".into());
    }
    Ok(dir)
}

fn run_git(dir: &Path, args: &[OsString]) -> R<Output> {
    Command::new("git")
        .current_dir(dir)
        .args(args)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("LC_ALL", "C")
        .output()
        .map_err(|e| format!("无法执行 git：{e}。请确认已安装 Git 并加入 PATH。"))
}

fn strs(args: &[&str]) -> Vec<OsString> {
    args.iter().map(OsString::from).collect()
}

fn git_result(out: Output) -> R<String> {
    if out.status.success() {
        return Ok(String::from_utf8_lossy(&out.stdout).to_string());
    }
    let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
    let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
    let msg = if !stderr.is_empty() {
        stderr
    } else if !stdout.is_empty() {
        stdout
    } else {
        "git 命令执行失败".to_string()
    };
    Err(msg)
}

fn git_ok(dir: &Path, args: &[&str]) -> R<String> {
    git_result(run_git(dir, &strs(args))?)
}

fn git_stdout_opt(dir: &Path, args: &[&str]) -> Option<String> {
    run_git(dir, &strs(args))
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
}

fn has_head(dir: &Path) -> bool {
    git_stdout_opt(dir, &["rev-parse", "--verify", "HEAD"]).is_some()
}

/// 解析 `git status --porcelain=v1 -z` 输出。
fn parse_status_output(text: &str) -> Vec<GitChange> {
    let mut changes = Vec::new();
    let mut entries = text.split('\0');
    while let Some(entry) = entries.next() {
        if entry.len() < 4 {
            continue;
        }
        let bytes = entry.as_bytes();
        let x = bytes[0] as char;
        let y = bytes[1] as char;
        // 重命名/复制在 -z 模式下会在下一个 NUL 字段附带原路径。
        if matches!(x, 'R' | 'C') || matches!(y, 'R' | 'C') {
            let _orig = entries.next();
        }
        let path = entry[3..].trim().to_string();
        if path.is_empty() {
            continue;
        }
        let untracked = x == '?' && y == '?';
        let conflicted = matches!(
            (x, y),
            ('D', 'D') | ('A', 'U') | ('U', 'D') | ('U', 'A') | ('D', 'U') | ('A', 'A') | ('U', 'U')
        );
        let staged = !untracked && !conflicted && x != ' ' && x != '?';
        let unstaged = !untracked && !conflicted && y != ' ';
        changes.push(GitChange {
            path,
            index_status: x.to_string(),
            worktree_status: y.to_string(),
            staged,
            unstaged,
            untracked,
            conflicted,
        });
    }
    changes.sort_by(|a, b| a.path.cmp(&b.path));
    changes
}

fn ahead_behind(dir: &Path) -> (u32, u32) {
    let Some(text) = git_stdout_opt(dir, &["rev-list", "--left-right", "--count", "@{upstream}...HEAD"]) else {
        return (0, 0);
    };
    let mut parts = text.split_whitespace();
    let behind = parts.next().and_then(|s| s.parse::<u32>().ok()).unwrap_or(0);
    let ahead = parts.next().and_then(|s| s.parse::<u32>().ok()).unwrap_or(0);
    (ahead, behind)
}

fn status_inner(dir: &Path) -> R<GitStatus> {
    if !dir.join(".git").exists() {
        return Ok(GitStatus::not_repo());
    }
    let branch = git_stdout_opt(dir, &["branch", "--show-current"])
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let has_commits = has_head(dir);
    let (ahead, behind) = ahead_behind(dir);
    let status_text = git_ok(
        dir,
        &[
            "-c",
            "core.quotepath=false",
            "status",
            "--porcelain=v1",
            "-z",
            "--untracked-files=all",
        ],
    )?;
    Ok(GitStatus {
        is_repo: true,
        branch,
        changes: parse_status_output(&status_text),
        has_commits,
        ahead,
        behind,
        repo_path: Some(dir.display().to_string()),
    })
}

/// 校验前端传入的相对路径，拒绝绝对路径与 `..`。
fn validate_paths(paths: &[String]) -> R<Vec<String>> {
    let mut out = Vec::new();
    for raw in paths {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        let p = Path::new(trimmed);
        if p.is_absolute()
            || p.components().any(|c| {
                matches!(
                    c,
                    Component::ParentDir | Component::RootDir | Component::Prefix(_)
                )
            })
        {
            return Err(format!("非法文件路径：{raw}"));
        }
        out.push(trimmed.to_string());
    }
    if out.is_empty() {
        return Err("没有指定要操作的文件".into());
    }
    Ok(out)
}

fn run_git_with_paths(dir: &Path, before_paths: &[&str], paths: &[String]) -> R<String> {
    let mut args: Vec<OsString> = strs(before_paths);
    args.push(OsString::from("--"));
    args.extend(paths.iter().map(OsString::from));
    git_result(run_git(dir, &args)?)
}

#[tauri::command]
pub fn git_status(state: State<AppState>, project_id: String) -> R<GitStatus> {
    let dir = project_dir(&state.store, &project_id)?;
    status_inner(&dir)
}

#[tauri::command]
pub fn git_init(state: State<AppState>, project_id: String) -> R<GitStatus> {
    let dir = project_dir(&state.store, &project_id)?;
    if dir.join(".git").exists() {
        return status_inner(&dir);
    }
    let out = run_git(&dir, &strs(&["init", "-b", "main"]))?;
    if !out.status.success() {
        // 旧版 Git 不支持 `-b`，退回默认分支初始化。
        git_ok(&dir, &["init"])?;
    }
    status_inner(&dir)
}

#[tauri::command]
pub fn git_stage(state: State<AppState>, project_id: String, paths: Vec<String>) -> R<GitStatus> {
    let dir = project_dir(&state.store, &project_id)?;
    if !dir.join(".git").exists() {
        return Err("当前项目尚未初始化 Git 仓库".into());
    }
    let paths = validate_paths(&paths)?;
    run_git_with_paths(&dir, &["-c", "core.quotepath=false", "add"], &paths)?;
    status_inner(&dir)
}

#[tauri::command]
pub fn git_unstage(state: State<AppState>, project_id: String, paths: Vec<String>) -> R<GitStatus> {
    let dir = project_dir(&state.store, &project_id)?;
    if !dir.join(".git").exists() {
        return Err("当前项目尚未初始化 Git 仓库".into());
    }
    let paths = validate_paths(&paths)?;
    if has_head(&dir) {
        run_git_with_paths(&dir, &["reset", "-q", "HEAD"], &paths)?;
    } else {
        run_git_with_paths(
            &dir,
            &["rm", "-q", "--cached", "--ignore-unmatch"],
            &paths,
        )?;
    }
    status_inner(&dir)
}

#[tauri::command]
pub fn git_commit(state: State<AppState>, project_id: String, message: String) -> R<GitStatus> {
    let dir = project_dir(&state.store, &project_id)?;
    if !dir.join(".git").exists() {
        return Err("当前项目尚未初始化 Git 仓库".into());
    }
    let message = message.trim();
    if message.is_empty() {
        return Err("提交信息不能为空".into());
    }
    let staged_check = run_git(&dir, &strs(&["diff", "--cached", "--quiet"]))?;
    if staged_check.status.success() {
        return Err("没有暂存的更改，请先暂存要提交的文件".into());
    }
    git_ok(&dir, &["commit", "-m", message])?;
    status_inner(&dir)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_porcelain_v1_z_output() {
        let out = " M src/文档.md\0A  shots/a.png\0?? notes.txt\0R  new.md\0old.md\0";
        let changes = parse_status_output(out);
        assert_eq!(changes.len(), 4);
        let modified = changes.iter().find(|c| c.path == "src/文档.md").unwrap();
        assert!(!modified.staged && modified.unstaged && !modified.untracked);
        let added = changes.iter().find(|c| c.path == "shots/a.png").unwrap();
        assert!(added.staged && !added.unstaged);
        let untracked = changes.iter().find(|c| c.path == "notes.txt").unwrap();
        assert!(untracked.untracked && !untracked.staged && !untracked.unstaged);
        let renamed = changes.iter().find(|c| c.path == "new.md").unwrap();
        assert!(renamed.staged);
    }

    #[test]
    fn rejects_parent_and_absolute_paths() {
        assert!(validate_paths(&["../secret".into()]).is_err());
        assert!(validate_paths(&["/etc/passwd".into()]).is_err());
        assert!(validate_paths(&["document.json".into(), "shots/a.png".into()]).is_ok());
    }
}
