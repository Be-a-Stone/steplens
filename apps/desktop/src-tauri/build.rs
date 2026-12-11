use std::path::PathBuf;
use std::process::Command;

fn main() {
    // 先产出资源文件，tauri_build 会校验 resources 是否存在。
    build_helper();
    tauri_build::build();
}

/// 用 swiftc 把 `src/capture/macos/helper/main.swift` 编成捕获助手可执行文件。
///
/// 编译成功后同时落一份到 `resources/steplens-helper`：
/// 该文件会被 Tauri bundler 打进 `.app/Contents/Resources/`，
/// 开发模式下也作为兜底路径被运行时直接引用。
fn build_helper() {
    println!("cargo:rerun-if-changed=src/capture/macos/helper/main.swift");
    println!("cargo:rerun-if-env-changed=STEPLENS_SKIP_HELPER");

    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("macos") {
        return;
    }

    let manifest = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR"));
    let resources = manifest.join("resources");
    let res_path = resources.join("steplens-helper");

    // 允许显式跳过（例如 CI 只做编译检查时）。
    if std::env::var("STEPLENS_SKIP_HELPER").is_ok() {
        if res_path.is_file() {
            println!("cargo:rustc-env=STEPLENS_HELPER_DEV={}", res_path.display());
        }
        return;
    }

    let out_dir = PathBuf::from(std::env::var("OUT_DIR").expect("OUT_DIR"));
    let build_dest = out_dir.join("steplens-helper");

    let status = Command::new("xcrun")
        .args(["-sdk", "macosx", "swiftc", "-O", "src/capture/macos/helper/main.swift", "-o"])
        .arg(&build_dest)
        .status();

    match status {
        Ok(s) if s.success() => {
            if let Err(e) = std::fs::create_dir_all(&resources) {
                panic!("无法创建 resources 目录：{e}");
            }
            if let Err(e) = std::fs::copy(&build_dest, &res_path) {
                panic!("复制捕获助手到 resources 失败：{e}");
            }
            // 打包时该路径相对 src-tauri，即 `resources/steplens-helper`。
            println!("cargo:rustc-env=STEPLENS_HELPER_DEV={}", res_path.display());
            println!("cargo:warning=捕获助手已构建：{}", res_path.display());
        }
        Ok(s) => {
            panic!("Swift 捕获助手编译失败（{s}），无法打包完整应用");
        }
        Err(e) => {
            panic!("找不到 swiftc（{e}）。请安装 Xcode 命令行工具：xcode-select --install");
        }
    }
}