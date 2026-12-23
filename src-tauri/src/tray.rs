use kapsul_core::AppLanguage;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager};

use crate::state::AppState;
use crate::windows::create_or_show_main_window;

pub const TRAY_ID: &str = "kapsul-tray";
const MENU_OPEN: &str = "tray-open";
const MENU_PALETTE: &str = "tray-palette";
const MENU_QUIT: &str = "tray-quit";

struct TrayLabels {
    open: &'static str,
    palette: &'static str,
    quit: &'static str,
}

fn labels_for(lang: AppLanguage) -> TrayLabels {
    match lang {
        AppLanguage::Tr => TrayLabels {
            open: "Kapsül'ü Aç",
            palette: "Komut Paleti (Ctrl+K)",
            quit: "Çıkış",
        },
        AppLanguage::En => TrayLabels {
            open: "Open Kapsul",
            palette: "Command Palette (Ctrl+K)",
            quit: "Quit",
        },
        AppLanguage::De => TrayLabels {
            open: "Kapsul öffnen",
            palette: "Befehlspalette (Ctrl+K)",
            quit: "Beenden",
        },
        AppLanguage::Es => TrayLabels {
            open: "Abrir Kapsul",
            palette: "Paleta de comandos (Ctrl+K)",
            quit: "Salir",
        },
        AppLanguage::Fr => TrayLabels {
            open: "Ouvrir Kapsul",
            palette: "Palette de commandes (Ctrl+K)",
            quit: "Quitter",
        },
        AppLanguage::Pt => TrayLabels {
            open: "Abrir Kapsul",
            palette: "Paleta de comandos (Ctrl+K)",
            quit: "Sair",
        },
    }
}

fn build_tray_menu(app: &AppHandle, lang: AppLanguage) -> tauri::Result<Menu<tauri::Wry>> {
    let labels = labels_for(lang);
    let open_item = MenuItem::with_id(app, MENU_OPEN, labels.open, true, None::<&str>)?;
    let palette_item = MenuItem::with_id(app, MENU_PALETTE, labels.palette, true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, MENU_QUIT, labels.quit, true, None::<&str>)?;
    Menu::with_items(app, &[&open_item, &palette_item, &sep, &quit_item])
}

pub fn ensure_tray(app: &AppHandle) {
    if app.tray_by_id(TRAY_ID).is_some() {
        refresh_tray_menu(app);
        return;
    }

    let lang = app
        .try_state::<AppState>()
        .map(|s| s.current_language())
        .unwrap_or(AppLanguage::En);

    let Ok(menu) = build_tray_menu(app, lang) else {
        return;
    };

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("Kapsul")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            MENU_OPEN => {
                let _ = create_or_show_main_window(app, false);
            }
            MENU_PALETTE => {
                let _ = create_or_show_main_window(app, true);
            }
            MENU_QUIT => {
                if let Some(state) = app.try_state::<AppState>() {
                    if let Ok(mut rt) = state.runtime.lock() {
                        rt.is_quitting = true;
                    }
                    state.folder_watcher.stop();
                    if let Ok(mut bridge) = state.overlay.lock() {
                        bridge.detach();
                    }
                }
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let _ = create_or_show_main_window(tray.app_handle(), false);
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    let _ = builder.build(app);
}

pub fn refresh_tray_menu(app: &AppHandle) {
    let Some(tray) = app.tray_by_id(TRAY_ID) else {
        return;
    };
    let lang = app
        .try_state::<AppState>()
        .map(|s| s.current_language())
        .unwrap_or(AppLanguage::En);
    if let Ok(menu) = build_tray_menu(app, lang) {
        let _ = tray.set_menu(Some(menu));
    }
}

pub fn destroy_tray(app: &AppHandle) {
    let _ = app.remove_tray_by_id(TRAY_ID);
}
