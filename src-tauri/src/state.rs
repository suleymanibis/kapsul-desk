use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use kapsul_core::{
    AppLanguage, AppSettings, AppTheme, CleanerWorker, StorageManager, UndoRedoManager,
};
use kapsul_win32::desktop_icons::DesktopIconService;
use kapsul_win32::overlay_bridge::OverlayBridge;
use kapsul_win32::paths::get_kapsul_state_dir;
use kapsul_win32::store_identity::ProcessIdentity;

use crate::services::folder_watcher::FolderAutoWatcher;
use crate::services::uptime_service::UptimeService;
use crate::services::usage_service::UsageService;
use crate::services::winget::WingetService;

pub struct RuntimeFlags {
    pub is_quitting: bool,
    pub active_jobs: usize,
    pub reclaim_generation: u64,
    pub should_keep_tray: bool,
    pub language: AppLanguage,
    pub theme: AppTheme,
    pub open_palette_on_load: bool,
}

impl RuntimeFlags {
    pub fn from_settings(settings: &AppSettings) -> Self {
        Self {
            is_quitting: false,
            active_jobs: 0,
            reclaim_generation: 0,
            should_keep_tray: settings.should_keep_tray(),
            language: settings.language,
            theme: settings.theme,
            open_palette_on_load: false,
        }
    }

    pub fn sync_from_settings(&mut self, settings: &AppSettings) {
        self.should_keep_tray = settings.should_keep_tray();
        self.language = settings.language;
        self.theme = settings.theme;
    }
}

pub struct AppState {
    pub storage: Arc<StorageManager>,
    pub undo_redo: UndoRedoManager,
    pub folder_watcher: FolderAutoWatcher,
    pub cleaner: Arc<CleanerWorker>,
    pub winget: Arc<WingetService>,
    pub usage: Arc<UsageService>,
    pub uptime: Arc<UptimeService>,
    pub identity: ProcessIdentity,
    pub overlay: Mutex<OverlayBridge>,
    pub desktop_icons: DesktopIconService,
    pub runtime: Mutex<RuntimeFlags>,
}

impl AppState {
    pub fn initialize(identity: ProcessIdentity) -> Result<Self, String> {
        let data_dir = std::env::var_os("KAPSUL_DATA_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(get_kapsul_state_dir);
        let storage = Arc::new(StorageManager::new(data_dir));
        let user_data = storage.load_user_data();
        let runtime = RuntimeFlags::from_settings(&user_data.settings);
        let desktop_icons = DesktopIconService::start()
            .map_err(|e| format!("failed to start COM STA desktop service: {e}"))?;

        let usage = Arc::new(UsageService::new(storage.data_dir().to_path_buf()));

        Ok(Self {
            storage,
            undo_redo: UndoRedoManager::new(),
            folder_watcher: FolderAutoWatcher::new(),
            cleaner: Arc::new(CleanerWorker::new()),
            winget: Arc::new(WingetService::new()),
            usage,
            uptime: Arc::new(UptimeService::new()),
            identity,
            overlay: Mutex::new(OverlayBridge::new()),
            desktop_icons,
            runtime: Mutex::new(runtime),
        })
    }

    pub fn is_quitting(&self) -> bool {
        self.runtime
            .lock()
            .map(|r| r.is_quitting)
            .unwrap_or(false)
    }

    pub fn should_keep_tray(&self) -> bool {
        self.runtime
            .lock()
            .map(|r| r.should_keep_tray)
            .unwrap_or(false)
    }

    pub fn current_language(&self) -> AppLanguage {
        self.runtime
            .lock()
            .map(|r| r.language)
            .unwrap_or(AppLanguage::En)
    }
}
