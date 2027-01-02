//! 可配置数据目录：校验、切换与数据迁移。
//!
//! Windows 安装版默认数据根目录为可执行文件所在安装目录下的 `StepLensData/`
//! （macOS 为 `~/Library/Application Support/StepLens`），便携版默认为 exe 同级 `StepLensData/`。
//! 用户可在设置中选择其他数据目录；位置指针文件 `data-location.json` 始终保存
//! 在默认根目录中，启动时据此解析实际数据目录。
//!
//! 迁移策略：复制现有数据到新目录并校验，成功后写入指针；旧目录数据保留不动，
//! 由用户在确认新目录正常后自行清理，避免任何数据丢失。

use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};

/// 需要随数据目录迁移的条目（WebView 缓存运行中被占用且可重建，不迁移）。
pub(crate) const MIGRATABLE_ITEMS: [&str; 5] =
    ["projects", "settings.json", "plugins.json", "tools", "tools.json"];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DataDirValidation {
    pub path: String,
    pub valid: bool,
    pub exists: bool,
    pub writable: bool,
    pub same_as_current: bool,
    pub same_as_default: bool,
    pub has_existing_data: bool,
    pub non_empty: bool,
    pub warnings: Vec<String>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DataDirChangeResult {
    pub new_data_dir: String,
    pub migrated: Vec<String>,
    pub skipped_webview: bool,
    pub old_data_kept: bool,
    pub message: String,
}

fn same_path(a: &Path, b: &Path) -> bool {
    let ca = fs::canonicalize(a).unwrap_or_else(|_| a.to_path_buf());
    let cb = fs::canonicalize(b).unwrap_or_else(|_| b.to_path_buf());
    #[cfg(target_os = "windows")]
    {
        return ca
            .to_string_lossy()
            .trim_end_matches(['\\', '/'])
            .eq_ignore_ascii_case(cb.to_string_lossy().trim_end_matches(['\\', '/']));
    }
    #[cfg(not(target_os = "windows"))]
    {
        ca == cb
    }
}

fn has_existing_stepslens_data(path: &Path) -> bool {
    MIGRATABLE_ITEMS
        .iter()
        .chain(["webview"].iter())
        .any(|name| path.join(name).exists())
}

fn dir_is_non_empty(path: &Path) -> bool {
    fs::read_dir(path)
        .map(|mut it| it.next().is_some())
        .unwrap_or(false)
}

fn probe_writable(path: &Path) -> bool {
    let probe = path.join(format!(
        ".steplens-write-test-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0)
    ));
    match fs::write(&probe, b"ok") {
        Ok(()) => {
            let _ = fs::remove_file(&probe);
            true
        }
        Err(_) => false,
    }
}

/// 校验目标数据目录：必须已存在、为目录、可写，不能是当前目录或其父子目录。
pub(crate) fn validate_target(
    current_base: &Path,
    default_base: &Path,
    raw_path: &str,
) -> DataDirValidation {
    let raw = raw_path.trim();
    let mut result = DataDirValidation {
        path: raw.to_string(),
        valid: false,
        exists: false,
        writable: false,
        same_as_current: false,
        same_as_default: false,
        has_existing_data: false,
        non_empty: false,
        warnings: Vec::new(),
        message: String::new(),
    };
    if raw.is_empty() {
        result.message = "请选择数据存放目录".into();
        return result;
    }
    let path = PathBuf::from(raw);
    if !path.is_absolute() {
        result.message = "请选择绝对路径的数据目录".into();
        return result;
    }
    result.same_as_current = same_path(&path, current_base);
    result.same_as_default = same_path(&path, default_base);

    if !path.exists() {
        result.message = "目录不存在，请先创建或选择已有文件夹".into();
        return result;
    }
    if !path.is_dir() {
        result.message = "所选路径不是文件夹".into();
        return result;
    }
    result.exists = true;
    result.writable = probe_writable(&path);
    if !result.writable {
        result.message = "目录不可写，请检查权限或选择其他位置".into();
        return result;
    }
    if result.same_as_current {
        result.message = "该目录已是当前数据目录".into();
        return result;
    }

    let canon_target = fs::canonicalize(&path).unwrap_or_else(|_| path.clone());
    let canon_current = fs::canonicalize(current_base).unwrap_or_else(|_| current_base.to_path_buf());
    if canon_target.starts_with(&canon_current) {
        result.message = "新目录不能位于当前数据目录内部".into();
        return result;
    }
    if canon_current.starts_with(&canon_target) {
        result.message = "新目录不能包含当前数据目录".into();
        return result;
    }

    result.non_empty = dir_is_non_empty(&path);
    result.has_existing_data = has_existing_stepslens_data(&path);
    if result.has_existing_data {
        result
            .warnings
            .push("目标目录已包含 StepLens 数据，切换后将直接读取该目录中的数据。".into());
    } else if result.non_empty {
        result
            .warnings
            .push("目标目录不是空文件夹，StepLens 将在其中创建 projects/、settings.json、plugins.json（Windows 同时创建 webview/）。".into());
    }
    if result.same_as_default {
        result.warnings.push("这是当前运行形态的默认数据目录。".into());
    }
    result.valid = true;
    result.message = if result.has_existing_data {
        "目录可用，但已包含 StepLens 数据".into()
    } else {
        "目录可用".into()
    };
    result
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> Result<(), String> {
    fs::create_dir_all(dst).map_err(|e| format!("创建目录 {} 失败：{e}", dst.display()))?;
    let entries =
        fs::read_dir(src).map_err(|e| format!("读取目录 {} 失败：{e}", src.display()))?;
    for entry in entries {
        let entry = entry.map_err(|e| format!("读取目录项失败：{e}"))?;
        let from = entry.path();
        let to = dst.join(entry.file_name());
        let ft = entry
            .file_type()
            .map_err(|e| format!("读取文件类型失败：{e}"))?;
        if ft.is_dir() {
            copy_dir_recursive(&from, &to)?;
        } else if ft.is_file() {
            fs::copy(&from, &to).map_err(|e| {
                format!("复制文件 {} 失败：{e}", from.display())
            })?;
        }
    }
    Ok(())
}

fn copy_item(src_base: &Path, dst_base: &Path, name: &str) -> Result<bool, String> {
    let src = src_base.join(name);
    if !src.exists() {
        return Ok(false);
    }
    let dst = dst_base.join(name);
    if dst.exists() {
        return Err(format!("目标位置已存在 {name}，无法覆盖"));
    }
    if src.is_dir() {
        copy_dir_recursive(&src, &dst)?;
    } else {
        fs::copy(&src, &dst)
            .map_err(|e| format!("复制 {} 失败：{e}", src.display()))?;
    }
    Ok(true)
}

/// 升级兼容：把旧版 Windows 默认数据目录（`%APPDATA%\StepLens`）中可迁移的数据
/// 复制到新的默认数据目录（安装目录下的 `StepLensData/`）。旧目录数据保留不动；
/// 失败时回滚本次复制内容。
#[cfg(target_os = "windows")]
pub(crate) fn copy_legacy_default_data(legacy: &Path, target: &Path) -> Result<Vec<String>, String> {
    fs::create_dir_all(target)
        .map_err(|e| format!("创建默认数据目录 {} 失败：{e}", target.display()))?;
    let mut copied = Vec::new();
    for name in MIGRATABLE_ITEMS {
        match copy_item(legacy, target, name) {
            Ok(true) => copied.push(name.to_string()),
            Ok(false) => {}
            Err(e) => {
                rollback_copied(target, &copied);
                return Err(e);
            }
        }
    }
    let _ = fs::create_dir_all(target.join("webview"));
    Ok(copied)
}

fn rollback_copied(target: &Path, copied: &[String]) {
    for name in copied {
        let p = target.join(name);
        if p.is_dir() {
            let _ = fs::remove_dir_all(&p);
        } else {
            let _ = fs::remove_file(&p);
        }
    }
}

/// 应用数据目录变更。
///
/// `write_pointer` 由调用方传入：目标为默认目录时写入 `None`（移除指针），否则写入
/// `Some(target)`。迁移失败或写入指针失败时回滚本次复制到目标目录的内容。
pub(crate) fn apply_change<F>(
    current_base: &Path,
    default_base: &Path,
    raw_path: &str,
    migrate: bool,
    write_pointer: F,
) -> Result<DataDirChangeResult, String>
where
    F: FnOnce(Option<&Path>) -> Result<(), String>,
{
    let target_raw = raw_path.trim();
    let validation = validate_target(current_base, default_base, target_raw);
    if !validation.valid {
        return Err(validation.message);
    }
    let target = PathBuf::from(target_raw);
    let target_is_default = validation.same_as_default;

    let current_has_data = MIGRATABLE_ITEMS
        .iter()
        .any(|name| current_base.join(name).exists());
    let skipped_webview = current_base.join("webview").exists();

    let mut migrated = Vec::new();
    if migrate {
        if validation.has_existing_data {
            return Err(
                "目标目录已包含 StepLens 数据，无法覆盖迁移；请选择空目录，或取消「同时迁移现有数据」后切换。"
                    .into(),
            );
        }
        for name in MIGRATABLE_ITEMS {
            match copy_item(current_base, &target, name) {
                Ok(true) => migrated.push(name.to_string()),
                Ok(false) => {}
                Err(e) => {
                    rollback_copied(&target, &migrated);
                    return Err(format!("迁移失败：{e}；已回滚本次复制的内容"));
                }
            }
        }
        // 迁移后校验每个条目确实存在于目标目录。
        for name in &migrated {
            if !target.join(name).exists() {
                rollback_copied(&target, &migrated);
                return Err(format!("迁移校验失败：目标目录缺少 {name}；已回滚"));
            }
        }
    }

    // 预处理 WebView 目录，确保重启后 WebView 数据落在新目录下（仅 Windows 使用该目录；
    // macOS 的 WKWebView 数据由系统 WebKit 管理，不随数据目录迁移）。
    #[cfg(target_os = "windows")]
    {
        let webview_dir = target.join("webview");
        if let Err(e) = fs::create_dir_all(&webview_dir) {
            rollback_copied(&target, &migrated);
            return Err(format!("创建 WebView 数据目录失败：{e}"));
        }
    }

    let pointer_result = if target_is_default {
        write_pointer(None)
    } else {
        write_pointer(Some(&target))
    };
    if let Err(e) = pointer_result {
        rollback_copied(&target, &migrated);
        return Err(format!("写入数据目录配置失败：{e}"));
    }

    let message = if target_is_default {
        if migrate {
            format!(
                "已恢复默认数据目录并迁移 {} 项数据；旧目录数据已保留。请重启 StepLens 使设置生效。",
                migrated.len()
            )
        } else {
            "已恢复默认数据目录；请重启 StepLens 使设置生效。".to_string()
        }
    } else if migrate {
        format!(
            "已迁移 {} 项数据到新目录；旧目录数据已保留。请重启 StepLens 使设置生效。",
            migrated.len()
        )
    } else if validation.has_existing_data {
        "已保存数据目录设置，重启后将读取目标目录已有数据。请重启 StepLens 使设置生效。".into()
    } else {
        "已保存数据目录设置；现有数据仍保留在原目录，重启后将使用新目录。请重启 StepLens 使设置生效。"
            .into()
    };

    Ok(DataDirChangeResult {
        new_data_dir: target.to_string_lossy().to_string(),
        migrated,
        skipped_webview,
        old_data_kept: current_has_data,
        message,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    static COUNTER: AtomicUsize = AtomicUsize::new(0);

    fn temp_root(tag: &str) -> PathBuf {
        let n = COUNTER.fetch_add(1, Ordering::SeqCst);
        let dir = std::env::temp_dir().join(format!(
            "steplens-data-storage-{}-{}-{tag}",
            std::process::id(),
            n
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn seed_current(base: &Path) {
        let projects = base.join("projects").join("doc-1");
        fs::create_dir_all(projects.join("shots")).unwrap();
        fs::write(projects.join("document.json"), "{\"id\":\"doc-1\"}").unwrap();
        fs::write(projects.join("shots").join("s1.png"), b"png").unwrap();
        fs::write(base.join("settings.json"), "{\"theme\":\"light\"}").unwrap();
        fs::write(base.join("plugins.json"), "[\"csdn\"]").unwrap();
    }

    #[test]
    fn validates_existing_writable_and_rejects_bad_targets() {
        let root = temp_root("validate");
        let current = root.join("current");
        let default = root.join("default");
        let target = root.join("target");
        fs::create_dir_all(&current).unwrap();
        fs::create_dir_all(&default).unwrap();
        fs::create_dir_all(&target).unwrap();
        seed_current(&current);

        let ok = validate_target(&current, &default, target.to_str().unwrap());
        assert!(ok.valid, "msg={}", ok.message);
        assert!(ok.exists && ok.writable && !ok.has_existing_data && !ok.non_empty);

        let same = validate_target(&current, &default, current.to_str().unwrap());
        assert!(!same.valid);
        assert!(same.same_as_current);
        assert!(same.message.contains("当前数据目录"));

        let missing = validate_target(&current, &default, root.join("nope").to_str().unwrap());
        assert!(!missing.valid);
        assert!(!missing.exists);

        let nested = root.join("current").join("sub");
        fs::create_dir_all(&nested).unwrap();
        let nested_res = validate_target(&current, &default, nested.to_str().unwrap());
        assert!(!nested_res.valid);
        assert!(nested_res.message.contains("内部"));

        // 非空且已有 StepLens 数据时给出提示。
        let existing = root.join("existing");
        fs::create_dir_all(&existing).unwrap();
        seed_current(&existing);
        let res = validate_target(&current, &default, existing.to_str().unwrap());
        assert!(res.valid);
        assert!(res.has_existing_data);
        assert!(!res.warnings.is_empty());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn migration_copies_data_writes_pointer_and_keeps_old_dir() {
        let root = temp_root("migrate");
        let current = root.join("current");
        let default = root.join("default");
        let target = root.join("target");
        fs::create_dir_all(&current).unwrap();
        fs::create_dir_all(&default).unwrap();
        fs::create_dir_all(&target).unwrap();
        seed_current(&current);

        let mut pointer: Option<PathBuf> = None;
        let res = apply_change(&current, &default, target.to_str().unwrap(), true, |p| {
            pointer = p.map(|x| x.to_path_buf());
            Ok(())
        })
        .unwrap();
        assert!(res.migrated.contains(&"projects".to_string()));
        assert!(res.migrated.contains(&"settings.json".to_string()));
        assert!(res.migrated.contains(&"plugins.json".to_string()));
        assert!(res.old_data_kept);
        assert_eq!(pointer.as_deref(), Some(target.as_path()));
        assert_eq!(
            fs::read_to_string(target.join("projects/doc-1/document.json")).unwrap(),
            "{\"id\":\"doc-1\"}"
        );
        assert_eq!(fs::read(target.join("projects/doc-1/shots/s1.png")).unwrap(), b"png");
        #[cfg(target_os = "windows")]
        assert!(target.join("webview").is_dir());
        #[cfg(not(target_os = "windows"))]
        assert!(!target.join("webview").exists());
        // 旧目录数据保留。
        assert!(current.join("projects/doc-1/document.json").exists());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn migration_refuses_non_empty_existing_data_and_rolls_back_on_pointer_error() {
        let root = temp_root("conflict");
        let current = root.join("current");
        let default = root.join("default");
        let target = root.join("target");
        for p in [&current, &default, &target] {
            fs::create_dir_all(p).unwrap();
        }
        seed_current(&current);
        seed_current(&target);

        let err = apply_change(&current, &default, target.to_str().unwrap(), true, |_| Ok(())).unwrap_err();
        assert!(err.contains("无法覆盖迁移"));

        // 不迁移时允许切换到已有数据目录。
        let mut pointer: Option<PathBuf> = None;
        let res = apply_change(&current, &default, target.to_str().unwrap(), false, |p| {
            pointer = p.map(|x| x.to_path_buf());
            Ok(())
        })
        .unwrap();
        assert!(res.migrated.is_empty());
        assert_eq!(pointer.as_deref(), Some(target.as_path()));

        // 指针写入失败时回滚本次复制。
        let empty_target = root.join("empty-target");
        fs::create_dir_all(&empty_target).unwrap();
        let err = apply_change(&current, &default, empty_target.to_str().unwrap(), true, |_| {
            Err("disk full".into())
        })
        .unwrap_err();
        assert!(err.contains("写入数据目录配置失败"));
        assert!(!empty_target.join("projects").exists());
        assert!(!empty_target.join("settings.json").exists());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn reset_to_default_removes_pointer() {
        let root = temp_root("reset");
        let current = root.join("custom");
        let default = root.join("default");
        fs::create_dir_all(&current).unwrap();
        fs::create_dir_all(&default).unwrap();
        seed_current(&current);

        let mut called = false;
        let res = apply_change(&current, &default, default.to_str().unwrap(), true, |p| {
            called = true;
            assert!(p.is_none(), "恢复默认目录应移除指针");
            Ok(())
        })
        .unwrap();
        assert!(called);
        assert_eq!(
            PathBuf::from(&res.new_data_dir),
            default
        );
        assert!(default.join("projects/doc-1/document.json").exists());
        let _ = fs::remove_dir_all(&root);
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn copies_legacy_windows_default_data_without_deleting_source() {
        let root = temp_root("legacy-copy");
        let legacy = root.join("legacy");
        let target = root.join("install").join("StepLensData");
        fs::create_dir_all(&legacy).unwrap();
        seed_current(&legacy);

        let copied = copy_legacy_default_data(&legacy, &target).unwrap();
        assert!(copied.contains(&"projects".to_string()));
        assert!(copied.contains(&"settings.json".to_string()));
        assert!(target.join("projects/doc-1/document.json").exists());
        assert!(target.join("settings.json").exists());
        assert!(target.join("webview").is_dir());
        // 旧目录数据保留。
        assert!(legacy.join("projects/doc-1/document.json").exists());

        // 二次调用不应覆盖已有目标（存在即报错并回滚）。
        let err = copy_legacy_default_data(&legacy, &target).unwrap_err();
        assert!(err.contains("无法覆盖"));
        let _ = fs::remove_dir_all(&root);
    }
}
