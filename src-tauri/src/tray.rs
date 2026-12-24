use kapsul_core::AppLanguage;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager};

use crate::ipc::desktop::{apply_group_profile_by_id, apply_zone_profile_by_id};
use crate::state::AppState;
use crate::windows::create_or_show_main_window;

pub const TRAY_ID: &str = "kapsul-tray";
const MENU_OPEN: &str = "tray-open";
const MENU_PALETTE: &str = "tray-palette";
const MENU_QUIT: &str = "tray-quit";
const GROUP_PROFILE_PREFIX: &str = "tray-gprof:";
const ZONE_PROFILE_PREFIX: &str = "tray-zprof:";

struct TrayLabels {
    open: &'static str,
    palette: &'static str,
    group_profiles: &'static str,
    zone_profiles: &'static str,
    quit: &'static str,
}

fn labels_for(lang: AppLanguage) -> TrayLabels {
    match lang {
        AppLanguage::Tr => TrayLabels {
            open: "Kapsül'ü Aç",
            palette: "Komut Paleti (Ctrl+K)",
            group_profiles: "Grup Profilleri",
            zone_profiles: "Bölge Profilleri",
            quit: "Çıkış",
        },
        AppLanguage::En => TrayLabels {
            open: "Open Kapsul",
            palette: "Command Palette (Ctrl+K)",
            group_profiles: "Group Profiles",
            zone_profiles: "Zone Profiles",
            quit: "Quit",
        },
        AppLanguage::De => TrayLabels {
            open: "Kapsul öffnen",
            palette: "Befehlspalette (Ctrl+K)",
            group_profiles: "Gruppenprofile",
            zone_profiles: "Zonenprofile",
            quit: "Beenden",
        },
        AppLanguage::Es => TrayLabels {
            open: "Abrir Kapsul",
            palette: "Paleta de comandos (Ctrl+K)",
            group_profiles: "Perfiles de grupo",
            zone_profiles: "Perfiles de zona",
            quit: "Salir",
        },
        AppLanguage::Fr => TrayLabels {
            open: "Ouvrir Kapsul",
            palette: "Palette de commandes (Ctrl+K)",
            group_profiles: "Profils de groupes",
            zone_profiles: "Profils de zones",
            quit: "Quitter",
        },
        AppLanguage::Pt => TrayLabels {
            open: "Abrir Kapsul",
            palette: "Paleta de comandos (Ctrl+K)",
            group_profiles: "Perfis de grupo",
            zone_profiles: "Perfis de zona",
            quit: "Sair",
        },
    }
}

fn build_tray_menu(app: &AppHandle, lang: AppLanguage) -> tauri::Result<Menu<tauri::Wry>> {
    let labels = labels_for(lang);
    let menu = Menu::new(app)?;
    let open_item = MenuItem::with_id(app, MENU_OPEN, labels.open, true, None::<&str>)?;
    let palette_item = MenuItem::with_id(app, MENU_PALETTE, labels.palette, true, None::<&str>)?;
    menu.append(&open_item)?;
    menu.append(&palette_item)?;

    if let Some(state) = app.try_state::<AppState>() {
        let data = state.storage.load_user_data();
        if !data.saved_group_profiles.is_empty() {
            let sub = Submenu::new(app, labels.group_profiles, true)?;
            for p in &data.saved_group_profiles {
                let id = format!("{GROUP_PROFILE_PREFIX}{}", p.id);
                let mi = MenuItem::with_id(app, id, &p.name, true, None::<&str>)?;
                sub.append(&mi)?;
            }
            menu.append(&sub)?;
        }
        if !data.saved_zone_profiles.is_empty() {
            let sub = Submenu::new(app, labels.zone_profiles, true)?;
            for p in &data.saved_zone_profiles {
                let id = format!("{ZONE_PROFILE_PREFIX}{}", p.id);
                let mi = MenuItem::with_id(app, id, &p.name, true, None::<&str>)?;
                sub.append(&mi)?;
            }
            menu.append(&sub)?;
        }
    }

    let sep = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, MENU_QUIT, labels.quit, true, None::<&str>)?;
    menu.append(&sep)?;
    menu.append(&quit_item)?;
    Ok(menu)
}

pub fn ensure_tray(app: &AppHandle) -> bool {
    if app.tray_by_id(TRAY_ID).is_some() {
        refresh_tray_menu(app);
        return true;
    }

    let lang = app
        .try_state::<AppState>()
        .map(|s| s.current_language())
        .unwrap_or(AppLanguage::En);

    let Ok(menu) = build_tray_menu(app, lang) else {
        return false;
    };

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("Kapsul")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| {
            let id = event.id().as_ref();
            if id == MENU_OPEN {
                let _ = create_or_show_main_window(app, false);
            } else if id == MENU_PALETTE {
                let _ = create_or_show_main_window(app, true);
            } else if let Some(prof_id) = id.strip_prefix(GROUP_PROFILE_PREFIX) {
                if let Some(state) = app.try_state::<AppState>() {
                    let _ = apply_group_profile_by_id(app, &state, prof_id, true);
                }
            } else if let Some(prof_id) = id.strip_prefix(ZONE_PROFILE_PREFIX) {
                if let Some(state) = app.try_state::<AppState>() {
                    let _ = apply_zone_profile_by_id(app, &state, prof_id);
                }
            } else if id == MENU_QUIT {
                if let Some(state) = app.try_state::<AppState>() {
                    if let Ok(mut rt) = state.runtime.lock() {
                        rt.is_quitting = true;
                    }
                    state.folder_watcher.stop();
                    state.desktop_watcher.stop();
                    state.anti_scramble.stop();
                    if let Ok(mut ww) = state.wallpaper_watcher.lock() {
                        ww.stop();
                    }
                    if let Ok(mut bridge) = state.overlay.lock() {
                        bridge.detach();
                    }
                }
                app.exit(0);
            }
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

    builder.build(app).is_ok()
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
