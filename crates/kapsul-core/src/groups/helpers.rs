use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use crate::crypto::{fill_os_random, turkish_lowercase};
use crate::group_layout::{
    LayoutWorkArea, classify_desktop_icon, extract_appearance_for_profile,
};
use crate::types::{
    AppCategoryId, AppLanguage, DesktopGroupItem, DesktopGroupItemStorageMode, DesktopGroupKind,
    DesktopGroupProfileSlot, DesktopGroupUpdatePatch, DesktopGroupWindow, SemanticDesktopGroup,
    SystemDesktopIconId,
};

pub const MAX_DESKTOP_GROUPS: usize = 5;
pub const MAX_TODO_GROUPS: usize = 1;
pub const MAX_WEATHER_GROUPS: usize = 1;


pub(super) const IGNORED_DESKTOP_NAMES: [&str; 3] = ["desktop.ini", "thumbs.db", ".ds_store"];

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

pub(super) fn title_matcher_score(title: &str, sem: SemanticDesktopGroup) -> i32 {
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

pub(super) fn is_fallback_group_title(title: &str) -> bool {
    let lower = turkish_lowercase(title);
    ["gelen", "inbox", "diğer", "other", "misc", "belge", "dosya", "file"]
        .iter()
        .any(|kw| lower.contains(kw))
}

pub(super) fn random_hex(bytes: usize) -> String {
    let mut buf = vec![0u8; bytes];
    fill_os_random(&mut buf);
    hex::encode(buf)
}

pub(super) fn is_valid_hex_color(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 7 && b[0] == b'#' && b[1..].iter().all(|c| c.is_ascii_hexdigit())
}

pub(super) fn normalize_path_key(p: &Path) -> String {
    let raw = p.to_string_lossy();
    let expanded = fs::canonicalize(p)
        .map(|c| c.to_string_lossy().into_owned())
        .unwrap_or_else(|_| raw.into_owned());
    crate::safety::normalize_for_protection_check(&expanded)
}

pub fn is_direct_child_of_dir(file_path: &Path, parent_dir: &Path) -> bool {
    let Some(parent) = file_path.parent() else {
        return false;
    };
    normalize_path_key(parent) == normalize_path_key(parent_dir)
}

pub(super) fn resolve_non_colliding_path(dest_dir: &Path, file_name: &str, is_dir: bool) -> PathBuf {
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

pub(super) fn copy_dir_recursive(src: &Path, dst: &Path) -> std::io::Result<()> {
    if crate::safety::is_symlink_or_reparse_point(src) {
        return Err(std::io::Error::new(
            std::io::ErrorKind::PermissionDenied,
            "Refusing to traverse symlink or reparse point during vault copy",
        ));
    }
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let path = entry.path();
        let ty = entry.file_type()?;
        if ty.is_symlink() || crate::safety::is_symlink_or_reparse_point(&path) {
            return Err(std::io::Error::new(
                std::io::ErrorKind::PermissionDenied,
                "Refusing to copy symlink or reparse point inside directory",
            ));
        }
        let target = dst.join(entry.file_name());
        if ty.is_dir() {
            copy_dir_recursive(&path, &target)?;
        } else {
            fs::copy(&path, &target)?;
        }
    }
    Ok(())
}

pub(super) fn move_entry_safely(src: &Path, dest: &Path) -> std::io::Result<()> {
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
            if crate::safety::is_symlink_or_reparse_point(src) {
                return Err(std::io::Error::new(
                    std::io::ErrorKind::PermissionDenied,
                    "Refusing cross-device copy of symlink or reparse point",
                ));
            }
            if src.is_dir() {
                if let Err(copy_err) = copy_dir_recursive(src, dest) {
                    let _ = fs::remove_dir_all(dest);
                    return Err(copy_err);
                }
                if let Err(rm_err) = fs::remove_dir_all(src) {
                    let _ = fs::remove_dir_all(dest);
                    return Err(rm_err);
                }
            } else {
                if let Err(copy_err) = fs::copy(src, dest) {
                    let _ = fs::remove_file(dest);
                    return Err(copy_err);
                }
                if let Err(rm_err) = fs::remove_file(src) {
                    let _ = fs::remove_file(dest);
                    return Err(rm_err);
                }
            }
            Ok(())
        }
    }
}

pub(super) fn restore_vaulted_item_to_desktop(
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

pub(super) struct PopulateSlotMeta {
    pub(super) id: String,
    pub(super) title: String,
    pub(super) match_groups: Vec<SemanticDesktopGroup>,
    pub(super) is_fallback: bool,
    pub(super) pinned_item_keys: Vec<String>,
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

pub(super) struct GroupErrStrings {
    pub(super) pwd_length: &'static str,
    pub(super) new_pwd_length: &'static str,
    pub(super) group_not_found: &'static str,
    pub(super) widget_no_pwd: &'static str,
    pub(super) current_pwd_wrong: &'static str,
    pub(super) pwd_wrong: &'static str,
    pub(super) not_protected: &'static str,
    pub(super) no_recovery_key: &'static str,
    pub(super) invalid_recovery_key: &'static str,
    pub(super) no_security_question: &'static str,
    pub(super) security_answer_wrong: &'static str,
    pub(super) use_recovery_method: &'static str,
    pub(super) group_name_mismatch: &'static str,
    pub(super) max_todo_groups: &'static str,
    pub(super) max_weather_groups: &'static str,
    pub(super) max_file_groups: &'static str,
    pub(super) cannot_delete_locked: &'static str,
}

pub(super) fn err_strings(lang: AppLanguage) -> GroupErrStrings {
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

pub(super) fn default_group_title(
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
