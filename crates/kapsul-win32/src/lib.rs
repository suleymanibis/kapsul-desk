pub mod app_scanner;
pub mod app_uninstaller;
pub mod context_menu;
pub mod desktop_icons;
pub mod file_ops;
pub mod icon_extractor;
pub mod notifications;
pub mod overlay_bridge;
pub mod paths;
pub mod power_events;
pub mod process_list;
pub mod registry_cleaner;
pub mod shell_links;
pub mod startup;
pub mod store_identity;
pub mod system_icons;
pub mod system_info;
pub mod usage_monitor;
pub mod wallpaper;
pub mod window_activator;

use thiserror::Error;

#[derive(Debug, Error)]
pub enum Win32Error {
    #[error("invalid window handle")]
    InvalidWindow,
    #[error("Win32 API call failed in {context}: {message}")]
    Api {
        context: &'static str,
        message: String,
    },
    #[error("COM STA worker channel closed")]
    WorkerUnavailable,
    #[error("unsupported platform (Windows required)")]
    UnsupportedPlatform,
}
