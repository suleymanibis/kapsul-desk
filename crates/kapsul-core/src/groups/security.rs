use std::path::Path;

use crate::crypto::{
    generate_recovery_key, hash_group_password, normalize_recovery_secret,
    normalize_security_answer, turkish_lowercase, verify_group_password,
};
use crate::storage::now_iso;
use crate::types::{AppLanguage, DesktopGroupItemStorageMode, DesktopGroupWindow};

use super::DesktopGroupManager;
use super::helpers::{
    GroupEmergencyResetOutcome, GroupPasswordOutcome, err_strings, is_widget_group,
    normalize_path_key, restore_vaulted_item_to_desktop,
};

impl DesktopGroupManager {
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

    pub fn has_unlocked_item_path(&self, item_path: &str) -> bool {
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

        for g in &groups {
            if self.is_group_locked(g) {
                continue;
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
                    let verified = match (&target.password_hash, &target.password_salt) {
                        (Some(h), Some(s)) => {
                            verify_group_password(current_password.unwrap_or("").trim(), h, s)
                        }
                        _ => false,
                    };
                    if !verified {
                        err_msg = Some(msgs.current_pwd_wrong.to_string());
                        return Ok(data.desktop_groups.clone());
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
                let verified = match (&target.password_hash, &target.password_salt) {
                    (Some(h), Some(s)) => verify_group_password(current_password.trim(), h, s),
                    _ => false,
                };
                if !verified {
                    err_msg = Some(msgs.pwd_wrong.to_string());
                    return Ok(data.desktop_groups.clone());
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

                let mut remaining_items = Vec::new();
                for item in &target.items {
                    if item.storage_mode == DesktopGroupItemStorageMode::Vaulted {
                        match restore_vaulted_item_to_desktop(item, user_desktop) {
                            Ok(Some(_)) => {
                                restored_count += 1;
                            }
                            Ok(None) => {}
                            Err(_) => {
                                // Keep record for any vaulted file still on disk so it is never orphaned
                                if Path::new(&item.current_path).exists() {
                                    remaining_items.push(item.clone());
                                }
                            }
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
                target.items = remaining_items;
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
            _ => false,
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

}
