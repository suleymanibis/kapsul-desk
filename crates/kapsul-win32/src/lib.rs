pub mod desktop_icons;
pub mod overlay_bridge;
pub mod paths;
pub mod store_identity;
pub mod system_info;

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
