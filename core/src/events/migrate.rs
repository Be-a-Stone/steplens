//! 状态迁移：把旧版本文档升级到当前 `SCHEMA_VERSION`。
//!
//! 当前只有 v1，函数体为占位；发布 v2 时在此逐级转换，旧文件即可继续打开。

use crate::domain::{Document, SCHEMA_VERSION};

pub fn migrate(mut doc: Document) -> Document {
    if doc.schema_version < SCHEMA_VERSION {
        // v1 -> v2 的迁移逻辑将放在这里。
    }
    if doc.schema_version > SCHEMA_VERSION {
        // 新版本文件被旧程序打开：保持原样，交由上层提示用户升级。
        return doc;
    }
    doc.schema_version = SCHEMA_VERSION;
    doc
}