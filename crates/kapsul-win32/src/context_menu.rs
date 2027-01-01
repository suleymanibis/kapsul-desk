use kapsul_core::AppLanguage;

pub const CONTEXT_MENU_SUBKEY: &str = r"Software\Classes\DesktopBackground\Shell\KapsulMenu";
pub const LEGACY_CONTEXT_MENU_SUBKEY: &str =
    r"Software\Classes\DesktopBackground\Shell\KapsulNewGroup";

struct ContextMenuLabels {
    new_group: &'static str,
    new_todo: &'static str,
    new_weather: &'static str,
    open_kapsul: &'static str,
}

fn labels_for(lang: AppLanguage) -> ContextMenuLabels {
    match lang {
        AppLanguage::Tr => ContextMenuLabels {
            new_group: "Yeni Grup Ekle",
            new_todo: "Yapılacaklar Grubu Ekle",
            new_weather: "Hava Durumu Grubu Ekle",
            open_kapsul: "Kapsül'ü Aç",
        },
        AppLanguage::En => ContextMenuLabels {
            new_group: "Add New Group",
            new_todo: "Add To-Do List Group",
            new_weather: "Add Weather Group",
            open_kapsul: "Open Kapsül",
        },
        AppLanguage::De => ContextMenuLabels {
            new_group: "Neue Gruppe hinzufügen",
            new_todo: "Aufgabenliste hinzufügen",
            new_weather: "Wetter-Gruppe hinzufügen",
            open_kapsul: "Kapsül öffnen",
        },
        AppLanguage::Es => ContextMenuLabels {
            new_group: "Agregar nuevo grupo",
            new_todo: "Agregar grupo de tareas",
            new_weather: "Agregar grupo del clima",
            open_kapsul: "Abrir Kapsül",
        },
        AppLanguage::Fr => ContextMenuLabels {
            new_group: "Ajouter un groupe",
            new_todo: "Ajouter un groupe de tâches",
            new_weather: "Ajouter un groupe météo",
            open_kapsul: "Ouvrir Kapsül",
        },
        AppLanguage::Pt => ContextMenuLabels {
            new_group: "Adicionar novo grupo",
            new_todo: "Adicionar grupo de tarefas",
            new_weather: "Adicionar grupo de clima",
            open_kapsul: "Abrir Kapsül",
        },
    }
}

pub fn build_context_menu_command(exec_path: &str, flag: &str) -> String {
    let exe = exec_path.replace('"', "");
    if flag.is_empty() {
        format!("\"{exe}\"")
    } else {
        format!("\"{exe}\" {flag}")
    }
}

/// Registers the 6-language `Kapsül` desktop background context submenu natively via Win32 Registry API.
pub fn register_desktop_context_menu(
    exec_path: &str,
    icon_path: &str,
    lang: AppLanguage,
) -> Result<(), String> {
    #[cfg(windows)]
    {
        use windows::Win32::System::Registry::{
            HKEY, HKEY_CURRENT_USER, KEY_WRITE, REG_OPTION_NON_VOLATILE, REG_SZ, RegCloseKey,
            RegCreateKeyExW, RegDeleteTreeW, RegSetValueExW,
        };
        use windows::core::{HSTRING, PCWSTR};

        fn set_sz(hkey: HKEY, name: Option<&str>, value: &str) -> Result<(), String> {
            let wide: Vec<u16> = value.encode_utf16().chain(std::iter::once(0)).collect();
            let bytes =
                unsafe { std::slice::from_raw_parts(wide.as_ptr() as *const u8, wide.len() * 2) };
            let name_h = name.map(HSTRING::from);
            let name_ptr = match &name_h {
                Some(h) => PCWSTR(h.as_ptr()),
                None => PCWSTR::null(),
            };
            unsafe {
                RegSetValueExW(hkey, name_ptr, Some(0), REG_SZ, Some(bytes))
                    .ok()
                    .map_err(|e| format!("RegSetValueExW failed: {e}"))
            }
        }

        fn create_key(subkey: &str) -> Result<HKEY, String> {
            let mut hkey = HKEY::default();
            unsafe {
                RegCreateKeyExW(
                    HKEY_CURRENT_USER,
                    &HSTRING::from(subkey),
                    Some(0),
                    None,
                    REG_OPTION_NON_VOLATILE,
                    KEY_WRITE,
                    None,
                    &mut hkey,
                    None,
                )
                .ok()
                .map_err(|e| format!("RegCreateKeyExW({subkey}) failed: {e}"))?;
            }
            Ok(hkey)
        }

        // Remove legacy & old menu cleanly
        unsafe {
            let _ = RegDeleteTreeW(HKEY_CURRENT_USER, &HSTRING::from(LEGACY_CONTEXT_MENU_SUBKEY));
            let _ = RegDeleteTreeW(HKEY_CURRENT_USER, &HSTRING::from(CONTEXT_MENU_SUBKEY));
        }

        let icon_val = if icon_path.is_empty() {
            format!("{exec_path},0")
        } else {
            icon_path.to_string()
        };

        let root_key = create_key(CONTEXT_MENU_SUBKEY)?;
        let res = (|| {
            set_sz(root_key, Some("MUIVerb"), "Kapsül")?;
            set_sz(root_key, Some("SubCommands"), "")?;
            set_sz(root_key, Some("Icon"), &icon_val)?;
            Ok::<(), String>(())
        })();
        unsafe {
            let _ = RegCloseKey(root_key);
        }
        res?;

        let labels = labels_for(lang);
        let items = [
            (
                "01_NewGroup",
                labels.new_group,
                build_context_menu_command(exec_path, "--new-desktop-group"),
            ),
            (
                "02_NewTodo",
                labels.new_todo,
                build_context_menu_command(exec_path, "--new-todo-group"),
            ),
            (
                "03_NewWeather",
                labels.new_weather,
                build_context_menu_command(exec_path, "--new-weather-group"),
            ),
            (
                "04_OpenKapsul",
                labels.open_kapsul,
                build_context_menu_command(exec_path, ""),
            ),
        ];

        for (key_name, label, cmd) in items {
            let sub = format!(r"{CONTEXT_MENU_SUBKEY}\shell\{key_name}");
            let cmd_sub = format!(r"{sub}\command");

            let sub_key = create_key(&sub)?;
            let r1 = (|| {
                set_sz(sub_key, None, label)?;
                set_sz(sub_key, Some("Icon"), &icon_val)?;
                Ok::<(), String>(())
            })();
            unsafe {
                let _ = RegCloseKey(sub_key);
            }
            r1?;

            let cmd_key = create_key(&cmd_sub)?;
            let r2 = set_sz(cmd_key, None, &cmd);
            unsafe {
                let _ = RegCloseKey(cmd_key);
            }
            r2?;
        }

        Ok(())
    }

    #[cfg(not(windows))]
    {
        let _ = (exec_path, icon_path, lang);
        Ok(())
    }
}

pub fn unregister_desktop_context_menu() -> Result<(), String> {
    #[cfg(windows)]
    {
        use windows::Win32::System::Registry::{HKEY_CURRENT_USER, RegDeleteTreeW};
        use windows::core::HSTRING;

        unsafe {
            let _ = RegDeleteTreeW(HKEY_CURRENT_USER, &HSTRING::from(CONTEXT_MENU_SUBKEY));
            let _ = RegDeleteTreeW(HKEY_CURRENT_USER, &HSTRING::from(LEGACY_CONTEXT_MENU_SUBKEY));
        }
        Ok(())
    }

    #[cfg(not(windows))]
    {
        Ok(())
    }
}
