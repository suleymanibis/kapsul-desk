use std::path::PathBuf;
use std::sync::OnceLock;

use kapsul_core::QuickPaths;

#[cfg(windows)]
fn known_folder(id: &windows::core::GUID) -> Option<PathBuf> {
    use windows::Win32::System::Com::CoTaskMemFree;
    use windows::Win32::UI::Shell::{KF_FLAG_DEFAULT, SHGetKnownFolderPath};

    unsafe {
        let raw = SHGetKnownFolderPath(id, KF_FLAG_DEFAULT, None).ok()?;
        let path_str = raw.to_string().ok();
        CoTaskMemFree(Some(raw.0.cast()));
        path_str
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .map(PathBuf::from)
    }
}

fn user_home_dir() -> PathBuf {
    std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("C:\\Users\\Default"))
}

/// Resolves real Windows Known Folder paths via `SHGetKnownFolderPath`,
/// supporting OneDrive Known Folder Move and custom redirected user directories.
/// Cached in-process after first resolution to avoid repeated COM shell calls on 5s telemetry ticks.
pub fn get_known_windows_paths() -> QuickPaths {
    static CACHED: OnceLock<QuickPaths> = OnceLock::new();
    CACHED
        .get_or_init(|| {
            let home = user_home_dir();

            #[cfg(windows)]
            {
                use windows::Win32::UI::Shell::{
                    FOLDERID_Desktop, FOLDERID_Documents, FOLDERID_Downloads, FOLDERID_Pictures,
                };

                let desktop = known_folder(&FOLDERID_Desktop)
                    .unwrap_or_else(|| home.join("Desktop"))
                    .to_string_lossy()
                    .into_owned();
                let downloads = known_folder(&FOLDERID_Downloads)
                    .unwrap_or_else(|| home.join("Downloads"))
                    .to_string_lossy()
                    .into_owned();
                let documents = known_folder(&FOLDERID_Documents)
                    .unwrap_or_else(|| home.join("Documents"))
                    .to_string_lossy()
                    .into_owned();
                let pictures = known_folder(&FOLDERID_Pictures)
                    .unwrap_or_else(|| home.join("Pictures"))
                    .to_string_lossy()
                    .into_owned();

                QuickPaths {
                    desktop,
                    downloads,
                    documents,
                    pictures,
                }
            }

            #[cfg(not(windows))]
            {
                QuickPaths {
                    desktop: home.join("Desktop").to_string_lossy().into_owned(),
                    downloads: home.join("Downloads").to_string_lossy().into_owned(),
                    documents: home.join("Documents").to_string_lossy().into_owned(),
                    pictures: home.join("Pictures").to_string_lossy().into_owned(),
                }
            }
        })
        .clone()
}

/// Resolves `%APPDATA%\kapsul-desk\kapsul-state` (100% compatible with Electron `v1.9.18`).
pub fn get_kapsul_state_dir() -> PathBuf {
    #[cfg(windows)]
    {
        use windows::Win32::UI::Shell::FOLDERID_RoamingAppData;
        if let Some(roaming) = known_folder(&FOLDERID_RoamingAppData) {
            return roaming.join("kapsul-desk").join("kapsul-state");
        }
    }

    let base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|| user_home_dir().join("AppData").join("Roaming"));
    base.join("kapsul-desk").join("kapsul-state")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_known_paths_and_state_dir() {
        let quick = get_known_windows_paths();
        assert!(!quick.desktop.is_empty());
        assert!(!quick.downloads.is_empty());
        assert!(!quick.documents.is_empty());
        assert!(!quick.pictures.is_empty());

        let state_dir = get_kapsul_state_dir();
        let text = state_dir.to_string_lossy().to_lowercase();
        assert!(text.ends_with("kapsul-desk\\kapsul-state") || text.ends_with("kapsul-desk/kapsul-state"));
    }
}
