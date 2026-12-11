use std::path::PathBuf;
use std::process::Command;

fn main() {
    tauri_build::build();
    build_helper();
}

/// 用 swiftc 把 `helper/main.swift` 编成捕获助手可执行文件。
///
/// 失败不阻塞整体构建：应用仍可启动，但录制功能会给出明确错误。
fn build_helper() {
    println!("cargo:rerun-if-changed=helper/main.swift");

    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("macos") {
        println!("cargo:rustc-env=STEPLENS_HELPER=");
        return;
    }

    let out_dir = PathBuf::from(std::env::var("OUT_DIR").expect("OUT_DIR"));
    let dest = out_dir.join("steplens-helper");

    let status = Command::new("xcrun")
        .args(["-sdk", "macosx", "swiftc", "-O", "helper/main.swift", "-o"])
        .arg(&dest)
        .status();

    match status {
        Ok(s) if s.success() => {
            println!("cargo:rustc-env=STEPLENS_HELPER={}", dest.display());
        }
        Ok(s) => {
            println!("cargo:warning=Swift 捕获助手编译失败（{s}），录制功能将不可用");
            println!("cargo:rustc-env=STEPLENS_HELPER=");
        }
        Err(e) => {
            println!("cargo:warning=找不到 swiftc：{e}，录制功能将不可用");
            println!("cargo:rustc-env=STEPLENS_HELPER=");
        }
    }
}