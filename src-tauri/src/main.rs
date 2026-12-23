#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::thread;
use std::time::Duration;

/// Handles pure-Rust Portable self-update handoff BEFORE Tauri or `tauri-plugin-single-instance`
/// initializes, guaranteeing clean PID exit wait, atomic `.bak` swap, rollback on error, and
/// zero PowerShell / `cmd.exe` quoting risks.
fn try_handle_portable_update_args() -> bool {
    let args: Vec<String> = std::env::args().collect();

    if let Some(pos) = args.iter().position(|a| a == "--apply-portable-update") {
        if let (Some(pid_str), Some(target_str)) = (args.get(pos + 1), args.get(pos + 2)) {
            let old_pid = pid_str.parse::<u32>().unwrap_or(0);
            let target = PathBuf::from(target_str);
            apply_portable_swap_and_relaunch(old_pid, &target);
            return true;
        }
    }

    if let Some(pos) = args.iter().position(|a| a == "--cleanup-portable-bak") {
        if let Some(bak_str) = args.get(pos + 1) {
            let bak = PathBuf::from(bak_str);
            if bak
                .file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| n.to_ascii_lowercase().ends_with(".kapsul-bak"))
            {
                thread::spawn(move || {
                    for _ in 0..10 {
                        if fs::remove_file(&bak).is_ok() || !bak.exists() {
                            break;
                        }
                        thread::sleep(Duration::from_millis(300));
                    }
                });
            }
        }
    }

    false
}

fn apply_portable_swap_and_relaunch(old_pid: u32, target: &Path) {
    // 1. Wait for previous Portable process to exit cleanly so its executable lock is released.
    kapsul_win32::store_identity::wait_for_pid_exit(old_pid, 30_000);
    thread::sleep(Duration::from_millis(250));

    let Ok(new_exe) = std::env::current_exe() else {
        return;
    };
    if new_exe == target {
        return;
    }

    let backup = PathBuf::from(format!("{}.kapsul-bak", target.display()));
    let _ = fs::remove_file(&backup);

    // 2. Move old executable aside with retry loop for transient AV / Explorer locks.
    let mut moved_old = false;
    for attempt in 0..12 {
        match fs::rename(target, &backup) {
            Ok(()) => {
                moved_old = true;
                break;
            }
            Err(_) => {
                if attempt < 11 {
                    thread::sleep(Duration::from_millis(250));
                }
            }
        }
    }
    if !moved_old {
        // Could not replace target; relaunch old binary if it still exists.
        if target.is_file() {
            let _ = Command::new(target).spawn();
        }
        return;
    }

    // 3. Copy verified new executable into target path; roll back `.kapsul-bak` on failure.
    let mut copied_new = false;
    for attempt in 0..5 {
        match fs::copy(&new_exe, target) {
            Ok(_) => {
                copied_new = true;
                break;
            }
            Err(_) => {
                if attempt < 4 {
                    thread::sleep(Duration::from_millis(250));
                }
            }
        }
    }

    if !copied_new {
        let _ = fs::remove_file(target);
        let _ = fs::rename(&backup, target);
        let _ = Command::new(target).spawn();
        return;
    }

    // 4. Launch updated Portable executable with deferred backup cleanup flag.
    let _ = Command::new(target)
        .arg("--cleanup-portable-bak")
        .arg(&backup)
        .spawn();
}

fn main() {
    if try_handle_portable_update_args() {
        return;
    }
    // Configure explicit Windows AUMID BEFORE Tauri / WebView2 initializes any window.
    // MSIX Store packages are detected via GetCurrentPackageFullName and left untouched.
    let identity = kapsul_win32::store_identity::configure_process_aumid(cfg!(debug_assertions));
    kapsul_desk_lib::run(identity);
}
