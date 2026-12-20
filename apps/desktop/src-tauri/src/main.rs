#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    let mut args = std::env::args().skip(1);
    if let Some(flag) = args.next() {
        if flag == "--build-info" {
            let out = args.next().unwrap_or_else(|| "build-info.json".into());
            if let Err(e) = steplens_desktop_lib::write_build_info(&out) {
                eprintln!("写入构建信息失败：{e}");
                std::process::exit(1);
            }
            return;
        }
    }
    steplens_desktop_lib::run()
}
