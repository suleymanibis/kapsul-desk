use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use chrono::Utc;
use rand::RngCore;
use regex::Regex;

use crate::crypto::{
    generate_recovery_key, hash_group_password, normalize_recovery_secret,
    normalize_security_answer, turkish_lowercase, verify_group_password,
};
use crate::group_layout::{
    DESKTOP_GROUP_COLORS, LayoutWorkArea, apply_appearance_patch, extract_appearance_for_profile,
    get_group_template_slots, pick_non_overlapping_group_coords, resolve_desktop_group_reflow,
    resolve_group_appearance, resolve_group_drag_position, resolve_group_resize,
};
use crate::storage::{StorageManager, now_iso};
use crate::types::{
    AppCategoryId, AppLanguage, CreateDesktopGroupParams, DesktopGroupAppearanceFields,
    DesktopGroupItem, DesktopGroupItemStorageMode, DesktopGroupKind, DesktopGroupProfileSlot,
    DesktopGroupSortOrder, DesktopGroupTemplateId, DesktopGroupUpdatePatch, DesktopGroupWindow,
    DesktopTodoItem, DesktopWeatherConfig, DesktopWeatherConfigPatch, DesktopWeatherMode,
    DesktopWeatherUnit, NamedDesktopGroupProfile, SemanticDesktopGroup, SystemDesktopIconId,
    WorkAreaRect,
};
use crate::group_layout::classify_desktop_icon;

pub const MAX_DESKTOP_GROUPS: usize = 5;
pub const MAX_TODO_GROUPS: usize = 1;
pub const MAX_WEATHER_GROUPS: usize = 1;

const IGNORED_DESKTOP_NAMES: [&str; 3] = ["desktop.ini", "thumbs.db", ".ds_store"];

pub struct SystemIconMeta {
    pub id: SystemDesktopIconId,
    pub clsid: &'static str,
    pub default_visible_when_unset: bool,
}

pub const SYSTEM_DESKTOP_ICONS: [SystemIconMeta; 5] = [
    SystemIconMeta {
        id: SystemDesktopIconId::ThisPc,
        clsid: "{20D04FE0-3AEA-1069-A2D8-08002B30309D}",
        default_visible_when_unset: false,
    },
    SystemIconMeta {
        id: SystemDesktopIconId::ControlPanel,
        clsid: "{5399E694-6CE5-4D6C-8FCE-1D8870FDCBA0}",
        default_visible_when_unset: false,
    },
    SystemIconMeta {
        id: SystemDesktopIconId::RecycleBin,
        clsid: "{645FF040-5081-101B-9F08-00AA002F954E}",
        default_visible_when_unset: true,
    },
    SystemIconMeta {
        id: SystemDesktopIconId::UserFiles,
        clsid: "{59031a47-3f72-44a7-89c5-5595fe6b30ee}",
        default_visible_when_unset: false,
    },
    SystemIconMeta {
        id: SystemDesktopIconId::Network,
        clsid: "{F02C1A0D-BE21-4350-88B0-7367FC96EF3C}",
        default_visible_when_unset: false,
    },
];

pub fn system_icon_meta(id: SystemDesktopIconId) -> &'static SystemIconMeta {
    SYSTEM_DESKTOP_ICONS
        .iter()
        .find(|m| m.id == id)
        .unwrap_or(&SYSTEM_DESKTOP_ICONS[0])
}

pub fn system_icon_id_slug(id: SystemDesktopIconId) -> &'static str {
    match id {
        SystemDesktopIconId::ThisPc => "this-pc",
        SystemDesktopIconId::RecycleBin => "recycle-bin",
        SystemDesktopIconId::ControlPanel => "control-panel",
        SystemDesktopIconId::UserFiles => "user-files",
        SystemDesktopIconId::Network => "network",
    }
}

pub fn get_system_icon_label(id: SystemDesktopIconId, lang: AppLanguage) -> &'static str {
    match (id, lang) {
        (SystemDesktopIconId::ThisPc, AppLanguage::Tr) => "Bu Bilgisayar",
        (SystemDesktopIconId::ThisPc, AppLanguage::En) => "This PC",
        (SystemDesktopIconId::ThisPc, AppLanguage::De) => "Dieser PC",
        (SystemDesktopIconId::ThisPc, AppLanguage::Es) => "Este equipo",
        (SystemDesktopIconId::ThisPc, AppLanguage::Fr) => "Ce PC",
        (SystemDesktopIconId::ThisPc, AppLanguage::Pt) => "Este Computador",

        (SystemDesktopIconId::ControlPanel, AppLanguage::Tr) => "Denetim Masası",
        (SystemDesktopIconId::ControlPanel, AppLanguage::En) => "Control Panel",
        (SystemDesktopIconId::ControlPanel, AppLanguage::De) => "Systemsteuerung",
        (SystemDesktopIconId::ControlPanel, AppLanguage::Es) => "Panel de control",
        (SystemDesktopIconId::ControlPanel, AppLanguage::Fr) => "Panneau de configuration",
        (SystemDesktopIconId::ControlPanel, AppLanguage::Pt) => "Painel de Controle",

        (SystemDesktopIconId::RecycleBin, AppLanguage::Tr) => "Geri Dönüşüm Kutusu",
        (SystemDesktopIconId::RecycleBin, AppLanguage::En) => "Recycle Bin",
        (SystemDesktopIconId::RecycleBin, AppLanguage::De) => "Papierkorb",
        (SystemDesktopIconId::RecycleBin, AppLanguage::Es) => "Papelera de reciclaje",
        (SystemDesktopIconId::RecycleBin, AppLanguage::Fr) => "Corbeille",
        (SystemDesktopIconId::RecycleBin, AppLanguage::Pt) => "Lixeira",

        (SystemDesktopIconId::UserFiles, AppLanguage::Tr) => "Kullanıcı Dosyaları",
        (SystemDesktopIconId::UserFiles, AppLanguage::En) => "User's Files",
        (SystemDesktopIconId::UserFiles, AppLanguage::De) => "Benutzerdateien",
        (SystemDesktopIconId::UserFiles, AppLanguage::Es) => "Archivos de usuario",
        (SystemDesktopIconId::UserFiles, AppLanguage::Fr) => "Fichiers utilisateur",
        (SystemDesktopIconId::UserFiles, AppLanguage::Pt) => "Arquivos do Usuário",

        (SystemDesktopIconId::Network, AppLanguage::Tr) => "Ağ",
        (SystemDesktopIconId::Network, AppLanguage::En) => "Network",
        (SystemDesktopIconId::Network, AppLanguage::De) => "Netzwerk",
        (SystemDesktopIconId::Network, AppLanguage::Es) => "Red",
        (SystemDesktopIconId::Network, AppLanguage::Fr) => "Réseau",
        (SystemDesktopIconId::Network, AppLanguage::Pt) => "Rede",
    }
}

pub fn resolve_visible_system_icon_ids(
    registry_values: &HashMap<String, u32>,
) -> Vec<SystemDesktopIconId> {
    let lower_map: HashMap<String, u32> = registry_values
        .iter()
        .map(|(k, &v)| (k.to_ascii_lowercase(), v))
        .collect();
    let mut visible = Vec::new();
    for meta in &SYSTEM_DESKTOP_ICONS {
        let val = lower_map.get(&meta.clsid.to_ascii_lowercase()).copied();
        if val == Some(0) || (val.is_none() && meta.default_visible_when_unset) {
            visible.push(meta.id);
        }
    }
    visible
}

pub fn is_widget_group(group: &DesktopGroupWindow) -> bool {
    matches!(
        group.kind,
        Some(DesktopGroupKind::Todo | DesktopGroupKind::Weather)
    )
}

pub fn is_ignored_desktop_entry_name(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    if IGNORED_DESKTOP_NAMES.contains(&lower.as_str()) {
        return true;
    }
    lower.starts_with("~$")
        || lower.ends_with(".tmp")
        || lower.ends_with(".crdownload")
        || lower.ends_with(".part")
        || lower.ends_with(".partial")
        || lower.ends_with(".opdownload")
        || lower.ends_with(".download")
        || lower.ends_with(".aria2")
        || lower.ends_with(".!qb")
        || lower.ends_with('~')
}

pub fn build_desktop_item_profile_key(item: &DesktopGroupItem) -> Option<String> {
    if item.storage_mode == DesktopGroupItemStorageMode::System {
        if let Some(id) = item.system_icon_id {
            return Some(format!("system:{}", system_icon_id_slug(id)));
        }
    }
    let src = if !item.original_path.is_empty() {
        &item.original_path
    } else if !item.current_path.is_empty() {
        &item.current_path
    } else {
        &item.name
    };
    let base = Path::new(src)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .trim();
    if base.is_empty() {
        None
    } else {
        Some(base.to_ascii_lowercase())
    }
}

pub fn build_group_profile_slots_from_groups(
    groups: &[DesktopGroupWindow],
    work_area: LayoutWorkArea,
) -> Vec<DesktopGroupProfileSlot> {
    let safe_w = work_area.width.max(400.0);
    let safe_h = work_area.height.max(300.0);
    groups
        .iter()
        .filter(|g| !g.password_protected.unwrap_or(false))
        .map(|g| {
            let kind = g.kind.unwrap_or(DesktopGroupKind::Files);
            let pinned_item_keys = if kind == DesktopGroupKind::Files {
                let mut seen = HashSet::new();
                let mut keys = Vec::new();
                for it in &g.items {
                    if let Some(k) = build_desktop_item_profile_key(it) {
                        if seen.insert(k.clone()) {
                            keys.push(k);
                            if keys.len() >= 200 {
                                break;
                            }
                        }
                    }
                }
                if keys.is_empty() { None } else { Some(keys) }
            } else {
                None
            };

            DesktopGroupProfileSlot {
                title: g.title.clone(),
                kind: Some(kind),
                color: g.color.clone(),
                bg_opacity: g.bg_opacity,
                appearance: extract_appearance_for_profile(&g.appearance),
                locked: g.locked.then_some(true),
                collapsed: g.collapsed.then_some(true),
                x_pct: ((g.anchor_x.unwrap_or(g.x) / safe_w) * 1000.0).round() / 10.0,
                y_pct: ((g.anchor_y.unwrap_or(g.y) / safe_h) * 1000.0).round() / 10.0,
                w_pct: ((g.width / safe_w) * 1000.0).round() / 10.0,
                h_pct: ((g.height / safe_h) * 1000.0).round() / 10.0,
                match_groups: g.match_groups.clone().unwrap_or_default(),
                is_fallback: g.is_fallback.filter(|&v| v),
                pinned_item_keys,
                weather_config: if kind == DesktopGroupKind::Weather {
                    g.weather_config.clone()
                } else {
                    None
                },
            }
        })
        .collect()
}

pub fn pick_desktop_group_for_item<'a>(
    name: &str,
    parsing_path: &str,
    is_directory: bool,
    shortcut_target: Option<&str>,
    groups: &'a [DesktopGroupWindow],
    category_overrides: Option<&BTreeMap<String, AppCategoryId>>,
) -> Option<&'a DesktopGroupWindow> {
    let candidates: Vec<&DesktopGroupWindow> = groups
        .iter()
        .filter(|g| !g.password_protected.unwrap_or(false) && !is_widget_group(g))
        .collect();
    if candidates.is_empty() {
        return None;
    }
    if candidates.len() == 1 {
        return Some(candidates[0]);
    }

    let sem = classify_desktop_icon(
        name,
        parsing_path,
        is_directory,
        shortcut_target,
        category_overrides,
    );

    let mut best: Option<&DesktopGroupWindow> = None;
    let mut best_score = -1i32;

    for g in &candidates {
        let mut score = 0i32;
        if let Some(mg) = &g.match_groups {
            if mg.contains(&sem) {
                score += 25;
            }
        }
        score += title_matcher_score(&g.title, sem);

        let mut same_sem_count = 0i32;
        for it in &g.items {
            let src = if !it.original_path.is_empty() {
                &it.original_path
            } else {
                &it.current_path
            };
            let it_sem = classify_desktop_icon(&it.name, src, it.is_directory, None, None);
            if it_sem == sem {
                same_sem_count += 1;
            }
        }
        if same_sem_count > 0 {
            score += (same_sem_count * 2).min(8);
        }

        if score == 0 && (g.is_fallback.unwrap_or(false) || is_fallback_group_title(&g.title)) {
            score = 1;
        }

        if score > best_score {
            best_score = score;
            best = Some(*g);
        }
    }

    best.or_else(|| candidates.last().copied())
}

fn title_matcher_score(title: &str, sem: SemanticDesktopGroup) -> i32 {
    use SemanticDesktopGroup::*;
    let lower = turkish_lowercase(title);
    let rules: &[(&[&str], &[SemanticDesktopGroup])] = &[
        (
            &["geliştirme", "dev", "ide", "kod", "yazılım", "terminal", "code"],
            &[Dev],
        ),
        (&["oyun", "game", "steam", "arena"], &[Games]),
        (
            &["belge", "doc", "klasör", "folder", "proje", "project"],
            &[Documents, Folders],
        ),
        (
            &["medya", "media", "video", "müzik", "music", "foto", "photo", "tasarım", "creative"],
            &[Media, Creative],
        ),
        (
            &["tarayıcı", "browser", "iletişim", "sohbet", "comm", "stream", "yayın"],
            &[Browsers, Communication],
        ),
        (
            &["uygulama", "app", "hızlı", "quick", "araç", "tool", "sistem", "system"],
            &[Utilities, Productivity, Security, Browsers, Communication, System, Other],
        ),
    ];

    let mut score = 0;
    for (keywords, groups) in rules {
        if groups.contains(&sem) && keywords.iter().any(|kw| lower.contains(kw)) {
            score += 10;
        }
    }
    score
}

fn is_fallback_group_title(title: &str) -> bool {
    let lower = turkish_lowercase(title);
    ["gelen", "inbox", "diğer", "other", "misc", "belge", "dosya", "file"]
        .iter()
        .any(|kw| lower.contains(kw))
}

fn random_hex(bytes: usize) -> String {
    let mut buf = vec![0u8; bytes];
    rand::rngs::OsRng.fill_bytes(&mut buf);
    hex::encode(buf)
}

fn is_valid_hex_color(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 7 && b[0] == b'#' && b[1..].iter().all(|c| c.is_ascii_hexdigit())
}

fn normalize_path_key(p: &Path) -> String {
    p.to_string_lossy()
        .trim_end_matches(['\\', '/'])
        .to_ascii_lowercase()
}

pub fn is_direct_child_of_dir(file_path: &Path, parent_dir: &Path) -> bool {
    let Some(parent) = file_path.parent() else {
        return false;
    };
    normalize_path_key(parent) == normalize_path_key(parent_dir)
}

fn resolve_non_colliding_path(dest_dir: &Path, file_name: &str, is_dir: bool) -> PathBuf {
    let direct = dest_dir.join(file_name);
    if !direct.exists() {
        return direct;
    }
    let (base, ext) = if is_dir {
        (file_name.to_string(), String::new())
    } else {
        match file_name.rfind('.') {
            Some(pos) if pos > 0 => (file_name[..pos].to_string(), file_name[pos..].to_string()),
            _ => (file_name.to_string(), String::new()),
        }
    };
    for i in 1..1000 {
        let cand = dest_dir.join(format!("{base} ({i}){ext}"));
        if !cand.exists() {
            return cand;
        }
    }
    dest_dir.join(format!("{base}-{}{ext}", random_hex(2)))
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> std::io::Result<()> {
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let target = dst.join(entry.file_name());
        let ty = entry.file_type()?;
        if ty.is_dir() {
            copy_dir_recursive(&entry.path(), &target)?;
        } else {
            fs::copy(entry.path(), &target)?;
        }
    }
    Ok(())
}

fn move_entry_safely(src: &Path, dest: &Path) -> std::io::Result<()> {
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent)?;
    }
    match fs::rename(src, dest) {
        Ok(()) => Ok(()),
        Err(err) => {
            // Cross-device move (EXDEV / ERROR_NOT_SAME_DEVICE = 17)
            let is_exdev = matches!(err.raw_os_error(), Some(17 | 18));
            if !is_exdev {
                return Err(err);
            }
            if src.is_dir() {
                copy_dir_recursive(src, dest)?;
                fs::remove_dir_all(src)?;
            } else {
                fs::copy(src, dest)?;
                fs::remove_file(src)?;
            }
            Ok(())
        }
    }
}

fn restore_vaulted_item_to_desktop(
    item: &DesktopGroupItem,
    user_desktop: &Path,
) -> std::io::Result<Option<PathBuf>> {
    if item.storage_mode != DesktopGroupItemStorageMode::Vaulted {
        return Ok(Some(PathBuf::from(&item.current_path)));
    }
    let src = Path::new(&item.current_path);
    if !src.exists() {
        return Ok(None);
    }

    let orig = Path::new(&item.original_path);
    let target_dir = orig.parent().unwrap_or(user_desktop);
    let file_name = orig
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or(&item.name);
    let dest = resolve_non_colliding_path(target_dir, file_name, item.is_directory);

    match move_entry_safely(src, &dest) {
        Ok(()) => Ok(Some(dest)),
        Err(err) if err.kind() == std::io::ErrorKind::PermissionDenied => {
            let fallback = resolve_non_colliding_path(user_desktop, file_name, item.is_directory);
            move_entry_safely(src, &fallback)?;
            Ok(Some(fallback))
        }
        Err(err) => Err(err),
    }
}

pub type GroupApplyResult = (
    Vec<DesktopGroupWindow>,
    usize,
    Vec<SystemDesktopIconId>,
    Vec<SystemDesktopIconId>,
);

struct PopulateSlotMeta {
    id: String,
    title: String,
    match_groups: Vec<SemanticDesktopGroup>,
    is_fallback: bool,
    pinned_item_keys: Vec<String>,
}

#[derive(Debug, Clone)]
pub struct GroupCreateOutcome {
    pub group: DesktopGroupWindow,
    pub groups: Vec<DesktopGroupWindow>,
    pub recovery_key: Option<String>,
}

#[derive(Debug, Clone)]
pub struct GroupStyleApplyOutcome {
    pub groups: Vec<DesktopGroupWindow>,
    pub updated_count: usize,
    pub previous_by_group_id: HashMap<String, DesktopGroupUpdatePatch>,
    pub applied_patch: DesktopGroupUpdatePatch,
}

#[derive(Debug, Clone)]
pub struct GroupAddItemsOutcome {
    pub added_count: usize,
    pub skipped_count: usize,
    pub added_items: Vec<DesktopGroupItem>,
    pub groups: Vec<DesktopGroupWindow>,
}

#[derive(Debug, Clone)]
pub struct GroupAddSystemIconsOutcome {
    pub added_count: usize,
    pub added_ids: Vec<SystemDesktopIconId>,
    pub groups: Vec<DesktopGroupWindow>,
}

#[derive(Debug, Clone)]
pub struct GroupRemoveItemOutcome {
    pub restored_to_desktop: bool,
    pub restored_path: Option<String>,
    pub removed_item: Option<DesktopGroupItem>,
    pub restored_system_id: Option<SystemDesktopIconId>,
    pub failed: bool,
    pub groups: Vec<DesktopGroupWindow>,
}

#[derive(Debug, Clone)]
pub struct GroupDeleteOutcome {
    pub restored_count: usize,
    pub failed_count: usize,
    pub restored_entries: Vec<(DesktopGroupItem, Option<String>)>,
    pub deleted_group: Option<DesktopGroupWindow>,
    pub restored_system_ids: Vec<SystemDesktopIconId>,
    pub groups: Vec<DesktopGroupWindow>,
}

#[derive(Debug, Clone)]
pub struct GroupRestoreAllOutcome {
    pub restored_count: usize,
    pub failed_count: usize,
    pub restored_entries: Vec<(String, DesktopGroupItem, Option<String>)>,
    pub cleared_groups: Vec<DesktopGroupWindow>,
    pub restored_system_ids: Vec<SystemDesktopIconId>,
    pub groups: Vec<DesktopGroupWindow>,
}

#[derive(Debug, Clone)]
pub struct GroupPasswordOutcome {
    pub ok: bool,
    pub error: Option<String>,
    pub recovery_key: Option<String>,
    pub groups: Vec<DesktopGroupWindow>,
}

#[derive(Debug, Clone)]
pub struct GroupEmergencyResetOutcome {
    pub ok: bool,
    pub restored_count: usize,
    pub error: Option<String>,
    pub restored_system_ids: Vec<SystemDesktopIconId>,
    pub groups: Vec<DesktopGroupWindow>,
}

struct GroupErrStrings {
    pwd_length: &'static str,
    new_pwd_length: &'static str,
    group_not_found: &'static str,
    widget_no_pwd: &'static str,
    current_pwd_wrong: &'static str,
    pwd_wrong: &'static str,
    not_protected: &'static str,
    no_recovery_key: &'static str,
    invalid_recovery_key: &'static str,
    no_security_question: &'static str,
    security_answer_wrong: &'static str,
    use_recovery_method: &'static str,
    group_name_mismatch: &'static str,
    max_todo_groups: &'static str,
    max_weather_groups: &'static str,
    max_file_groups: &'static str,
    cannot_delete_locked: &'static str,
}

fn err_strings(lang: AppLanguage) -> GroupErrStrings {
    match lang {
        AppLanguage::Tr => GroupErrStrings {
            pwd_length: "Şifre 3 ile 64 karakter arasında olmalıdır.",
            new_pwd_length: "Yeni şifre 3 ile 64 karakter arasında olmalıdır.",
            group_not_found: "Grup bulunamadı.",
            widget_no_pwd: "Widget grupları şifreyle koruma altına alınamaz.",
            current_pwd_wrong: "Mevcut şifre yanlış.",
            pwd_wrong: "Şifre hatalı.",
            not_protected: "Bu grup şifre korumalı değil.",
            no_recovery_key: "Bu grup için kurtarma anahtarı tanımlı değil.",
            invalid_recovery_key: "Kurtarma anahtarı hatalı.",
            no_security_question: "Bu grup için güvenlik sorusu tanımlı değil.",
            security_answer_wrong: "Güvenlik sorusu cevabı hatalı.",
            use_recovery_method: "Bu grubun şifresini kurtarma anahtarı veya güvenlik sorusu ile sıfırla.",
            group_name_mismatch: "Grup adı eşleşmiyor.",
            max_todo_groups: "Masaüstünde en fazla 1 Yapılacaklar grubu eklenebilir.",
            max_weather_groups: "Masaüstünde en fazla 1 Hava Durumu grubu eklenebilir.",
            max_file_groups: "Masaüstünde en fazla 5 grup penceresi oluşturulabilir.",
            cannot_delete_locked: "Şifreli grup kilitliyken silinemez. Önce şifreyi açın.",
        },
        AppLanguage::De => GroupErrStrings {
            pwd_length: "Das Passwort muss zwischen 3 und 64 Zeichen lang sein.",
            new_pwd_length: "Das neue Passwort muss zwischen 3 und 64 Zeichen lang sein.",
            group_not_found: "Gruppe nicht gefunden.",
            widget_no_pwd: "Widget-Gruppen können nicht mit einem Passwort geschützt werden.",
            current_pwd_wrong: "Aktuelles Passwort ist falsch.",
            pwd_wrong: "Falsches Passwort.",
            not_protected: "Diese Gruppe ist nicht passwortgeschützt.",
            no_recovery_key: "Für diese Gruppe wurde kein Wiederherstellungsschlüssel eingerichtet.",
            invalid_recovery_key: "Ungültiger Wiederherstellungsschlüssel.",
            no_security_question: "Für diese Gruppe wurde keine Sicherheitsfrage eingerichtet.",
            security_answer_wrong: "Die Sicherheitsantwort ist falsch.",
            use_recovery_method: "Setze diese Gruppe über den Wiederherstellungsschlüssel oder die Sicherheitsfrage zurück.",
            group_name_mismatch: "Der Gruppenname stimmt nicht überein.",
            max_todo_groups: "Es kann nur eine Aufgabenlisten-Gruppe hinzugefügt werden.",
            max_weather_groups: "Es kann nur eine Wetter-Gruppe hinzugefügt werden.",
            max_file_groups: "Maximal 5 Desktop-Gruppenfenster erlaubt.",
            cannot_delete_locked: "Entsperre diese passwortgeschützte Gruppe vor dem Löschen.",
        },
        AppLanguage::Es => GroupErrStrings {
            pwd_length: "La contraseña debe tener entre 3 y 64 caracteres.",
            new_pwd_length: "La nueva contraseña debe tener entre 3 y 64 caracteres.",
            group_not_found: "Grupo no encontrado.",
            widget_no_pwd: "Los grupos de widgets no se pueden proteger con contraseña.",
            current_pwd_wrong: "La contraseña actual es incorrecta.",
            pwd_wrong: "Contraseña incorrecta.",
            not_protected: "Este grupo no está protegido con contraseña.",
            no_recovery_key: "No se configuró una clave de recuperación para este grupo.",
            invalid_recovery_key: "Clave de recuperación no válida.",
            no_security_question: "No se configuró una pregunta de seguridad para este grupo.",
            security_answer_wrong: "La respuesta de seguridad es incorrecta.",
            use_recovery_method: "Usa tu clave de recuperación o pregunta de seguridad para restablecer este grupo.",
            group_name_mismatch: "El nombre del grupo no coincide.",
            max_todo_groups: "Solo se puede agregar un grupo de lista de tareas.",
            max_weather_groups: "Solo se puede agregar un grupo de clima.",
            max_file_groups: "Se permiten como máximo 5 ventanas de grupo en el escritorio.",
            cannot_delete_locked: "Desbloquea este grupo protegido con contraseña antes de eliminarlo.",
        },
        AppLanguage::Fr => GroupErrStrings {
            pwd_length: "Le mot de passe doit contenir entre 3 et 64 caractères.",
            new_pwd_length: "Le nouveau mot de passe doit contenir entre 3 et 64 caractères.",
            group_not_found: "Groupe introuvable.",
            widget_no_pwd: "Les groupes de widgets ne peuvent pas être protégés par mot de passe.",
            current_pwd_wrong: "Le mot de passe actuel est incorrect.",
            pwd_wrong: "Mot de passe incorrect.",
            not_protected: "Ce groupe n’est pas protégé par mot de passe.",
            no_recovery_key: "Aucune clé de récupération n’a été configurée pour ce groupe.",
            invalid_recovery_key: "Clé de récupération invalide.",
            no_security_question: "Aucune question de sécurité n’a été configurée pour ce groupe.",
            security_answer_wrong: "La réponse de sécurité est incorrecte.",
            use_recovery_method: "Utilisez votre clé de récupération ou votre question de sécurité pour réinitialiser ce groupe.",
            group_name_mismatch: "Le nom du groupe ne correspond pas.",
            max_todo_groups: "Un seul groupe de liste de tâches peut être ajouté.",
            max_weather_groups: "Un seul groupe météo peut être ajouté.",
            max_file_groups: "Maximum 5 fenêtres de groupe sur le bureau.",
            cannot_delete_locked: "Déverrouillez ce groupe protégé par mot de passe avant de le supprimer.",
        },
        AppLanguage::Pt => GroupErrStrings {
            pwd_length: "A senha deve ter entre 3 e 64 caracteres.",
            new_pwd_length: "A nova senha deve ter entre 3 e 64 caracteres.",
            group_not_found: "Grupo não encontrado.",
            widget_no_pwd: "Grupos de widgets não podem ser protegidos por senha.",
            current_pwd_wrong: "A senha atual está incorreta.",
            pwd_wrong: "Senha incorreta.",
            not_protected: "Este grupo não está protegido por senha.",
            no_recovery_key: "Nenhuma chave de recuperação foi configurada para este grupo.",
            invalid_recovery_key: "Chave de recuperação inválida.",
            no_security_question: "Nenhuma pergunta de segurança foi configurada para este grupo.",
            security_answer_wrong: "A resposta de segurança está incorreta.",
            use_recovery_method: "Use sua chave de recuperação ou pergunta de segurança para redefinir este grupo.",
            group_name_mismatch: "O nome do grupo não coincide.",
            max_todo_groups: "Só é possível adicionar um grupo de lista de tarefas.",
            max_weather_groups: "Só é possível adicionar um grupo de clima.",
            max_file_groups: "Máximo de 5 janelas de grupo na área de trabalho.",
            cannot_delete_locked: "Desbloqueie este grupo protegido por senha antes de excluí-lo.",
        },
        AppLanguage::En => GroupErrStrings {
            pwd_length: "Password must be between 3 and 64 characters.",
            new_pwd_length: "New password must be between 3 and 64 characters.",
            group_not_found: "Group not found.",
            widget_no_pwd: "Widget groups cannot be password protected.",
            current_pwd_wrong: "Current password is incorrect.",
            pwd_wrong: "Incorrect password.",
            not_protected: "This group is not password protected.",
            no_recovery_key: "No recovery key was configured for this group.",
            invalid_recovery_key: "Invalid recovery key.",
            no_security_question: "No security question was configured for this group.",
            security_answer_wrong: "Security answer is incorrect.",
            use_recovery_method: "Use your recovery key or security question to reset this group.",
            group_name_mismatch: "Group name does not match.",
            max_todo_groups: "Only one To-Do List group can be added.",
            max_weather_groups: "Only one Weather group can be added.",
            max_file_groups: "Maximum 5 desktop group windows allowed.",
            cannot_delete_locked: "Unlock this password-protected group before deleting it.",
        },
    }
}

fn default_group_title(
    kind: DesktopGroupKind,
    has_password: bool,
    file_group_number: usize,
    lang: AppLanguage,
) -> String {
    let (todo, weather, vault, group) = match lang {
        AppLanguage::Tr => ("Yapılacaklar", "Hava Durumu", "Gizli Kasa", "Grup"),
        AppLanguage::En => ("To-Do List", "Weather", "Private Vault", "Group"),
        AppLanguage::De => ("Aufgabenliste", "Wetter", "Privater Tresor", "Gruppe"),
        AppLanguage::Es => ("Lista de tareas", "Clima", "Bóveda privada", "Grupo"),
        AppLanguage::Fr => ("Liste de tâches", "Météo", "Coffre privé", "Groupe"),
        AppLanguage::Pt => ("Lista de tarefas", "Clima", "Cofre privado", "Grupo"),
    };
    match kind {
        DesktopGroupKind::Todo => todo.to_string(),
        DesktopGroupKind::Weather => weather.to_string(),
        DesktopGroupKind::Files if has_password => vault.to_string(),
        DesktopGroupKind::Files => format!("{group} {file_group_number}"),
    }
}

/// Manages Fences-style Desktop Groups, vaulted items, passwords, recovery keys,
/// widgets (To-Do & Weather), templates, and custom profiles.
pub struct DesktopGroupManager {
    storage: Arc<StorageManager>,
    unlocked_ids: Mutex<HashSet<String>>,
}

impl DesktopGroupManager {
    pub fn new(storage: Arc<StorageManager>) -> Self {
        Self {
            storage,
            unlocked_ids: Mutex::new(HashSet::new()),
        }
    }

    pub fn vault_dir(&self) -> PathBuf {
        self.storage.data_dir().join("desktop-vault")
    }

    pub fn is_group_locked(&self, group: &DesktopGroupWindow) -> bool {
        if !group.password_protected.unwrap_or(false) {
            return false;
        }
        self.unlocked_ids
            .lock()
            .map(|set| !set.contains(&group.id))
            .unwrap_or(true)
    }

    pub fn reset_unlocked(&self) {
        if let Ok(mut set) = self.unlocked_ids.lock() {
            set.clear();
        }
    }

    pub fn list_groups(&self) -> Vec<DesktopGroupWindow> {
        self.storage.load_user_data().desktop_groups
    }

    pub fn sanitize_for_renderer(&self, groups: &[DesktopGroupWindow]) -> Vec<DesktopGroupWindow> {
        let unlocked = self
            .unlocked_ids
            .lock()
            .map(|s| s.clone())
            .unwrap_or_default();
        groups
            .iter()
            .map(|g| g.sanitized_for_renderer(unlocked.contains(&g.id)))
            .collect()
    }

    pub fn list_groups_sanitized(&self) -> Vec<DesktopGroupWindow> {
        let raw = self.list_groups();
        self.sanitize_for_renderer(&raw)
    }

    pub fn is_path_inside_locked_group(&self, item_path: &str) -> bool {
        if item_path.is_empty() {
            return false;
        }
        let groups = self.list_groups();
        let is_sys = item_path.starts_with("system://");
        let target_norm = if is_sys {
            item_path.to_ascii_lowercase()
        } else {
            normalize_path_key(Path::new(item_path))
        };
        let vault_root = self.vault_dir();

        for g in &groups {
            if !self.is_group_locked(g) {
                continue;
            }
            if !is_sys {
                let g_vault = normalize_path_key(&vault_root.join(&g.id));
                if target_norm == g_vault || target_norm.starts_with(&format!("{g_vault}\\")) {
                    return true;
                }
            }
            for it in &g.items {
                let cur = if it.current_path.starts_with("system://") {
                    it.current_path.to_ascii_lowercase()
                } else {
                    normalize_path_key(Path::new(&it.current_path))
                };
                if cur == target_norm {
                    return true;
                }
            }
        }
        false
    }

    pub fn create_group(
        &self,
        params: CreateDesktopGroupParams,
        work_area: WorkAreaRect,
        lang: AppLanguage,
    ) -> Result<GroupCreateOutcome, String> {
        let msgs = err_strings(lang);
        let kind = params.kind.unwrap_or(DesktopGroupKind::Files);
        let clean_pwd = if kind == DesktopGroupKind::Files {
            params.password.as_deref().unwrap_or("").trim().to_string()
        } else {
            String::new()
        };
        if !clean_pwd.is_empty() && (clean_pwd.chars().count() < 3 || clean_pwd.chars().count() > 64)
        {
            return Err(msgs.pwd_length.to_string());
        }

        let mut created_out: Option<DesktopGroupWindow> = None;
        let mut recovery_key_out: Option<String> = None;

        let groups = self
            .storage
            .mutate_user_data(|data| {
                let prev = &data.desktop_groups;
                match kind {
                    DesktopGroupKind::Todo => {
                        if prev.iter().filter(|g| g.kind == Some(DesktopGroupKind::Todo)).count()
                            >= MAX_TODO_GROUPS
                        {
                            return Err(crate::storage::StorageError::Validation(
                                msgs.max_todo_groups.into(),
                            ));
                        }
                    }
                    DesktopGroupKind::Weather => {
                        if prev
                            .iter()
                            .filter(|g| g.kind == Some(DesktopGroupKind::Weather))
                            .count()
                            >= MAX_WEATHER_GROUPS
                        {
                            return Err(crate::storage::StorageError::Validation(
                                msgs.max_weather_groups.into(),
                            ));
                        }
                    }
                    DesktopGroupKind::Files => {
                        if prev.iter().filter(|g| !is_widget_group(g)).count() >= MAX_DESKTOP_GROUPS
                        {
                            return Err(crate::storage::StorageError::Validation(
                                msgs.max_file_groups.into(),
                            ));
                        }
                    }
                }

                let default_w = match kind {
                    DesktopGroupKind::Todo => Some(304.0),
                    DesktopGroupKind::Weather => Some(286.0),
                    DesktopGroupKind::Files => None,
                };
                let default_h = match kind {
                    DesktopGroupKind::Todo => Some(344.0),
                    DesktopGroupKind::Weather => Some(236.0),
                    DesktopGroupKind::Files => None,
                };

                let pref_x = params.x.map(|v| {
                    if params.is_screen_point.unwrap_or(false) {
                        (v - f64::from(work_area.x) - 24.0).round()
                    } else {
                        v.round()
                    }
                });
                let pref_y = params.y.map(|v| {
                    if params.is_screen_point.unwrap_or(false) {
                        (v - f64::from(work_area.y) - 18.0).round()
                    } else {
                        v.round()
                    }
                });

                let (x, y, width, height) = pick_non_overlapping_group_coords(
                    prev,
                    LayoutWorkArea {
                        width: f64::from(work_area.width),
                        height: f64::from(work_area.height),
                    },
                    pref_x,
                    pref_y,
                    params.width.or(default_w),
                    params.height.or(default_h),
                );

                let color = params
                    .color
                    .as_deref()
                    .filter(|c| is_valid_hex_color(c))
                    .map(String::from)
                    .unwrap_or_else(|| match kind {
                        DesktopGroupKind::Todo => "#5f9a82".to_string(),
                        DesktopGroupKind::Weather => "#6b8cae".to_string(),
                        DesktopGroupKind::Files => {
                            DESKTOP_GROUP_COLORS[prev.len() % DESKTOP_GROUP_COLORS.len()].to_string()
                        }
                    });

                let now = now_iso();
                let file_num = prev.iter().filter(|g| !is_widget_group(g)).count() + 1;
                let default_title =
                    default_group_title(kind, !clean_pwd.is_empty(), file_num, lang);
                let title: String = params
                    .title
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or(&default_title)
                    .chars()
                    .take(48)
                    .collect();

                let mut appearance = params.appearance.sanitize();
                if appearance.blur_enabled.is_none() {
                    appearance.blur_enabled = Some(true);
                }

                let (
                    password_protected,
                    password_hash,
                    password_salt,
                    recovery_key_hash,
                    recovery_key_salt,
                    security_question,
                    security_answer_hash,
                    security_answer_salt,
                ) = if !clean_pwd.is_empty() {
                    let pair = hash_group_password(&clean_pwd, None)
                        .map_err(|e| crate::storage::StorageError::Validation(e.to_string()))?;
                    let rec_key = generate_recovery_key();
                    let rec_pair = hash_group_password(&normalize_recovery_secret(&rec_key), None)
                        .map_err(|e| crate::storage::StorageError::Validation(e.to_string()))?;
                    recovery_key_out = Some(rec_key);

                    let clean_q: String = params
                        .security_question
                        .as_deref()
                        .unwrap_or("")
                        .trim()
                        .chars()
                        .take(120)
                        .collect();
                    let clean_a =
                        normalize_security_answer(params.security_answer.as_deref().unwrap_or(""));
                    let (sq, sah, sas) = if !clean_q.is_empty() && !clean_a.is_empty() {
                        let ans = hash_group_password(&clean_a, None).map_err(|e| {
                            crate::storage::StorageError::Validation(e.to_string())
                        })?;
                        (Some(clean_q), Some(ans.hash), Some(ans.salt))
                    } else {
                        (None, None, None)
                    };
                    (
                        Some(true),
                        Some(pair.hash),
                        Some(pair.salt),
                        Some(rec_pair.hash),
                        Some(rec_pair.salt),
                        sq,
                        sah,
                        sas,
                    )
                } else {
                    (None, None, None, None, None, None, None, None)
                };

                let created = DesktopGroupWindow {
                    id: format!("dgrp-{}-{}", Utc::now().timestamp_millis(), random_hex(3)),
                    title,
                    kind: Some(kind),
                    x,
                    y,
                    anchor_x: Some(x),
                    anchor_y: Some(y),
                    width,
                    height,
                    color,
                    bg_opacity: params.bg_opacity.unwrap_or(0.72).clamp(0.15, 0.95),
                    locked: false,
                    collapsed: false,
                    appearance,
                    match_groups: params.match_groups.filter(|m| !m.is_empty()),
                    is_fallback: None,
                    items: Vec::new(),
                    todo_items: (kind == DesktopGroupKind::Todo).then(Vec::new),
                    weather_config: (kind == DesktopGroupKind::Weather).then(|| {
                        DesktopWeatherConfig {
                            mode: DesktopWeatherMode::Manual,
                            auto_location_consent: Some(false),
                            city: String::new(),
                            country: None,
                            latitude: None,
                            longitude: None,
                            unit: DesktopWeatherUnit::C,
                        }
                    }),
                    password_protected,
                    password_hash,
                    password_salt,
                    recovery_key_hash,
                    recovery_key_salt,
                    security_question,
                    security_answer_hash,
                    security_answer_salt,
                    has_recovery: None,
                    is_password_locked: None,
                    hidden_item_count: None,
                    created_at: now.clone(),
                    updated_at: now,
                };

                if created.password_protected.unwrap_or(false) {
                    if let Ok(mut set) = self.unlocked_ids.lock() {
                        set.insert(created.id.clone());
                    }
                }
                created_out = Some(created.clone());
                data.desktop_groups.push(created);
                Ok(data.desktop_groups.clone())
            })
            .map_err(|e| e.to_string())?;

        Ok(GroupCreateOutcome {
            group: created_out.expect("created group must exist"),
            groups,
            recovery_key: recovery_key_out,
        })
    }

    pub fn update_group(
        &self,
        group_id: &str,
        patch: DesktopGroupUpdatePatch,
        work_area: Option<LayoutWorkArea>,
    ) -> Result<Vec<DesktopGroupWindow>, String> {
        let bounds = LayoutWorkArea {
            width: work_area.map(|w| w.width).unwrap_or(1920.0).max(400.0),
            height: work_area.map(|w| w.height).unwrap_or(1032.0).max(300.0),
        };

        self.storage
            .mutate_user_data(|data| {
                let Some(orig) = data.desktop_groups.iter().find(|g| g.id == group_id).cloned()
                else {
                    return Ok(data.desktop_groups.clone());
                };

                let is_move = patch.x.is_some() || patch.y.is_some();
                let is_resize = patch.width.is_some() || patch.height.is_some();
                let is_collapse_toggle = patch.collapsed.is_some_and(|c| c != orig.collapsed);
                let now = now_iso();

                let mut next_list: Vec<DesktopGroupWindow> = data
                    .desktop_groups
                    .iter()
                    .map(|g| {
                        if g.id != group_id {
                            return g.clone();
                        }
                        let mut u = g.clone();
                        if let Some(ref title) = patch.title {
                            let clean: String = title.trim().chars().take(48).collect();
                            if !clean.is_empty() {
                                u.title = clean;
                            }
                        }
                        if let Some(ref color) = patch.color {
                            if is_valid_hex_color(color) {
                                u.color = color.clone();
                            }
                        }
                        if let Some(op) = patch.bg_opacity {
                            if op.is_finite() {
                                u.bg_opacity = op.clamp(0.15, 0.95);
                            }
                        }
                        apply_appearance_patch(&mut u.appearance, &patch.appearance);
                        if let Some(ref mg) = patch.match_groups {
                            u.match_groups = Some(mg.clone());
                        }
                        if let Some(locked) = patch.locked {
                            u.locked = locked;
                        }
                        if let Some(collapsed) = patch.collapsed {
                            u.collapsed = collapsed;
                        }
                        u.updated_at = now.clone();
                        u
                    })
                    .collect();

                if is_move {
                    let desired_x = patch
                        .x
                        .filter(|v| v.is_finite())
                        .map(f64::round)
                        .unwrap_or(orig.x);
                    let desired_y = patch
                        .y
                        .filter(|v| v.is_finite())
                        .map(f64::round)
                        .unwrap_or(orig.y);
                    let (rx, ry) = resolve_group_drag_position(
                        &next_list,
                        group_id,
                        desired_x,
                        desired_y,
                        bounds,
                        orig.x,
                        orig.y,
                        false,
                    );
                    if let Some(g) = next_list.iter_mut().find(|g| g.id == group_id) {
                        g.x = rx;
                        g.y = ry;
                        g.anchor_x = Some(rx);
                        g.anchor_y = Some(ry);
                    }
                }

                if is_resize {
                    let desired_w = patch
                        .width
                        .filter(|v| v.is_finite())
                        .map(|v| v.round().max(220.0))
                        .unwrap_or(orig.width);
                    let desired_h = patch
                        .height
                        .filter(|v| v.is_finite())
                        .map(|v| v.round().max(150.0))
                        .unwrap_or(orig.height);
                    let (_, _, resized_groups) =
                        resolve_group_resize(&next_list, group_id, desired_w, desired_h, bounds, false);
                    next_list = resized_groups;
                } else if is_collapse_toggle {
                    next_list = resolve_desktop_group_reflow(&next_list, bounds, Some(group_id));
                }

                data.desktop_groups = next_list;
                Ok(data.desktop_groups.clone())
            })
            .map_err(|e| e.to_string())
    }

    pub fn apply_style_to_all(
        &self,
        source_group_id: &str,
    ) -> Result<GroupStyleApplyOutcome, String> {
        let mut previous_by_group_id = HashMap::new();
        let mut applied_patch = DesktopGroupUpdatePatch::default();
        let mut updated_count = 0usize;

        let groups = self
            .storage
            .mutate_user_data(|data| {
                let Some(source) = data
                    .desktop_groups
                    .iter()
                    .find(|g| g.id == source_group_id)
                    .cloned()
                else {
                    return Ok(data.desktop_groups.clone());
                };
                let resolved = resolve_group_appearance(&source.appearance);
                let shared_appearance = DesktopGroupAppearanceFields {
                    surface_theme: Some(resolved.surface_theme),
                    blur_enabled: Some(resolved.blur_enabled),
                    blur_strength: Some(resolved.blur_strength),
                    corner_radius: Some(resolved.corner_radius),
                    border_style: Some(resolved.border_style),
                    shadow_style: Some(resolved.shadow_style),
                    header_style: Some(resolved.header_style),
                    title_align: Some(resolved.title_align),
                    header_icon: None,
                    show_item_count: Some(resolved.show_item_count),
                    view_mode: Some(resolved.view_mode),
                    icon_size: Some(resolved.icon_size),
                    label_lines: Some(resolved.label_lines),
                    sort_order: Some(resolved.sort_order),
                };
                applied_patch = DesktopGroupUpdatePatch {
                    bg_opacity: Some(source.bg_opacity),
                    appearance: shared_appearance.clone(),
                    ..Default::default()
                };
                let now = now_iso();

                for g in &mut data.desktop_groups {
                    if g.id == source_group_id {
                        continue;
                    }
                    let before_res = resolve_group_appearance(&g.appearance);
                    let before_app = DesktopGroupAppearanceFields {
                        surface_theme: Some(before_res.surface_theme),
                        blur_enabled: Some(before_res.blur_enabled),
                        blur_strength: Some(before_res.blur_strength),
                        corner_radius: Some(before_res.corner_radius),
                        border_style: Some(before_res.border_style),
                        shadow_style: Some(before_res.shadow_style),
                        header_style: Some(before_res.header_style),
                        title_align: Some(before_res.title_align),
                        header_icon: None,
                        show_item_count: Some(before_res.show_item_count),
                        view_mode: Some(before_res.view_mode),
                        icon_size: Some(before_res.icon_size),
                        label_lines: Some(before_res.label_lines),
                        sort_order: Some(before_res.sort_order),
                    };
                    if (g.bg_opacity - source.bg_opacity).abs() < f64::EPSILON
                        && before_app == shared_appearance
                    {
                        continue;
                    }
                    previous_by_group_id.insert(
                        g.id.clone(),
                        DesktopGroupUpdatePatch {
                            bg_opacity: Some(g.bg_opacity),
                            appearance: before_app,
                            ..Default::default()
                        },
                    );
                    g.bg_opacity = source.bg_opacity;
                    apply_appearance_patch(&mut g.appearance, &shared_appearance);
                    g.updated_at = now.clone();
                    updated_count += 1;
                }
                Ok(data.desktop_groups.clone())
            })
            .map_err(|e| e.to_string())?;

        Ok(GroupStyleApplyOutcome {
            groups,
            updated_count,
            previous_by_group_id,
            applied_patch,
        })
    }

    pub fn restore_styles_batch(
        &self,
        patches_by_group_id: &HashMap<String, DesktopGroupUpdatePatch>,
    ) -> Result<Vec<DesktopGroupWindow>, String> {
        let now = now_iso();
        self.storage
            .mutate_user_data(|data| {
                for g in &mut data.desktop_groups {
                    if let Some(patch) = patches_by_group_id.get(&g.id) {
                        if let Some(op) = patch.bg_opacity {
                            if op.is_finite() {
                                g.bg_opacity = op.clamp(0.15, 0.95);
                            }
                        }
                        apply_appearance_patch(&mut g.appearance, &patch.appearance);
                        g.updated_at = now.clone();
                    }
                }
                Ok(data.desktop_groups.clone())
            })
            .map_err(|e| e.to_string())
    }

    #[allow(clippy::too_many_arguments)]
    pub fn add_items(
        &self,
        group_id: &str,
        file_paths: &[String],
        user_desktop: &Path,
        public_desktop: Option<&Path>,
        insert_at_start: bool,
        expand_on_add: bool,
    ) -> Result<GroupAddItemsOutcome, String> {
        let vault_root = self.vault_dir().join(group_id);
        let mut added_count = 0usize;
        let mut skipped_count = 0usize;
        let mut added_items = Vec::new();

        let groups = self
            .storage
            .mutate_user_data(|data| {
                let Some(target_idx) = data.desktop_groups.iter().position(|g| g.id == group_id)
                else {
                    return Ok(data.desktop_groups.clone());
                };
                if self.is_group_locked(&data.desktop_groups[target_idx])
                    || is_widget_group(&data.desktop_groups[target_idx])
                {
                    return Ok(data.desktop_groups.clone());
                }

                let mut existing_keys = HashSet::new();
                for g in &data.desktop_groups {
                    for it in &g.items {
                        if !it.current_path.is_empty() {
                            existing_keys.insert(normalize_path_key(Path::new(&it.current_path)));
                        }
                        if it.storage_mode == DesktopGroupItemStorageMode::Reference
                            && !it.original_path.is_empty()
                        {
                            existing_keys.insert(normalize_path_key(Path::new(&it.original_path)));
                        }
                    }
                }

                let mut newly_added = Vec::new();
                for raw in file_paths {
                    let clean = raw.trim();
                    if clean.is_empty() {
                        continue;
                    }
                    let resolved = PathBuf::from(clean);
                    let base_name = resolved
                        .file_name()
                        .and_then(|s| s.to_str())
                        .unwrap_or("")
                        .to_string();
                    if base_name.is_empty()
                        || IGNORED_DESKTOP_NAMES.contains(&base_name.to_ascii_lowercase().as_str())
                    {
                        skipped_count += 1;
                        continue;
                    }

                    let norm_key = normalize_path_key(&resolved);
                    if existing_keys.contains(&norm_key) {
                        skipped_count += 1;
                        continue;
                    }

                    let meta = match fs::metadata(&resolved).or_else(|_| fs::symlink_metadata(&resolved)) {
                        Ok(m) => m,
                        Err(_) => {
                            skipped_count += 1;
                            continue;
                        }
                    };

                    let is_dir = meta.is_dir();
                    let ext = if is_dir {
                        String::new()
                    } else {
                        resolved
                            .extension()
                            .and_then(|e| e.to_str())
                            .unwrap_or("")
                            .to_ascii_lowercase()
                    };
                    let display_name = if !is_dir && matches!(ext.as_str(), "lnk" | "url" | "appref-ms") {
                        resolved
                            .file_stem()
                            .and_then(|s| s.to_str())
                            .unwrap_or(&base_name)
                            .to_string()
                    } else {
                        base_name.clone()
                    };

                    let mut current_path = resolved.clone();
                    let mut storage_mode = DesktopGroupItemStorageMode::Reference;
                    let is_user_desktop = is_direct_child_of_dir(&resolved, user_desktop);
                    let is_pub_desktop =
                        public_desktop.is_some_and(|pub_d| is_direct_child_of_dir(&resolved, pub_d));

                    if is_user_desktop || is_pub_desktop {
                        let _ = fs::create_dir_all(&vault_root);
                        let dest = resolve_non_colliding_path(&vault_root, &base_name, is_dir);
                        if move_entry_safely(&resolved, &dest).is_ok() {
                            current_path = dest;
                            storage_mode = DesktopGroupItemStorageMode::Vaulted;
                        }
                    }

                    let new_item = DesktopGroupItem {
                        id: format!("ditem-{}-{}", Utc::now().timestamp_millis(), random_hex(3)),
                        name: display_name,
                        current_path: current_path.to_string_lossy().into_owned(),
                        original_path: resolved.to_string_lossy().into_owned(),
                        storage_mode,
                        system_icon_id: None,
                        is_directory: is_dir,
                        extension: ext,
                        added_at: now_iso(),
                    };

                    existing_keys.insert(norm_key);
                    existing_keys.insert(normalize_path_key(&current_path));
                    newly_added.push(new_item);
                    added_count += 1;
                }

                if newly_added.is_empty() {
                    return Ok(data.desktop_groups.clone());
                }

                added_items = newly_added.clone();
                let target = &mut data.desktop_groups[target_idx];
                if insert_at_start {
                    let mut combined = newly_added;
                    combined.append(&mut target.items);
                    target.items = combined;
                } else {
                    target.items.extend(newly_added);
                }
                if expand_on_add {
                    target.collapsed = false;
                }
                target.updated_at = now_iso();
                Ok(data.desktop_groups.clone())
            })
            .map_err(|e| e.to_string())?;

        Ok(GroupAddItemsOutcome {
            added_count,
            skipped_count,
            added_items,
            groups,
        })
    }

    pub fn add_system_icons(
        &self,
        group_id: &str,
        icon_ids: &[SystemDesktopIconId],
        lang: AppLanguage,
        insert_at_start: bool,
        expand_on_add: bool,
    ) -> Result<GroupAddSystemIconsOutcome, String> {
        let mut added_ids = Vec::new();
        let groups = self
            .storage
            .mutate_user_data(|data| {
                let Some(target_idx) = data.desktop_groups.iter().position(|g| g.id == group_id)
                else {
                    return Ok(data.desktop_groups.clone());
                };
                if self.is_group_locked(&data.desktop_groups[target_idx])
                    || is_widget_group(&data.desktop_groups[target_idx])
                {
                    return Ok(data.desktop_groups.clone());
                }

                let mut existing_sys = HashSet::new();
                for g in &data.desktop_groups {
                    for it in &g.items {
                        if it.storage_mode == DesktopGroupItemStorageMode::System {
                            if let Some(sid) = it.system_icon_id {
                                existing_sys.insert(sid);
                            }
                        }
                    }
                }

                let mut newly_added = Vec::new();
                for &id in icon_ids {
                    if !existing_sys.insert(id) {
                        continue;
                    }
                    let meta = system_icon_meta(id);
                    let slug = system_icon_id_slug(id);
                    added_ids.push(id);
                    newly_added.push(DesktopGroupItem {
                        id: format!("dsys-{slug}-{}", random_hex(2)),
                        name: get_system_icon_label(id, lang).to_string(),
                        current_path: format!("system://{slug}"),
                        original_path: format!("::{}", meta.clsid),
                        storage_mode: DesktopGroupItemStorageMode::System,
                        system_icon_id: Some(id),
                        is_directory: false,
                        extension: String::new(),
                        added_at: now_iso(),
                    });
                }

                if newly_added.is_empty() {
                    return Ok(data.desktop_groups.clone());
                }

                let target = &mut data.desktop_groups[target_idx];
                if insert_at_start {
                    let mut combined = newly_added;
                    combined.append(&mut target.items);
                    target.items = combined;
                } else {
                    target.items.extend(newly_added);
                }
                if expand_on_add {
                    target.collapsed = false;
                }
                target.updated_at = now_iso();
                Ok(data.desktop_groups.clone())
            })
            .map_err(|e| e.to_string())?;

        Ok(GroupAddSystemIconsOutcome {
            added_count: added_ids.len(),
            added_ids,
            groups,
        })
    }

    /// Pulls system desktop icons into `group_id`.
    /// - When `requested_ids` is `Some` and non-empty, pulls those specific icons (relocating any
    ///   that currently live in other *unlocked* groups, never touching password-locked vaults).
    /// - When `requested_ids` is `None` ("Pull System Icons Here"), pulls:
    ///   1. all `desktop_visible_ids` currently shown on the Windows desktop, AND
    ///   2. any system icons currently held in other *unlocked* Kapsül groups (moving them here).
    ///   3. If neither (1) nor (2) yields any icons (e.g. Windows hid them in Settings), adds any
    ///      standard Windows system icons not yet in `group_id` or a locked group.
    pub fn pull_system_icons(
        &self,
        group_id: &str,
        requested_ids: Option<&[SystemDesktopIconId]>,
        desktop_visible_ids: &[SystemDesktopIconId],
        lang: AppLanguage,
        insert_at_start: bool,
        expand_on_add: bool,
    ) -> Result<GroupAddSystemIconsOutcome, String> {
        let mut added_ids = Vec::new();
        let groups = self
            .storage
            .mutate_user_data(|data| {
                let Some(target_idx) = data.desktop_groups.iter().position(|g| g.id == group_id)
                else {
                    return Ok(data.desktop_groups.clone());
                };
                if self.is_group_locked(&data.desktop_groups[target_idx])
                    || is_widget_group(&data.desktop_groups[target_idx])
                {
                    return Ok(data.desktop_groups.clone());
                }

                let mut locked_sys = HashSet::new();
                let mut target_sys = HashSet::new();
                let mut other_unlocked_sys = Vec::new();

                for (idx, g) in data.desktop_groups.iter().enumerate() {
                    let is_locked = self.is_group_locked(g);
                    for it in &g.items {
                        if it.storage_mode == DesktopGroupItemStorageMode::System {
                            if let Some(sid) = it.system_icon_id {
                                if idx == target_idx {
                                    target_sys.insert(sid);
                                } else if is_locked {
                                    locked_sys.insert(sid);
                                } else if !other_unlocked_sys.contains(&sid) {
                                    other_unlocked_sys.push(sid);
                                }
                            }
                        }
                    }
                }

                let mut candidates: Vec<SystemDesktopIconId> = Vec::new();
                let push_unique = |list: &mut Vec<SystemDesktopIconId>, id: SystemDesktopIconId| {
                    if !locked_sys.contains(&id)
                        && !target_sys.contains(&id)
                        && !list.contains(&id)
                    {
                        list.push(id);
                    }
                };

                if let Some(explicit) = requested_ids.filter(|ids| !ids.is_empty()) {
                    for &id in explicit {
                        push_unique(&mut candidates, id);
                    }
                } else {
                    for &id in desktop_visible_ids {
                        push_unique(&mut candidates, id);
                    }
                    for &id in &other_unlocked_sys {
                        push_unique(&mut candidates, id);
                    }
                    if candidates.is_empty() {
                        for meta in &SYSTEM_DESKTOP_ICONS {
                            push_unique(&mut candidates, meta.id);
                        }
                    }
                }

                if candidates.is_empty() {
                    return Ok(data.desktop_groups.clone());
                }

                let now = now_iso();
                let candidate_set: HashSet<SystemDesktopIconId> =
                    candidates.iter().copied().collect();

                // Remove any relocated system icons from other unlocked groups
                for (idx, g) in data.desktop_groups.iter_mut().enumerate() {
                    if idx == target_idx || self.is_group_locked(g) {
                        continue;
                    }
                    let before = g.items.len();
                    g.items.retain(|it| {
                        !(it.storage_mode == DesktopGroupItemStorageMode::System
                            && it
                                .system_icon_id
                                .is_some_and(|sid| candidate_set.contains(&sid)))
                    });
                    if g.items.len() != before {
                        g.updated_at = now.clone();
                    }
                }

                let mut newly_added = Vec::new();
                for id in candidates {
                    let meta = system_icon_meta(id);
                    let slug = system_icon_id_slug(id);
                    added_ids.push(id);
                    newly_added.push(DesktopGroupItem {
                        id: format!("dsys-{slug}-{}", random_hex(2)),
                        name: get_system_icon_label(id, lang).to_string(),
                        current_path: format!("system://{slug}"),
                        original_path: format!("::{}", meta.clsid),
                        storage_mode: DesktopGroupItemStorageMode::System,
                        system_icon_id: Some(id),
                        is_directory: false,
                        extension: String::new(),
                        added_at: now.clone(),
                    });
                }

                let target = &mut data.desktop_groups[target_idx];
                if insert_at_start {
                    let mut combined = newly_added;
                    combined.append(&mut target.items);
                    target.items = combined;
                } else {
                    target.items.extend(newly_added);
                }
                if expand_on_add {
                    target.collapsed = false;
                }
                target.updated_at = now;
                Ok(data.desktop_groups.clone())
            })
            .map_err(|e| e.to_string())?;

        Ok(GroupAddSystemIconsOutcome {
            added_count: added_ids.len(),
            added_ids,
            groups,
        })
    }

    pub fn refresh_groups(&self) -> Result<Vec<DesktopGroupWindow>, String> {
        let current = self.list_groups();
        let mut dead_by_group: HashMap<String, HashSet<String>> = HashMap::new();
        for g in &current {
            for item in &g.items {
                if matches!(
                    item.storage_mode,
                    DesktopGroupItemStorageMode::System | DesktopGroupItemStorageMode::Vaulted
                ) {
                    continue;
                }
                if !Path::new(&item.current_path).exists() {
                    dead_by_group
                        .entry(g.id.clone())
                        .or_default()
                        .insert(item.id.clone());
                }
            }
        }
        if dead_by_group.is_empty() {
            return Ok(current);
        }

        self.storage
            .mutate_user_data(|data| {
                let now = now_iso();
                for g in &mut data.desktop_groups {
                    if let Some(dead) = dead_by_group.get(&g.id) {
                        let before = g.items.len();
                        g.items.retain(|it| !dead.contains(&it.id));
                        if g.items.len() != before {
                            g.updated_at = now.clone();
                        }
                    }
                }
                Ok(data.desktop_groups.clone())
            })
            .map_err(|e| e.to_string())
    }

    pub fn remove_item(
        &self,
        group_id: &str,
        item_id: &str,
        user_desktop: &Path,
    ) -> Result<GroupRemoveItemOutcome, String> {
        let mut restored_to_desktop = false;
        let mut restored_path = None;
        let mut removed_item = None;
        let mut restored_system_id = None;
        let mut failed = false;

        let groups = self
            .storage
            .mutate_user_data(|data| {
                let Some(g_idx) = data.desktop_groups.iter().position(|g| g.id == group_id) else {
                    return Ok(data.desktop_groups.clone());
                };
                if self.is_group_locked(&data.desktop_groups[g_idx]) {
                    return Ok(data.desktop_groups.clone());
                }
                let Some(item) = data.desktop_groups[g_idx]
                    .items
                    .iter()
                    .find(|i| i.id == item_id)
                    .cloned()
                else {
                    return Ok(data.desktop_groups.clone());
                };

                match item.storage_mode {
                    DesktopGroupItemStorageMode::Vaulted => {
                        match restore_vaulted_item_to_desktop(&item, user_desktop) {
                            Ok(Some(dest)) => {
                                restored_to_desktop = true;
                                restored_path = Some(dest.to_string_lossy().into_owned());
                            }
                            Ok(None) => {
                                restored_to_desktop = false;
                            }
                            Err(_) => {
                                restored_to_desktop = false;
                            }
                        }
                        if !restored_to_desktop && Path::new(&item.current_path).exists() {
                            failed = true;
                            return Ok(data.desktop_groups.clone());
                        }
                    }
                    DesktopGroupItemStorageMode::System => {
                        restored_system_id = item.system_icon_id;
                        restored_to_desktop = true;
                    }
                    DesktopGroupItemStorageMode::Reference => {
                        restored_path = Some(item.current_path.clone());
                    }
                }

                removed_item = Some(item);
                let target = &mut data.desktop_groups[g_idx];
                target.items.retain(|i| i.id != item_id);
                target.updated_at = now_iso();
                Ok(data.desktop_groups.clone())
            })
            .map_err(|e| e.to_string())?;

        Ok(GroupRemoveItemOutcome {
            restored_to_desktop,
            restored_path,
            removed_item,
            restored_system_id,
            failed,
            groups,
        })
    }

    pub fn move_item(
        &self,
        from_group_id: &str,
        to_group_id: &str,
        item_id: &str,
        target_index: Option<usize>,
    ) -> Result<Vec<DesktopGroupWindow>, String> {
        let vault_root = self.vault_dir();
        self.storage
            .mutate_user_data(|data| {
                let Some(src_idx) = data.desktop_groups.iter().position(|g| g.id == from_group_id)
                else {
                    return Ok(data.desktop_groups.clone());
                };
                let Some(dst_idx) = data.desktop_groups.iter().position(|g| g.id == to_group_id)
                else {
                    return Ok(data.desktop_groups.clone());
                };
                if self.is_group_locked(&data.desktop_groups[src_idx])
                    || self.is_group_locked(&data.desktop_groups[dst_idx])
                    || is_widget_group(&data.desktop_groups[src_idx])
                    || is_widget_group(&data.desktop_groups[dst_idx])
                {
                    return Ok(data.desktop_groups.clone());
                }
                let Some(item_pos) = data.desktop_groups[src_idx]
                    .items
                    .iter()
                    .position(|i| i.id == item_id)
                else {
                    return Ok(data.desktop_groups.clone());
                };

                let mut moved_item = data.desktop_groups[src_idx].items.remove(item_pos);
                if from_group_id != to_group_id
                    && moved_item.storage_mode == DesktopGroupItemStorageMode::Vaulted
                {
                    let dst_vault = vault_root.join(to_group_id);
                    let src_path = Path::new(&moved_item.current_path);
                    let file_name = src_path
                        .file_name()
                        .and_then(|s| s.to_str())
                        .unwrap_or(&moved_item.name);
                    let dest =
                        resolve_non_colliding_path(&dst_vault, file_name, moved_item.is_directory);
                    if move_entry_safely(src_path, &dest).is_ok() {
                        moved_item.current_path = dest.to_string_lossy().into_owned();
                        let _ = fs::remove_dir(vault_root.join(from_group_id));
                    }
                }

                let now = now_iso();
                if from_group_id == to_group_id {
                    let g = &mut data.desktop_groups[src_idx];
                    let idx = target_index.unwrap_or(0).min(g.items.len());
                    g.items.insert(idx, moved_item);
                    if g.appearance
                        .sort_order
                        .is_some_and(|s| s != DesktopGroupSortOrder::Manual)
                    {
                        g.appearance.sort_order = Some(DesktopGroupSortOrder::Manual);
                    }
                    g.updated_at = now;
                } else {
                    data.desktop_groups[src_idx].updated_at = now.clone();
                    let dst = &mut data.desktop_groups[dst_idx];
                    let idx = target_index.unwrap_or(0).min(dst.items.len());
                    dst.items.insert(idx, moved_item);
                    dst.collapsed = false;
                    dst.updated_at = now;
                }
                Ok(data.desktop_groups.clone())
            })
            .map_err(|e| e.to_string())
    }

    pub fn restore_deleted_group_snapshot(
        &self,
        mut snapshot: DesktopGroupWindow,
    ) -> Result<Vec<DesktopGroupWindow>, String> {
        self.storage
            .mutate_user_data(|data| {
                if data.desktop_groups.iter().any(|g| g.id == snapshot.id) {
                    return Ok(data.desktop_groups.clone());
                }
                if snapshot.password_protected.unwrap_or(false) {
                    if let Ok(mut set) = self.unlocked_ids.lock() {
                        set.insert(snapshot.id.clone());
                    }
                }
                snapshot.items.clear();
                snapshot.updated_at = now_iso();
                data.desktop_groups.push(snapshot);
                Ok(data.desktop_groups.clone())
            })
            .map_err(|e| e.to_string())
    }

    pub fn delete_group(
        &self,
        group_id: &str,
        user_desktop: &Path,
        lang: AppLanguage,
    ) -> Result<GroupDeleteOutcome, String> {
        let msgs = err_strings(lang);
        let vault_root = self.vault_dir();
        let mut restored_count = 0usize;
        let mut failed_count = 0usize;
        let mut restored_entries = Vec::new();
        let mut deleted_group = None;
        let mut restored_system_ids = Vec::new();

        let groups = self
            .storage
            .mutate_user_data(|data| {
                let Some(idx) = data.desktop_groups.iter().position(|g| g.id == group_id) else {
                    return Ok(data.desktop_groups.clone());
                };
                if self.is_group_locked(&data.desktop_groups[idx]) {
                    return Err(crate::storage::StorageError::Validation(
                        msgs.cannot_delete_locked.into(),
                    ));
                }

                let target = data.desktop_groups[idx].clone();
                let mut stranded = Vec::new();

                for item in &target.items {
                    match item.storage_mode {
                        DesktopGroupItemStorageMode::Vaulted => {
                            if let Ok(Some(dest)) =
                                restore_vaulted_item_to_desktop(item, user_desktop)
                            {
                                restored_count += 1;
                                restored_entries.push((
                                    item.clone(),
                                    Some(dest.to_string_lossy().into_owned()),
                                ));
                                continue;
                            }
                            if Path::new(&item.current_path).exists() {
                                failed_count += 1;
                                stranded.push(item.clone());
                            }
                        }
                        DesktopGroupItemStorageMode::System => {
                            if let Some(sid) = item.system_icon_id {
                                restored_system_ids.push(sid);
                                restored_count += 1;
                                restored_entries.push((item.clone(), None));
                            }
                        }
                        DesktopGroupItemStorageMode::Reference => {
                            restored_entries
                                .push((item.clone(), Some(item.current_path.clone())));
                        }
                    }
                }

                if !stranded.is_empty() {
                    data.desktop_groups[idx].items = stranded;
                    data.desktop_groups[idx].updated_at = now_iso();
                    return Ok(data.desktop_groups.clone());
                }

                deleted_group = Some(target);
                if let Ok(mut set) = self.unlocked_ids.lock() {
                    set.remove(group_id);
                }
                let _ = fs::remove_dir(vault_root.join(group_id));
                data.desktop_groups.remove(idx);
                Ok(data.desktop_groups.clone())
            })
            .map_err(|e| e.to_string())?;

        Ok(GroupDeleteOutcome {
            restored_count,
            failed_count,
            restored_entries,
            deleted_group,
            restored_system_ids,
            groups,
        })
    }

    pub fn restore_all(
        &self,
        clear_groups: bool,
        preserve_private_groups: bool,
        user_desktop: &Path,
    ) -> Result<GroupRestoreAllOutcome, String> {
        let vault_root = self.vault_dir();
        let mut restored_count = 0usize;
        let mut failed_count = 0usize;
        let mut restored_entries = Vec::new();
        let mut cleared_groups = Vec::new();
        let mut restored_system_ids = Vec::new();

        let groups = self
            .storage
            .mutate_user_data(|data| {
                let mut next_groups = Vec::new();
                for g in &data.desktop_groups {
                    if self.is_group_locked(g)
                        || (preserve_private_groups && g.password_protected.unwrap_or(false))
                    {
                        next_groups.push(g.clone());
                        continue;
                    }

                    let mut remaining = Vec::new();
                    for item in &g.items {
                        match item.storage_mode {
                            DesktopGroupItemStorageMode::Vaulted => {
                                if let Ok(Some(dest)) =
                                    restore_vaulted_item_to_desktop(item, user_desktop)
                                {
                                    restored_count += 1;
                                    restored_entries.push((
                                        g.id.clone(),
                                        item.clone(),
                                        Some(dest.to_string_lossy().into_owned()),
                                    ));
                                    continue;
                                }
                                if Path::new(&item.current_path).exists() {
                                    failed_count += 1;
                                    remaining.push(item.clone());
                                }
                            }
                            DesktopGroupItemStorageMode::System => {
                                if let Some(sid) = item.system_icon_id {
                                    restored_system_ids.push(sid);
                                    restored_count += 1;
                                    restored_entries.push((g.id.clone(), item.clone(), None));
                                }
                            }
                            DesktopGroupItemStorageMode::Reference => {
                                if clear_groups {
                                    restored_entries.push((
                                        g.id.clone(),
                                        item.clone(),
                                        Some(item.current_path.clone()),
                                    ));
                                } else {
                                    remaining.push(item.clone());
                                }
                            }
                        }
                    }

                    let _ = fs::remove_dir(vault_root.join(&g.id));
                    if clear_groups && remaining.is_empty() {
                        cleared_groups.push(g.clone());
                    } else {
                        let mut updated = g.clone();
                        updated.items = remaining;
                        updated.updated_at = now_iso();
                        next_groups.push(updated);
                    }
                }
                data.desktop_groups = next_groups;
                Ok(data.desktop_groups.clone())
            })
            .map_err(|e| e.to_string())?;

        Ok(GroupRestoreAllOutcome {
            restored_count,
            failed_count,
            restored_entries,
            cleared_groups,
            restored_system_ids,
            groups,
        })
    }

    pub fn set_password(
        &self,
        group_id: &str,
        new_password: &str,
        current_password: Option<&str>,
        security_question: Option<&str>,
        security_answer: Option<&str>,
        lang: AppLanguage,
    ) -> GroupPasswordOutcome {
        let msgs = err_strings(lang);
        let clean_new = new_password.trim();
        if clean_new.chars().count() < 3 || clean_new.chars().count() > 64 {
            return GroupPasswordOutcome {
                ok: false,
                error: Some(msgs.pwd_length.to_string()),
                recovery_key: None,
                groups: self.list_groups(),
            };
        }

        let mut err_msg: Option<String> = None;
        let mut generated_key: Option<String> = None;

        let groups = self
            .storage
            .mutate_user_data(|data| {
                let Some(target) = data.desktop_groups.iter_mut().find(|g| g.id == group_id) else {
                    err_msg = Some(msgs.group_not_found.to_string());
                    return Ok(data.desktop_groups.clone());
                };
                if is_widget_group(target) {
                    err_msg = Some(msgs.widget_no_pwd.to_string());
                    return Ok(data.desktop_groups.clone());
                }
                if target.password_protected.unwrap_or(false) {
                    if let (Some(h), Some(s)) = (&target.password_hash, &target.password_salt) {
                        if !verify_group_password(current_password.unwrap_or("").trim(), h, s) {
                            err_msg = Some(msgs.current_pwd_wrong.to_string());
                            return Ok(data.desktop_groups.clone());
                        }
                    }
                }

                let Ok(pwd_pair) = hash_group_password(clean_new, None) else {
                    err_msg = Some("Hash generation failed.".into());
                    return Ok(data.desktop_groups.clone());
                };
                let rec_key = generate_recovery_key();
                let Ok(rec_pair) = hash_group_password(&normalize_recovery_secret(&rec_key), None)
                else {
                    err_msg = Some("Recovery key hash failed.".into());
                    return Ok(data.desktop_groups.clone());
                };
                generated_key = Some(rec_key);

                let clean_q: String = security_question
                    .unwrap_or("")
                    .trim()
                    .chars()
                    .take(120)
                    .collect();
                let clean_a = normalize_security_answer(security_answer.unwrap_or(""));
                if !clean_q.is_empty() && !clean_a.is_empty() {
                    if let Ok(ans_pair) = hash_group_password(&clean_a, None) {
                        target.security_question = Some(clean_q);
                        target.security_answer_hash = Some(ans_pair.hash);
                        target.security_answer_salt = Some(ans_pair.salt);
                    }
                }

                target.password_protected = Some(true);
                target.password_hash = Some(pwd_pair.hash);
                target.password_salt = Some(pwd_pair.salt);
                target.recovery_key_hash = Some(rec_pair.hash);
                target.recovery_key_salt = Some(rec_pair.salt);
                target.updated_at = now_iso();

                if let Ok(mut set) = self.unlocked_ids.lock() {
                    set.insert(target.id.clone());
                }
                Ok(data.desktop_groups.clone())
            })
            .unwrap_or_else(|_| self.list_groups());

        GroupPasswordOutcome {
            ok: err_msg.is_none(),
            error: err_msg.clone(),
            recovery_key: if err_msg.is_none() {
                generated_key
            } else {
                None
            },
            groups,
        }
    }

    pub fn remove_password(
        &self,
        group_id: &str,
        current_password: &str,
        lang: AppLanguage,
    ) -> GroupPasswordOutcome {
        let msgs = err_strings(lang);
        let mut err_msg: Option<String> = None;

        let groups = self
            .storage
            .mutate_user_data(|data| {
                let Some(target) = data.desktop_groups.iter_mut().find(|g| g.id == group_id) else {
                    err_msg = Some(msgs.group_not_found.to_string());
                    return Ok(data.desktop_groups.clone());
                };
                if !target.password_protected.unwrap_or(false) {
                    return Ok(data.desktop_groups.clone());
                }
                if let (Some(h), Some(s)) = (&target.password_hash, &target.password_salt) {
                    if !verify_group_password(current_password.trim(), h, s) {
                        err_msg = Some(msgs.pwd_wrong.to_string());
                        return Ok(data.desktop_groups.clone());
                    }
                }
                if let Ok(mut set) = self.unlocked_ids.lock() {
                    set.remove(&target.id);
                }
                target.password_protected = Some(false);
                target.password_hash = None;
                target.password_salt = None;
                target.recovery_key_hash = None;
                target.recovery_key_salt = None;
                target.security_question = None;
                target.security_answer_hash = None;
                target.security_answer_salt = None;
                target.updated_at = now_iso();
                Ok(data.desktop_groups.clone())
            })
            .unwrap_or_else(|_| self.list_groups());

        GroupPasswordOutcome {
            ok: err_msg.is_none(),
            error: err_msg,
            recovery_key: None,
            groups,
        }
    }

    pub fn recover_password(
        &self,
        group_id: &str,
        method: &str,
        secret: &str,
        new_password: &str,
        lang: AppLanguage,
    ) -> GroupPasswordOutcome {
        let msgs = err_strings(lang);
        let clean_new = new_password.trim();
        if clean_new.chars().count() < 3 || clean_new.chars().count() > 64 {
            return GroupPasswordOutcome {
                ok: false,
                error: Some(msgs.new_pwd_length.to_string()),
                recovery_key: None,
                groups: self.list_groups(),
            };
        }

        let mut err_msg: Option<String> = None;
        let mut rotated_key: Option<String> = None;

        let groups = self
            .storage
            .mutate_user_data(|data| {
                let Some(target) = data.desktop_groups.iter_mut().find(|g| g.id == group_id) else {
                    err_msg = Some(msgs.group_not_found.to_string());
                    return Ok(data.desktop_groups.clone());
                };
                if !target.password_protected.unwrap_or(false) {
                    err_msg = Some(msgs.not_protected.to_string());
                    return Ok(data.desktop_groups.clone());
                }

                if method == "recovery-key" {
                    let (Some(rh), Some(rs)) =
                        (&target.recovery_key_hash, &target.recovery_key_salt)
                    else {
                        err_msg = Some(msgs.no_recovery_key.to_string());
                        return Ok(data.desktop_groups.clone());
                    };
                    if !verify_group_password(&normalize_recovery_secret(secret), rh, rs) {
                        err_msg = Some(msgs.invalid_recovery_key.to_string());
                        return Ok(data.desktop_groups.clone());
                    }
                    let next_key = generate_recovery_key();
                    let Ok(next_rec) =
                        hash_group_password(&normalize_recovery_secret(&next_key), None)
                    else {
                        err_msg = Some("Recovery key rotation failed.".into());
                        return Ok(data.desktop_groups.clone());
                    };
                    let Ok(next_pwd) = hash_group_password(clean_new, None) else {
                        err_msg = Some("Password hash failed.".into());
                        return Ok(data.desktop_groups.clone());
                    };
                    rotated_key = Some(next_key);
                    target.password_hash = Some(next_pwd.hash);
                    target.password_salt = Some(next_pwd.salt);
                    target.recovery_key_hash = Some(next_rec.hash);
                    target.recovery_key_salt = Some(next_rec.salt);
                    target.updated_at = now_iso();
                    if let Ok(mut set) = self.unlocked_ids.lock() {
                        set.insert(target.id.clone());
                    }
                    return Ok(data.desktop_groups.clone());
                }

                // security-question
                let (Some(_), Some(ah), Some(asalt)) = (
                    &target.security_question,
                    &target.security_answer_hash,
                    &target.security_answer_salt,
                ) else {
                    err_msg = Some(msgs.no_security_question.to_string());
                    return Ok(data.desktop_groups.clone());
                };
                if !verify_group_password(&normalize_security_answer(secret), ah, asalt) {
                    err_msg = Some(msgs.security_answer_wrong.to_string());
                    return Ok(data.desktop_groups.clone());
                }
                let Ok(next_pwd) = hash_group_password(clean_new, None) else {
                    err_msg = Some("Password hash failed.".into());
                    return Ok(data.desktop_groups.clone());
                };
                target.password_hash = Some(next_pwd.hash);
                target.password_salt = Some(next_pwd.salt);
                target.updated_at = now_iso();
                if let Ok(mut set) = self.unlocked_ids.lock() {
                    set.insert(target.id.clone());
                }
                Ok(data.desktop_groups.clone())
            })
            .unwrap_or_else(|_| self.list_groups());

        GroupPasswordOutcome {
            ok: err_msg.is_none(),
            error: err_msg.clone(),
            recovery_key: if err_msg.is_none() { rotated_key } else { None },
            groups,
        }
    }

    pub fn emergency_reset_legacy(
        &self,
        group_id: &str,
        confirm_title: &str,
        user_desktop: &Path,
        lang: AppLanguage,
    ) -> GroupEmergencyResetOutcome {
        let msgs = err_strings(lang);
        let mut err_msg: Option<String> = None;
        let mut restored_count = 0usize;
        let mut restored_system_ids = Vec::new();

        let groups = self
            .storage
            .mutate_user_data(|data| {
                let Some(target) = data.desktop_groups.iter_mut().find(|g| g.id == group_id) else {
                    err_msg = Some(msgs.group_not_found.to_string());
                    return Ok(data.desktop_groups.clone());
                };
                let has_rec = (target.recovery_key_hash.is_some()
                    && target.recovery_key_salt.is_some())
                    || (target.security_question.is_some()
                        && target.security_answer_hash.is_some()
                        && target.security_answer_salt.is_some());
                if has_rec {
                    err_msg = Some(msgs.use_recovery_method.to_string());
                    return Ok(data.desktop_groups.clone());
                }
                if turkish_lowercase(confirm_title) != turkish_lowercase(&target.title) {
                    err_msg = Some(msgs.group_name_mismatch.to_string());
                    return Ok(data.desktop_groups.clone());
                }

                for item in &target.items {
                    if item.storage_mode == DesktopGroupItemStorageMode::Vaulted {
                        if let Ok(Some(_)) = restore_vaulted_item_to_desktop(item, user_desktop) {
                            restored_count += 1;
                        }
                    } else if item.storage_mode == DesktopGroupItemStorageMode::System {
                        if let Some(sid) = item.system_icon_id {
                            restored_system_ids.push(sid);
                            restored_count += 1;
                        }
                    }
                }
                if let Ok(mut set) = self.unlocked_ids.lock() {
                    set.remove(&target.id);
                }
                target.password_protected = Some(false);
                target.password_hash = None;
                target.password_salt = None;
                target.items.clear();
                target.updated_at = now_iso();
                Ok(data.desktop_groups.clone())
            })
            .unwrap_or_else(|_| self.list_groups());

        GroupEmergencyResetOutcome {
            ok: err_msg.is_none(),
            restored_count,
            error: err_msg,
            restored_system_ids,
            groups,
        }
    }

    pub fn unlock(&self, group_id: &str, password: &str, lang: AppLanguage) -> GroupPasswordOutcome {
        let msgs = err_strings(lang);
        let groups = self.list_groups();
        let Some(target) = groups.iter().find(|g| g.id == group_id) else {
            return GroupPasswordOutcome {
                ok: false,
                error: Some(msgs.group_not_found.to_string()),
                recovery_key: None,
                groups,
            };
        };
        if !target.password_protected.unwrap_or(false) {
            return GroupPasswordOutcome {
                ok: true,
                error: None,
                recovery_key: None,
                groups,
            };
        }
        let verified = match (&target.password_hash, &target.password_salt) {
            (Some(h), Some(s)) => verify_group_password(password.trim(), h, s),
            _ => true,
        };
        if !verified {
            return GroupPasswordOutcome {
                ok: false,
                error: Some(msgs.pwd_wrong.to_string()),
                recovery_key: None,
                groups,
            };
        }
        if let Ok(mut set) = self.unlocked_ids.lock() {
            set.insert(target.id.clone());
        }
        GroupPasswordOutcome {
            ok: true,
            error: None,
            recovery_key: None,
            groups,
        }
    }

    pub fn lock(&self, group_id: &str) -> Vec<DesktopGroupWindow> {
        if let Ok(mut set) = self.unlocked_ids.lock() {
            set.remove(group_id);
        }
        self.list_groups()
    }

    pub fn todo_add(
        &self,
        group_id: &str,
        text: &str,
        due_date: &str,
    ) -> Result<Vec<DesktopGroupWindow>, String> {
        let clean_text: String = text.trim().chars().take(140).collect();
        if clean_text.is_empty() {
            return Ok(self.list_groups());
        }
        let date_re = Regex::new(r"^\d{4}-\d{2}-\d{2}$").unwrap();
        let valid_due = if date_re.is_match(due_date) {
            due_date.to_string()
        } else {
            Utc::now().format("%Y-%m-%d").to_string()
        };

        self.storage
            .mutate_user_data(|data| {
                for g in &mut data.desktop_groups {
                    if g.id != group_id || g.kind != Some(DesktopGroupKind::Todo) {
                        continue;
                    }
                    let item = DesktopTodoItem {
                        id: format!("todo-{}-{}", Utc::now().timestamp_millis(), random_hex(2)),
                        text: clean_text.clone(),
                        completed: false,
                        due_date: valid_due.clone(),
                        created_at: now_iso(),
                    };
                    let list = g.todo_items.get_or_insert_with(Vec::new);
                    list.insert(0, item);
                    list.truncate(120);
                    g.collapsed = false;
                    g.updated_at = now_iso();
                }
                Ok(data.desktop_groups.clone())
            })
            .map_err(|e| e.to_string())
    }

    pub fn todo_toggle(
        &self,
        group_id: &str,
        todo_id: &str,
    ) -> Result<Vec<DesktopGroupWindow>, String> {
        self.storage
            .mutate_user_data(|data| {
                for g in &mut data.desktop_groups {
                    if g.id != group_id || g.kind != Some(DesktopGroupKind::Todo) {
                        continue;
                    }
                    if let Some(list) = g.todo_items.as_mut() {
                        for t in list.iter_mut() {
                            if t.id == todo_id {
                                t.completed = !t.completed;
                            }
                        }
                    }
                    g.updated_at = now_iso();
                }
                Ok(data.desktop_groups.clone())
            })
            .map_err(|e| e.to_string())
    }

    pub fn todo_delete(
        &self,
        group_id: &str,
        todo_id: &str,
    ) -> Result<Vec<DesktopGroupWindow>, String> {
        self.storage
            .mutate_user_data(|data| {
                for g in &mut data.desktop_groups {
                    if g.id != group_id || g.kind != Some(DesktopGroupKind::Todo) {
                        continue;
                    }
                    if let Some(list) = g.todo_items.as_mut() {
                        list.retain(|t| t.id != todo_id);
                    }
                    g.updated_at = now_iso();
                }
                Ok(data.desktop_groups.clone())
            })
            .map_err(|e| e.to_string())
    }

    pub fn weather_update_config(
        &self,
        group_id: &str,
        patch: DesktopWeatherConfigPatch,
    ) -> Result<Vec<DesktopGroupWindow>, String> {
        self.storage
            .mutate_user_data(|data| {
                for g in &mut data.desktop_groups {
                    if g.id != group_id || g.kind != Some(DesktopGroupKind::Weather) {
                        continue;
                    }
                    let current = g.weather_config.clone().unwrap_or(DesktopWeatherConfig {
                        mode: DesktopWeatherMode::Manual,
                        auto_location_consent: Some(false),
                        city: String::new(),
                        country: None,
                        latitude: None,
                        longitude: None,
                        unit: DesktopWeatherUnit::C,
                    });
                    let next_consent = if patch.mode == Some(DesktopWeatherMode::Manual) {
                        false
                    } else if let Some(c) = patch.auto_location_consent {
                        c
                    } else {
                        current.auto_location_consent.unwrap_or(false)
                    };
                    let requested = patch.mode.unwrap_or(current.mode);
                    let resolved_mode = if requested == DesktopWeatherMode::Auto && next_consent {
                        DesktopWeatherMode::Auto
                    } else {
                        DesktopWeatherMode::Manual
                    };

                    let mut next = DesktopWeatherConfig {
                        mode: resolved_mode,
                        auto_location_consent: Some(resolved_mode == DesktopWeatherMode::Auto),
                        city: patch
                            .city
                            .as_deref()
                            .map(|s| s.trim().chars().take(80).collect())
                            .unwrap_or(current.city),
                        country: patch
                            .country
                            .as_deref()
                            .map(|s| s.trim().chars().take(60).collect())
                            .or(current.country),
                        latitude: patch
                            .latitude
                            .filter(|v| v.is_finite())
                            .or(current.latitude),
                        longitude: patch
                            .longitude
                            .filter(|v| v.is_finite())
                            .or(current.longitude),
                        unit: patch.unit.unwrap_or(current.unit),
                    };
                    if resolved_mode == DesktopWeatherMode::Auto {
                        next.latitude = None;
                        next.longitude = None;
                    }
                    g.weather_config = Some(next);
                    g.updated_at = now_iso();
                }
                Ok(data.desktop_groups.clone())
            })
            .map_err(|e| e.to_string())
    }

    #[allow(clippy::too_many_arguments)]
    pub fn apply_template<F>(
        &self,
        template_id: DesktopGroupTemplateId,
        work_area: WorkAreaRect,
        lang: AppLanguage,
        auto_populate: bool,
        user_desktop: &Path,
        public_desktop: Option<&Path>,
        visible_system_icons: &[SystemDesktopIconId],
        resolve_targets: F,
    ) -> Result<GroupApplyResult, String>
    where
        F: Fn(&[String]) -> BTreeMap<String, String>,
    {
        let restore_out = self.restore_all(true, true, user_desktop)?;
        let restored_sys = restore_out.restored_system_ids;

        let preserved_private: Vec<DesktopGroupWindow> = self
            .list_groups()
            .into_iter()
            .filter(|g| g.password_protected.unwrap_or(false))
            .collect();
        let preserved_file_count = preserved_private
            .iter()
            .filter(|g| !is_widget_group(g))
            .count();
        let allowed_new = MAX_DESKTOP_GROUPS.saturating_sub(preserved_file_count);

        let now = now_iso();
        let specs = get_group_template_slots(template_id, lang);
        let mut created_groups = Vec::new();
        let mut slot_meta: Vec<PopulateSlotMeta> = Vec::new();

        for (idx, s) in specs.into_iter().take(allowed_new).enumerate() {
            let gx = ((s.x_pct / 100.0) * f64::from(work_area.width)).round();
            let gy = ((s.y_pct / 100.0) * f64::from(work_area.height)).round();
            let gw = ((s.w_pct / 100.0) * f64::from(work_area.width))
                .round()
                .max(220.0);
            let gh = ((s.h_pct / 100.0) * f64::from(work_area.height))
                .round()
                .max(160.0);
            let id = format!("dgrp-{}-{idx}-{}", Utc::now().timestamp_millis(), random_hex(2));
            let group = DesktopGroupWindow {
                id: id.clone(),
                title: s.title.clone(),
                kind: Some(DesktopGroupKind::Files),
                x: gx,
                y: gy,
                anchor_x: Some(gx),
                anchor_y: Some(gy),
                width: gw,
                height: gh,
                color: s.color.to_string(),
                bg_opacity: s.bg_opacity,
                locked: false,
                collapsed: false,
                appearance: DesktopGroupAppearanceFields {
                    blur_enabled: Some(true),
                    ..Default::default()
                },
                match_groups: Some(s.match_groups.clone()),
                is_fallback: s.is_fallback.then_some(true),
                items: Vec::new(),
                todo_items: None,
                weather_config: None,
                password_protected: None,
                password_hash: None,
                password_salt: None,
                recovery_key_hash: None,
                recovery_key_salt: None,
                security_question: None,
                security_answer_hash: None,
                security_answer_salt: None,
                has_recovery: None,
                is_password_locked: None,
                hidden_item_count: None,
                created_at: now.clone(),
                updated_at: now.clone(),
            };
            slot_meta.push(PopulateSlotMeta {
                id,
                title: s.title,
                match_groups: s.match_groups,
                is_fallback: s.is_fallback,
                pinned_item_keys: Vec::new(),
            });
            created_groups.push(group);
        }

        let mut combined = preserved_private;
        combined.extend(created_groups);
        let reflowed = resolve_desktop_group_reflow(
            &combined,
            LayoutWorkArea {
                width: f64::from(work_area.width),
                height: f64::from(work_area.height),
            },
            None,
        );
        self.storage
            .save_desktop_groups(reflowed)
            .map_err(|e| e.to_string())?;

        let (populated_count, hidden_sys) =
            if auto_populate && template_id != DesktopGroupTemplateId::BlankStarter && !slot_meta.is_empty() {
                self.populate_desktop_items(
                    &slot_meta,
                    lang,
                    user_desktop,
                    public_desktop,
                    visible_system_icons,
                    resolve_targets,
                )?
            } else {
                (0, Vec::new())
            };

        Ok((self.list_groups(), populated_count, restored_sys, hidden_sys))
    }

    #[allow(clippy::too_many_arguments)]
    pub fn apply_profile<F>(
        &self,
        profile: &NamedDesktopGroupProfile,
        work_area: WorkAreaRect,
        lang: AppLanguage,
        auto_populate: bool,
        user_desktop: &Path,
        public_desktop: Option<&Path>,
        visible_system_icons: &[SystemDesktopIconId],
        resolve_targets: F,
    ) -> Result<GroupApplyResult, String>
    where
        F: Fn(&[String]) -> BTreeMap<String, String>,
    {
        let restore_out = self.restore_all(true, true, user_desktop)?;
        let restored_sys = restore_out.restored_system_ids;

        let preserved_private: Vec<DesktopGroupWindow> = self
            .list_groups()
            .into_iter()
            .filter(|g| g.password_protected.unwrap_or(false))
            .collect();
        let mut file_used = preserved_private
            .iter()
            .filter(|g| !is_widget_group(g))
            .count();
        let mut todo_used = preserved_private
            .iter()
            .filter(|g| g.kind == Some(DesktopGroupKind::Todo))
            .count();
        let mut weather_used = preserved_private
            .iter()
            .filter(|g| g.kind == Some(DesktopGroupKind::Weather))
            .count();

        let now = now_iso();
        let mut created_groups = Vec::new();
        let mut slot_meta: Vec<PopulateSlotMeta> = Vec::new();

        for (idx, slot) in profile.groups.iter().enumerate() {
            let kind = slot.kind.unwrap_or(DesktopGroupKind::Files);
            match kind {
                DesktopGroupKind::Todo => {
                    if todo_used >= MAX_TODO_GROUPS {
                        continue;
                    }
                    todo_used += 1;
                }
                DesktopGroupKind::Weather => {
                    if weather_used >= MAX_WEATHER_GROUPS {
                        continue;
                    }
                    weather_used += 1;
                }
                DesktopGroupKind::Files => {
                    if file_used >= MAX_DESKTOP_GROUPS {
                        continue;
                    }
                    file_used += 1;
                }
            }

            let gx = ((slot.x_pct / 100.0) * f64::from(work_area.width)).round();
            let gy = ((slot.y_pct / 100.0) * f64::from(work_area.height)).round();
            let gw = ((slot.w_pct / 100.0) * f64::from(work_area.width))
                .round()
                .max(220.0);
            let gh = ((slot.h_pct / 100.0) * f64::from(work_area.height))
                .round()
                .max(160.0);
            let id = format!("dgrp-{}-{idx}-{}", Utc::now().timestamp_millis(), random_hex(2));
            let mut app = slot.appearance.sanitize();
            if app.blur_enabled.is_none() {
                app.blur_enabled = Some(true);
            }

            let weather_config = if kind == DesktopGroupKind::Weather {
                Some(match &slot.weather_config {
                    Some(wc) => {
                        let consent = wc.mode == DesktopWeatherMode::Auto
                            && wc.auto_location_consent.unwrap_or(false);
                        DesktopWeatherConfig {
                            mode: if consent {
                                DesktopWeatherMode::Auto
                            } else {
                                DesktopWeatherMode::Manual
                            },
                            auto_location_consent: Some(consent),
                            city: wc.city.clone(),
                            country: wc.country.clone(),
                            latitude: wc.latitude,
                            longitude: wc.longitude,
                            unit: wc.unit,
                        }
                    }
                    None => DesktopWeatherConfig {
                        mode: DesktopWeatherMode::Manual,
                        auto_location_consent: Some(false),
                        city: String::new(),
                        country: None,
                        latitude: None,
                        longitude: None,
                        unit: DesktopWeatherUnit::C,
                    },
                })
            } else {
                None
            };

            let group = DesktopGroupWindow {
                id: id.clone(),
                title: slot.title.clone(),
                kind: Some(kind),
                x: gx,
                y: gy,
                anchor_x: Some(gx),
                anchor_y: Some(gy),
                width: gw,
                height: gh,
                color: slot.color.clone(),
                bg_opacity: slot.bg_opacity,
                locked: slot.locked.unwrap_or(false),
                collapsed: slot.collapsed.unwrap_or(false),
                appearance: app,
                match_groups: (kind == DesktopGroupKind::Files).then(|| slot.match_groups.clone()),
                is_fallback: (kind == DesktopGroupKind::Files && slot.is_fallback.unwrap_or(false))
                    .then_some(true),
                items: Vec::new(),
                todo_items: (kind == DesktopGroupKind::Todo).then(Vec::new),
                weather_config,
                password_protected: None,
                password_hash: None,
                password_salt: None,
                recovery_key_hash: None,
                recovery_key_salt: None,
                security_question: None,
                security_answer_hash: None,
                security_answer_salt: None,
                has_recovery: None,
                is_password_locked: None,
                hidden_item_count: None,
                created_at: now.clone(),
                updated_at: now.clone(),
            };

            if kind == DesktopGroupKind::Files {
                slot_meta.push(PopulateSlotMeta {
                    id,
                    title: slot.title.clone(),
                    match_groups: slot.match_groups.clone(),
                    is_fallback: slot.is_fallback.unwrap_or(false),
                    pinned_item_keys: slot.pinned_item_keys.clone().unwrap_or_default(),
                });
            }
            created_groups.push(group);
        }

        let mut combined = preserved_private;
        combined.extend(created_groups);
        let reflowed = resolve_desktop_group_reflow(
            &combined,
            LayoutWorkArea {
                width: f64::from(work_area.width),
                height: f64::from(work_area.height),
            },
            None,
        );
        self.storage
            .save_desktop_groups(reflowed)
            .map_err(|e| e.to_string())?;

        let (populated_count, hidden_sys) = if auto_populate && !slot_meta.is_empty() {
            self.populate_desktop_items(
                &slot_meta,
                lang,
                user_desktop,
                public_desktop,
                visible_system_icons,
                resolve_targets,
            )?
        } else {
            (0, Vec::new())
        };

        Ok((self.list_groups(), populated_count, restored_sys, hidden_sys))
    }

    fn populate_desktop_items<F>(
        &self,
        slots: &[PopulateSlotMeta],
        lang: AppLanguage,
        user_desktop: &Path,
        public_desktop: Option<&Path>,
        visible_system_icons: &[SystemDesktopIconId],
        resolve_targets: F,
    ) -> Result<(usize, Vec<SystemDesktopIconId>), String>
    where
        F: Fn(&[String]) -> BTreeMap<String, String>,
    {
        if slots.is_empty() {
            return Ok((0, Vec::new()));
        }

        let stored = self.storage.load_user_data();
        let category_overrides = &stored.category_overrides;

        let mut pinned_by_key: HashMap<String, &str> = HashMap::new();
        for s in slots {
            for raw_k in &s.pinned_item_keys {
                let k = raw_k.trim().to_ascii_lowercase();
                if !k.is_empty() {
                    pinned_by_key.entry(k).or_insert(s.id.as_str());
                }
            }
        }

        let mut scan_dirs = vec![user_desktop.to_path_buf()];
        if let Some(pub_d) = public_desktop {
            if normalize_path_key(pub_d) != normalize_path_key(user_desktop) {
                scan_dirs.push(pub_d.to_path_buf());
            }
        }

        let mut raw_entries: Vec<(String, PathBuf, bool)> = Vec::new();
        let mut shortcut_paths = Vec::new();

        for dir in &scan_dirs {
            let Ok(read_dir) = fs::read_dir(dir) else {
                continue;
            };
            for ent in read_dir.flatten() {
                let name = ent.file_name().to_string_lossy().into_owned();
                if is_ignored_desktop_entry_name(&name) {
                    continue;
                }
                let full_path = ent.path();
                let is_dir = fs::metadata(&full_path)
                    .map(|m| m.is_dir())
                    .unwrap_or_else(|_| ent.file_type().map(|t| t.is_dir()).unwrap_or(false));
                if !is_dir {
                    let ext = full_path
                        .extension()
                        .and_then(|e| e.to_str())
                        .unwrap_or("")
                        .to_ascii_lowercase();
                    if ext == "lnk" || ext == "url" {
                        shortcut_paths.push(full_path.to_string_lossy().into_owned());
                    }
                }
                raw_entries.push((name, full_path, is_dir));
            }
        }

        let targets = if shortcut_paths.is_empty() {
            BTreeMap::new()
        } else {
            resolve_targets(&shortcut_paths)
        };

        let fallback_id = slots
            .iter()
            .find(|s| s.is_fallback)
            .or_else(|| slots.iter().find(|s| is_fallback_group_title(&s.title)))
            .or_else(|| slots.last())
            .map(|s| s.id.as_str())
            .unwrap();
        let app_fallback_id = slots
            .iter()
            .find(|s| {
                s.match_groups.contains(&SemanticDesktopGroup::Other)
                    || s.match_groups.contains(&SemanticDesktopGroup::Utilities)
                    || s.match_groups.contains(&SemanticDesktopGroup::Browsers)
            })
            .map(|s| s.id.as_str())
            .unwrap_or(fallback_id);

        let mut buckets: HashMap<String, Vec<String>> = HashMap::new();
        for (name, full_path, is_dir) in raw_entries {
            let full_str = full_path.to_string_lossy().into_owned();
            let target_group_id = if let Some(&gid) = pinned_by_key.get(&name.to_ascii_lowercase())
            {
                gid
            } else {
                let sem = classify_desktop_icon(
                    &name,
                    &full_str,
                    is_dir,
                    targets.get(&full_str).map(String::as_str),
                    Some(category_overrides),
                );
                if let Some(s) = slots.iter().find(|s| s.match_groups.contains(&sem)) {
                    s.id.as_str()
                } else if let Some(s) = slots
                    .iter()
                    .max_by_key(|s| title_matcher_score(&s.title, sem))
                    .filter(|s| title_matcher_score(&s.title, sem) > 0)
                {
                    s.id.as_str()
                } else if sem == SemanticDesktopGroup::Other {
                    app_fallback_id
                } else {
                    fallback_id
                }
            };
            buckets
                .entry(target_group_id.to_string())
                .or_default()
                .push(full_str);
        }

        let mut populated_count = 0usize;
        for (gid, paths) in buckets {
            let res = self.add_items(&gid, &paths, user_desktop, public_desktop, false, false)?;
            populated_count += res.added_count;
        }

        let mut hidden_sys = Vec::new();
        if !visible_system_icons.is_empty() {
            let default_sys_id = slots
                .iter()
                .find(|s| s.match_groups.contains(&SemanticDesktopGroup::System))
                .map(|s| s.id.as_str())
                .unwrap_or(fallback_id);
            let mut sys_by_group: HashMap<String, Vec<SystemDesktopIconId>> = HashMap::new();
            for &sid in visible_system_icons {
                let key = format!("system:{}", system_icon_id_slug(sid));
                let gid = pinned_by_key.get(&key).copied().unwrap_or(default_sys_id);
                sys_by_group.entry(gid.to_string()).or_default().push(sid);
            }
            for (gid, ids) in sys_by_group {
                let res = self.add_system_icons(&gid, &ids, lang, false, false)?;
                populated_count += res.added_count;
                hidden_sys.extend(res.added_ids);
            }
        }

        Ok((populated_count, hidden_sys))
    }
}
