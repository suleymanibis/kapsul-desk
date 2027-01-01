use std::sync::{Arc, Mutex};
use std::time::Duration;

use kapsul_core::{
    WingetAvailability, WingetBatchUpgradeResult, WingetCheckResult, WingetUpgradeProgress,
    WingetUpgradeProgressStatus, WingetUpgradeResult, is_safe_winget_id, now_iso,
    parse_winget_upgrade_output, sanitize_winget_output,
};
use tokio::process::Command;
use tokio::time::timeout;
use tokio_util::sync::CancellationToken;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn winget_command() -> Command {
    let mut cmd = Command::new("winget.exe");
    cmd.kill_on_drop(true);
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

pub struct WingetService {
    cached_avail: Mutex<Option<WingetAvailability>>,
    cancel_token: Mutex<CancellationToken>,
    batch_lock: tokio::sync::Mutex<()>,
}

impl Default for WingetService {
    fn default() -> Self {
        Self::new()
    }
}

impl WingetService {
    pub fn new() -> Self {
        Self {
            cached_avail: Mutex::new(None),
            cancel_token: Mutex::new(CancellationToken::new()),
            batch_lock: tokio::sync::Mutex::new(()),
        }
    }

    pub fn cancel_batch(&self) {
        if let Ok(guard) = self.cancel_token.lock() {
            guard.cancel();
        }
    }

    fn reset_cancel_token(&self) -> CancellationToken {
        let next = CancellationToken::new();
        if let Ok(mut guard) = self.cancel_token.lock() {
            *guard = next.clone();
        }
        next
    }

    pub async fn check_availability(&self) -> WingetAvailability {
        if let Ok(guard) = self.cached_avail.lock() {
            if let Some(ref cached) = *guard {
                return cached.clone();
            }
        }

        let res = timeout(
            Duration::from_secs(5),
            winget_command().arg("--version").output(),
        )
        .await;

        let avail = match res {
            Ok(Ok(output)) if output.status.success() => {
                let ver = String::from_utf8_lossy(&output.stdout).trim().to_string();
                if !ver.is_empty() {
                    WingetAvailability {
                        available: true,
                        version: Some(ver),
                    }
                } else {
                    WingetAvailability {
                        available: false,
                        version: None,
                    }
                }
            }
            _ => WingetAvailability {
                available: false,
                version: None,
            },
        };

        // Cache only positive availability; never lock out retries after a transient timeout/failure
        if avail.available {
            if let Ok(mut guard) = self.cached_avail.lock() {
                *guard = Some(avail.clone());
            }
        }
        avail
    }

    pub async fn check_upgrades(&self) -> WingetCheckResult {
        let checked_at = now_iso();
        let avail = self.check_availability().await;
        if !avail.available {
            return WingetCheckResult {
                available: false,
                winget_version: None,
                upgrades: Vec::new(),
                checked_at,
                error: None,
            };
        }

        let first = timeout(
            Duration::from_secs(45),
            winget_command()
                .args([
                    "upgrade",
                    "--accept-source-agreements",
                    "--disable-interactivity",
                ])
                .env("WINGET_DISABLE_PROGRESS", "1")
                .output(),
        )
        .await;

        if let Ok(Ok(out)) = first {
            let stdout = String::from_utf8_lossy(&out.stdout).into_owned();
            if out.status.success() || stdout.contains("---") {
                return WingetCheckResult {
                    available: true,
                    winget_version: avail.version,
                    upgrades: parse_winget_upgrade_output(&stdout),
                    checked_at,
                    error: None,
                };
            }
        }

        // Retry once without --disable-interactivity for older winget builds
        let retry = timeout(
            Duration::from_secs(45),
            winget_command()
                .args(["upgrade", "--accept-source-agreements"])
                .output(),
        )
        .await;

        match retry {
            Ok(Ok(out)) => {
                let stdout = String::from_utf8_lossy(&out.stdout).into_owned();
                if out.status.success() || stdout.contains("---") {
                    WingetCheckResult {
                        available: true,
                        winget_version: avail.version,
                        upgrades: parse_winget_upgrade_output(&stdout),
                        checked_at,
                        error: None,
                    }
                } else {
                    WingetCheckResult {
                        available: true,
                        winget_version: avail.version,
                        upgrades: Vec::new(),
                        checked_at,
                        error: Some("WinGet güncelleme kontrolü başarısız oldu.".into()),
                    }
                }
            }
            _ => WingetCheckResult {
                available: true,
                winget_version: avail.version,
                upgrades: Vec::new(),
                checked_at,
                error: Some("WinGet güncelleme kontrolü başarısız oldu.".into()),
            },
        }
    }

    pub async fn upgrade_package(&self, id: &str, name: Option<&str>) -> WingetUpgradeResult {
        let clean_id = id.trim().to_string();
        let display_name = name
            .filter(|n| !n.trim().is_empty())
            .unwrap_or(&clean_id)
            .to_string();

        if !is_safe_winget_id(&clean_id) {
            return WingetUpgradeResult {
                ok: false,
                id: clean_id,
                name: display_name,
                message: Some("Geçersiz WinGet paket kimliği.".into()),
            };
        }

        let avail = self.check_availability().await;
        if !avail.available {
            return WingetUpgradeResult {
                ok: false,
                id: clean_id,
                name: display_name,
                message: Some("Bu sistemde WinGet bulunamadı.".into()),
            };
        }

        let res = timeout(
            Duration::from_secs(180),
            winget_command()
                .args([
                    "upgrade",
                    "--id",
                    &clean_id,
                    "--exact",
                    "--silent",
                    "--accept-package-agreements",
                    "--accept-source-agreements",
                    "--disable-interactivity",
                ])
                .output(),
        )
        .await;

        match res {
            Ok(Ok(out)) => {
                if out.status.success() {
                    return WingetUpgradeResult {
                        ok: true,
                        id: clean_id,
                        name: display_name,
                        message: None,
                    };
                }
                let combined = format!(
                    "{}\n{}",
                    String::from_utf8_lossy(&out.stdout),
                    String::from_utf8_lossy(&out.stderr)
                );
                let lower = combined.to_ascii_lowercase();
                if lower.contains("successfully installed")
                    || lower.contains("başarıyla yüklendi")
                    || lower.contains("no available upgrade found")
                {
                    return WingetUpgradeResult {
                        ok: true,
                        id: clean_id,
                        name: display_name,
                        message: None,
                    };
                }
                let sanitized = sanitize_winget_output(&combined);
                let lines: Vec<&str> = sanitized
                    .lines()
                    .map(str::trim)
                    .filter(|l| !l.is_empty())
                    .collect();
                let short_msg: String = lines
                    .iter()
                    .rev()
                    .take(2)
                    .copied()
                    .rev()
                    .collect::<Vec<_>>()
                    .join(" ");
                let msg = if short_msg.is_empty() {
                    "Paket güncellenemedi.".to_string()
                } else {
                    short_msg.chars().take(220).collect()
                };
                WingetUpgradeResult {
                    ok: false,
                    id: clean_id,
                    name: display_name,
                    message: Some(msg),
                }
            }
            Ok(Err(err)) => WingetUpgradeResult {
                ok: false,
                id: clean_id,
                name: display_name,
                message: Some(err.to_string()),
            },
            Err(_) => WingetUpgradeResult {
                ok: false,
                id: clean_id,
                name: display_name,
                message: Some("Paket güncellemesi zaman aşımına uğradı.".into()),
            },
        }
    }

    pub async fn upgrade_batch<F>(
        self: &Arc<Self>,
        packages: Vec<(String, String)>,
        mut on_progress: F,
    ) -> WingetBatchUpgradeResult
    where
        F: FnMut(WingetUpgradeProgress),
    {
        // Serialize batch upgrades so concurrent invocations cannot overwrite cancel_token or interleave progress
        let Ok(_batch_guard) = self.batch_lock.try_lock() else {
            return WingetBatchUpgradeResult {
                total: packages.len(),
                succeeded: 0,
                failed: 0,
                cancelled: Some(false),
                results: Vec::new(),
            };
        };
        let token = self.reset_cancel_token();
        let total = packages.len();
        let mut results = Vec::with_capacity(total);
        let mut succeeded = 0usize;
        let mut failed = 0usize;

        for (i, (id, name)) in packages.into_iter().enumerate() {
            if token.is_cancelled() {
                return WingetBatchUpgradeResult {
                    total,
                    succeeded,
                    failed,
                    cancelled: Some(true),
                    results,
                };
            }

            on_progress(WingetUpgradeProgress {
                active_id: id.clone(),
                active_name: name.clone(),
                completed: i,
                total,
                status: WingetUpgradeProgressStatus::Running,
                message: None,
            });

            let res = tokio::select! {
                _ = token.cancelled() => {
                    return WingetBatchUpgradeResult {
                        total,
                        succeeded,
                        failed,
                        cancelled: Some(true),
                        results,
                    };
                }
                r = self.upgrade_package(&id, Some(&name)) => r,
            };

            if res.ok {
                succeeded += 1;
            } else {
                failed += 1;
            }
            let status = if res.ok {
                WingetUpgradeProgressStatus::Success
            } else {
                WingetUpgradeProgressStatus::Failed
            };
            let msg = res.message.clone();
            results.push(res);

            on_progress(WingetUpgradeProgress {
                active_id: id,
                active_name: name,
                completed: i + 1,
                total,
                status,
                message: msg,
            });
        }

        WingetBatchUpgradeResult {
            total,
            succeeded,
            failed,
            cancelled: Some(false),
            results,
        }
    }
}
