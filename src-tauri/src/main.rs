#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Configure explicit Windows AUMID BEFORE Tauri / WebView2 initializes any window.
    // MSIX Store packages are detected via GetCurrentPackageFullName and left untouched.
    let identity = kapsul_win32::store_identity::configure_process_aumid(cfg!(debug_assertions));
    kapsul_desk_lib::run(identity);
}
