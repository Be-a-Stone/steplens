//! 项目存储：每个项目一个目录，内含 `document.json` 与 `shots/`。

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use crate::domain::Document;
use crate::events::migrate::migrate;

const DOC_FILE: &str = "document.json";
const SHOTS_DIR: &str = "shots";

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("IO 错误: {0}")]
    Io(#[from] io::Error),
    #[error("文档解析失败: {0}")]
    Json(#[from] serde_json::Error),
    #[error("找不到项目或文档: {0}")]
    NotFound(String),
    #[error("非法路径: {0}")]
    InvalidPath(String),
}

pub type Result<T> = std::result::Result<T, Error>;

/// 项目卡片信息（列表页展示）。
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSummary {
    pub id: String,
    pub title: String,
    pub updated_at: String,
    pub created_at: String,
    pub step_count: usize,
    pub app_name: String,
    /// 首张非隐藏截图，作为封面缩略图。
    pub cover_shot: Option<String>,
}

pub struct ProjectStore {
    root: PathBuf,
}

impl ProjectStore {
    pub fn new(root: impl Into<PathBuf>) -> Self {
        ProjectStore { root: root.into() }
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn ensure_root(&self) -> Result<()> {
        fs::create_dir_all(&self.root)?;
        Ok(())
    }

    /// 校验 id 只含安全字符，防止路径穿越（id 来自前端）。
    fn safe_id(id: &str) -> Result<&str> {
        let ok = !id.is_empty()
            && id.len() <= 64
            && id
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
        if ok {
            Ok(id)
        } else {
            Err(Error::InvalidPath(id.to_string()))
        }
    }

    fn doc_dir(&self, id: &str) -> Result<PathBuf> {
        Ok(self.root.join(Self::safe_id(id)?))
    }

    /// 项目目录（`<数据目录>/projects/<id>`），供 Git 等桌面端功能使用。
    pub fn project_dir(&self, id: &str) -> Result<PathBuf> {
        self.doc_dir(id)
    }

    pub fn shots_dir(&self, id: &str) -> Result<PathBuf> {
        Ok(self.doc_dir(id)?.join(SHOTS_DIR))
    }

    pub fn shot_path(&self, id: &str, file: &str) -> Result<PathBuf> {
        // 文件名不带子目录，避免 ../ 穿越。
        let base = Path::new(file)
            .file_name()
            .ok_or_else(|| Error::InvalidPath(file.to_string()))?;
        Ok(self.shots_dir(id)?.join(base))
    }

    /// 新建项目目录并写入初始文档。
    pub fn create(&self, mut doc: Document) -> Result<Document> {
        self.ensure_root()?;
        let dir = self.doc_dir(&doc.id)?;
        fs::create_dir_all(dir.join(SHOTS_DIR))?;
        doc.touch();
        self.write_document(&doc)?;
        Ok(doc)
    }

    pub fn write_document(&self, doc: &Document) -> Result<()> {
        let dir = self.doc_dir(&doc.id)?;
        fs::create_dir_all(dir.join(SHOTS_DIR))?;
        let json = serde_json::to_string_pretty(doc)?;
        // 先写唯一临时文件再原子替换，避免中途崩溃或并发写入时共享同一个
        // `document.json.tmp` 造成互相覆盖/rename 失败。
        static TMP_SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let seq = TMP_SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let tmp = dir.join(format!(".{DOC_FILE}.{}.{}.tmp", std::process::id(), seq));
        fs::write(&tmp, json)?;
        if let Err(e) = fs::rename(&tmp, dir.join(DOC_FILE)) {
            let _ = fs::remove_file(&tmp);
            return Err(e.into());
        }
        Ok(())
    }

    pub fn load(&self, id: &str) -> Result<Document> {
        let path = self.doc_dir(id)?.join(DOC_FILE);
        let text = fs::read_to_string(&path).map_err(|e| match e.kind() {
            io::ErrorKind::NotFound => Error::NotFound(path.display().to_string()),
            _ => Error::Io(e),
        })?;
        let doc: Document = serde_json::from_str(&text)?;
        Ok(migrate(doc))
    }

    pub fn delete(&self, id: &str) -> Result<()> {
        let dir = self.doc_dir(id)?;
        if !dir.exists() {
            return Err(Error::NotFound(id.to_string()));
        }
        fs::remove_dir_all(dir)?;
        Ok(())
    }

    pub fn list(&self) -> Result<Vec<ProjectSummary>> {
        self.ensure_root()?;
        let mut out = Vec::new();
        for entry in fs::read_dir(&self.root)? {
            let entry = entry?;
            if !entry.file_type()?.is_dir() {
                continue;
            }
            let id = match entry.file_name().into_string() {
                Ok(s) => s,
                Err(_) => continue,
            };
            let doc = match self.load(&id) {
                Ok(d) => d,
                Err(_) => continue, // 跳过损坏/不完整目录
            };
            let cover = doc
                .steps
                .iter()
                .filter(|s| !s.hidden)
                .find_map(|s| s.shot.as_ref().map(|shot| shot.file.clone()));
            out.push(ProjectSummary {
                id: doc.id.clone(),
                title: doc.title.clone(),
                updated_at: doc.updated_at.clone(),
                created_at: doc.created_at.clone(),
                step_count: doc.steps.iter().filter(|s| !s.hidden).count(),
                app_name: doc.capture.app_name.clone(),
                cover_shot: cover,
            });
        }
        out.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
        Ok(out)
    }

    /// 读取截图原始字节（base64 在命令层编码）。
    pub fn read_shot(&self, id: &str, file: &str) -> Result<Vec<u8>> {
        let path = self.shot_path(id, file)?;
        fs::read(&path).map_err(|e| match e.kind() {
            io::ErrorKind::NotFound => Error::NotFound(path.display().to_string()),
            _ => Error::Io(e),
        })
    }

    pub fn write_shot(&self, id: &str, file: &str, bytes: &[u8]) -> Result<()> {
        let dir = self.shots_dir(id)?;
        fs::create_dir_all(&dir)?;
        fs::write(self.shot_path(id, file)?, bytes)?;
        Ok(())
    }

    /// 导出一个独立文件夹：document.json + shots/ + 导出文件。
    pub fn export_dir(&self, id: &str, sub: &str) -> Result<PathBuf> {
        let dir = self.doc_dir(id)?.join(sub);
        fs::create_dir_all(&dir)?;
        Ok(dir)
    }

    pub fn copy_shots_into(&self, id: &str, dest: &Path) -> Result<()> {
        let src = self.shots_dir(id)?;
        let shots = dest.join(SHOTS_DIR);
        fs::create_dir_all(&shots)?;
        if !src.exists() {
            return Ok(());
        }
        for entry in fs::read_dir(src)? {
            let entry = entry?;
            if entry.file_type()?.is_file() {
                fs::copy(entry.path(), shots.join(entry.file_name()))?;
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::Document;

    #[test]
    fn write_document_leaves_no_temp_files_and_roundtrips() {
        std::thread::sleep(std::time::Duration::from_millis(1));
        let root = std::env::temp_dir().join(format!(
            "steplens-storage-test-{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&root);
        let store = ProjectStore::new(&root);
        let mut doc = Document::new("存储测试");
        store.create(doc.clone()).unwrap();
        for i in 0..5 {
            doc.title = format!("存储测试 {i}");
            store.write_document(&doc).unwrap();
        }
        let dir = root.join(&doc.id);
        let leftovers: Vec<String> = fs::read_dir(&dir)
            .unwrap()
            .filter_map(|e| e.ok())
            .filter_map(|e| e.file_name().into_string().ok())
            .filter(|name| name.ends_with(".tmp"))
            .collect();
        assert!(leftovers.is_empty(), "不应残留临时文件：{leftovers:?}");
        let loaded = store.load(&doc.id).unwrap();
        assert_eq!(loaded.title, "存储测试 4");
        let _ = fs::remove_dir_all(&root);
    }
}