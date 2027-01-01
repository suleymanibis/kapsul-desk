use std::cmp::Ordering;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use futures_util::StreamExt;
use kapsul_core::updater::{MAX_SIGNATURE_BYTES, verify_release_checksums_signature};
use kapsul_core::{
    AppSettingsPatch, DOWNLOAD_STALL_TIMEOUT_SECS, GitHubReleaseAsset, LATEST_RELEASE_API,
    MAX_CHECKSUM_BYTES, MAX_UPDATE_DOWNLOAD_BYTES, MICROSOFT_STORE_CATALOG_API,
    MICROSOFT_STORE_PFN_PREFIX, MICROSOFT_STORE_WEB_URL, MIN_REAL_EXE_BYTES, RELEASES_PAGE_URL,
    StorageManager, StoreUpdateAvailability, UpdateInstallMode, UpdateReleaseInfo, UpdateState,
    UpdateStatus, cleanup_update_cache, compare_semver, is_trusted_download_url, normalize_version,
    now_iso, parse_content_range_start, parse_semver, parse_sha256_sums,
    parse_store_catalog_version, sanitize_asset_filename, select_release_asset,
    verify_windows_executable,
};
use kapsul_win32::store_identity::{detect_current_install_mode, shell_execute_open};
use serde::Deserialize;
use serde_json::Value;
use tauri::{AppHandle, Emitter};
use tokio::io::AsyncWriteExt;
use tokio_util::sync::CancellationToken;

#[derive(Debug, Clone, Deserialize)]
struct GitHubReleaseApiResponse {
    tag_name: Option<String>,
    name: Option<String>,
    body: Option<String>,
    draft: Option<bool>,
    prerelease: Option<bool>,
    published_at: Option<String>,
    html_url: Option<String>,
    assets: Option<Vec<GitHubReleaseAsset>>,
}

struct UpdaterInner {
    state: UpdateState,
    portable_exe_path: Option<PathBuf>,
    cancel_token: Option<CancellationToken>,
    app_handle: Option<AppHandle>,
    in_flight_check: bool,
    last_checksum_url: Option<String>,
    last_signature_url: Option<String>,
}

pub struct AppUpdaterService {
    client: reqwest::Client,
    inner: Mutex<UpdaterInner>,
    storage: Arc<StorageManager>,
}

impl AppUpdaterService {
    pub fn new(
        storage: Arc<StorageManager>,
        current_version: &str,
        is_store_package: bool,
    ) -> Self {
        let (install_mode, portable_exe_path) = if is_store_package {
            (UpdateInstallMode::Store, None)
        } else {
            detect_current_install_mode()
        };
        let skipped = storage
            .load_user_data()
            .settings
            .skipped_update_version
            .map(|v| normalize_version(&v));
        let simulated_ver = if cfg!(debug_assertions) {
            std::env::var("KAPSUL_SIMULATE_VERSION")
                .ok()
                .filter(|s| !s.trim().is_empty())
        } else {
            None
        };
        let norm_ver =
            normalize_version(&simulated_ver.unwrap_or_else(|| current_version.to_string()));

        if install_mode != UpdateInstallMode::Store {
            let _ = cleanup_update_cache(&norm_ver, &update_cache_dir(), None);
        }

        // Enforce trusted-host validation on EVERY redirect hop before connecting.
        let redirect_policy = reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() >= 10 {
                attempt.error("Too many HTTP redirects")
            } else {
                let next_url = attempt.url().as_str();
                if is_trusted_download_url(next_url)
                    || next_url.starts_with("https://displaycatalog.mp.microsoft.com/")
                {
                    attempt.follow()
                } else {
                    attempt.error("Blocked redirect to untrusted update host")
                }
            }
        });

        let client = reqwest::Client::builder()
            .user_agent(format!("Kapsul-Desktop/{norm_ver}"))
            .redirect(redirect_policy)
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());

        Self {
            client,
            storage,
            inner: Mutex::new(UpdaterInner {
                state: UpdateState {
                    status: UpdateStatus::Idle,
                    current_version: norm_ver,
                    install_mode,
                    release: None,
                    skipped_version: skipped,
                    percent: 0.0,
                    downloaded_bytes: 0,
                    total_bytes: 0,
                    bytes_per_sec: 0,
                    downloaded_path: None,
                    verified_sha256: Some(false),
                    pending_store_version: None,
                    last_checked_at: None,
                    error_message: None,
                },
                portable_exe_path,
                cancel_token: None,
                app_handle: None,
                in_flight_check: false,
                last_checksum_url: None,
                last_signature_url: None,
            }),
        }
    }

    pub fn attach_app(&self, app: AppHandle) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.app_handle = Some(app);
        }
    }

    pub fn get_state(&self) -> UpdateState {
        self.inner
            .lock()
            .map(|g| g.state.clone())
            .unwrap_or_else(|_| UpdateState {
                status: UpdateStatus::Idle,
                current_version: env!("CARGO_PKG_VERSION").into(),
                install_mode: UpdateInstallMode::Installer,
                release: None,
                skipped_version: None,
                percent: 0.0,
                downloaded_bytes: 0,
                total_bytes: 0,
                bytes_per_sec: 0,
                downloaded_path: None,
                verified_sha256: Some(false),
                pending_store_version: None,
                last_checked_at: None,
                error_message: None,
            })
    }

    fn emit_update<F>(&self, mutate: F) -> UpdateState
    where
        F: FnOnce(&mut UpdateState),
    {
        let (snapshot, app) = {
            let Ok(mut g) = self.inner.lock() else {
                return self.get_state();
            };
            mutate(&mut g.state);
            (g.state.clone(), g.app_handle.clone())
        };
        if let Some(handle) = app {
            let _ = handle.emit("updater:state", &snapshot);
        }
        snapshot
    }

    fn finish_check_flag(&self) {
        if let Ok(mut g) = self.inner.lock() {
            g.in_flight_check = false;
        }
    }

    pub fn skip_version(&self, version: Option<String>) -> UpdateState {
        let normalized = version
            .as_deref()
            .map(normalize_version)
            .filter(|s| !s.is_empty());
        let _ = self.storage.update_app_settings(AppSettingsPatch {
            skipped_update_version: Some(normalized.clone()),
            ..Default::default()
        });
        self.emit_update(|s| {
            s.skipped_version = normalized;
        })
    }

    pub async fn check_for_updates(&self, silent: bool) -> UpdateState {
        let (prev_status, current_version, install_mode) = {
            let Ok(mut g) = self.inner.lock() else {
                return self.get_state();
            };
            if g.in_flight_check
                || matches!(
                    g.state.status,
                    UpdateStatus::Downloading | UpdateStatus::Installing | UpdateStatus::Checking
                )
            {
                return g.state.clone();
            }
            g.in_flight_check = true;
            let prev = g.state.status;
            if !silent {
                g.state.status = UpdateStatus::Checking;
                g.state.error_message = None;
            }
            (prev, g.state.current_version.clone(), g.state.install_mode)
        };

        if !silent {
            let snap = self.get_state();
            if let Some(handle) = self.inner.lock().ok().and_then(|g| g.app_handle.clone()) {
                let _ = handle.emit("updater:state", &snap);
            }
        }

        let res = self
            .run_check_inner(silent, prev_status, &current_version, install_mode)
            .await;
        self.finish_check_flag();
        res
    }

    async fn run_check_inner(
        &self,
        silent: bool,
        prev_status: UpdateStatus,
        current_version: &str,
        install_mode: UpdateInstallMode,
    ) -> UpdateState {
        let checked_at = now_iso();

        // Microsoft Store Policy 10.2.5 strict compliance:
        // Store builds check ONLY Microsoft DisplayCatalog, never fall back to GitHub Releases,
        // and never download/install outside Microsoft Store.
        if install_mode == UpdateInstallMode::Store {
            let catalog_res = self.fetch_store_catalog().await;
            let Some(store_cat) = catalog_res else {
                if silent {
                    return self.emit_update(|s| {
                        s.status = if prev_status == UpdateStatus::Checking {
                            UpdateStatus::Idle
                        } else {
                            prev_status
                        };
                        s.error_message = None;
                    });
                }
                return self.emit_update(|s| {
                    s.status = UpdateStatus::Error;
                    s.error_message = Some("Could not reach Microsoft Store catalog.".into());
                    s.last_checked_at = Some(checked_at);
                });
            };

            let cmp = compare_semver(&store_cat.version, current_version);
            let store_newer = cmp == Ordering::Greater;
            let release_info = UpdateReleaseInfo {
                version: store_cat.version.clone(),
                tag_name: format!("v{}", store_cat.version),
                name: format!("Kapsül v{}", store_cat.version),
                notes: String::new(),
                published_at: store_cat
                    .last_modified_date
                    .unwrap_or_else(|| checked_at.clone()),
                release_url: MICROSOFT_STORE_WEB_URL.into(),
                asset_name: None,
                download_url: None,
                asset_size: 0,
                expected_sha256: None,
                install_mode: UpdateInstallMode::Store,
                store_availability: Some(StoreUpdateAvailability::Live),
                store_live_version: Some(store_cat.version),
            };

            return self.emit_update(|s| {
                s.status = if store_newer {
                    UpdateStatus::Available
                } else {
                    UpdateStatus::UpToDate
                };
                s.release = if cmp == Ordering::Less {
                    None
                } else {
                    Some(release_info)
                };
                s.downloaded_path = None;
                s.verified_sha256 = Some(false);
                s.pending_store_version = None;
                s.percent = 0.0;
                s.downloaded_bytes = 0;
                s.total_bytes = 0;
                s.bytes_per_sec = 0;
                s.last_checked_at = Some(checked_at);
                s.error_message = None;
            });
        }

        // Standard Installer / Portable build: query GitHub Releases latest (stable only)
        let payload = match self.fetch_latest_github_release().await {
            Ok(p) => p,
            Err(err) => {
                if silent {
                    return self.emit_update(|s| {
                        s.status = if prev_status == UpdateStatus::Checking {
                            UpdateStatus::Idle
                        } else {
                            prev_status
                        };
                        s.error_message = None;
                    });
                }
                return self.emit_update(|s| {
                    s.status = UpdateStatus::Error;
                    s.error_message = Some(err);
                    s.last_checked_at = Some(checked_at);
                });
            }
        };

        let Some(payload) = payload else {
            return self.emit_update(|s| {
                s.status = UpdateStatus::UpToDate;
                s.release = None;
                s.pending_store_version = None;
                s.last_checked_at = Some(checked_at);
                s.error_message = None;
            });
        };

        let Some(tag_name) = payload.tag_name.as_deref().filter(|t| !t.trim().is_empty()) else {
            return self.emit_update(|s| {
                s.status = UpdateStatus::UpToDate;
                s.release = None;
                s.last_checked_at = Some(checked_at);
                s.error_message = None;
            });
        };

        let latest_ver = normalize_version(tag_name);
        // Defense-in-depth channel isolation: reject unparseable tags or any semver prerelease
        // so stable-channel users are NEVER offered alpha/beta/rc builds even if GitHub metadata is wrong.
        let Some(parsed_latest) = parse_semver(&latest_ver) else {
            return self.emit_update(|s| {
                s.status = UpdateStatus::UpToDate;
                s.release = None;
                s.last_checked_at = Some(checked_at);
                s.error_message = None;
            });
        };
        if parsed_latest.prerelease.is_some() {
            return self.emit_update(|s| {
                s.status = UpdateStatus::UpToDate;
                s.release = None;
                s.last_checked_at = Some(checked_at);
                s.error_message = None;
            });
        }

        let cmp = compare_semver(&latest_ver, current_version);
        let is_newer = cmp == Ordering::Greater;
        let assets = payload.assets.unwrap_or_default();
        let checksum_asset_url = find_checksum_asset_url(&assets);
        let signature_asset_url = find_signature_asset_url(&assets);
        if let Ok(mut g) = self.inner.lock() {
            g.last_checksum_url = checksum_asset_url.clone();
            g.last_signature_url = signature_asset_url.clone();
        }
        let chosen = select_release_asset(&assets, install_mode).cloned();
        let expected_sha = if is_newer {
            if let Some(ref asset) = chosen {
                match (&checksum_asset_url, &signature_asset_url) {
                    (Some(sum_url), Some(sig_url)) => {
                        match self
                            .fetch_verified_sha256(sum_url, sig_url, &asset.name)
                            .await
                        {
                            Ok(sha) => Some(sha),
                            Err(ChecksumFetchError::VerificationFailed(msg)) => {
                                if silent {
                                    return self.emit_update(|s| {
                                        s.status = if prev_status == UpdateStatus::Checking {
                                            UpdateStatus::Idle
                                        } else {
                                            prev_status
                                        };
                                        s.error_message = None;
                                    });
                                }
                                return self.emit_update(|s| {
                                    s.status = UpdateStatus::Error;
                                    s.release = None;
                                    s.downloaded_path = None;
                                    s.verified_sha256 = Some(false);
                                    s.error_message = Some(msg);
                                    s.last_checked_at = Some(checked_at);
                                });
                            }
                            Err(ChecksumFetchError::Transient(_)) => None,
                        }
                    }
                    _ => {
                        if silent {
                            return self.emit_update(|s| {
                                s.status = if prev_status == UpdateStatus::Checking {
                                    UpdateStatus::Idle
                                } else {
                                    prev_status
                                };
                                s.error_message = None;
                            });
                        }
                        return self.emit_update(|s| {
                            s.status = UpdateStatus::Error;
                            s.release = None;
                            s.downloaded_path = None;
                            s.verified_sha256 = Some(false);
                            s.error_message = Some(
                                "Release is missing required SHA256SUMS.txt or SHA256SUMS.txt.sig signature asset."
                                    .into(),
                            );
                            s.last_checked_at = Some(checked_at);
                        });
                    }
                }
            } else {
                None
            }
        } else {
            None
        };

        let release_url = payload
            .html_url
            .filter(|u| is_trusted_download_url(u))
            .unwrap_or_else(|| RELEASES_PAGE_URL.to_string());

        let release_info = UpdateReleaseInfo {
            version: latest_ver.clone(),
            tag_name: tag_name.to_string(),
            name: payload
                .name
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(String::from)
                .unwrap_or_else(|| format!("Kapsül v{latest_ver}")),
            notes: payload.body.unwrap_or_default().trim().to_string(),
            published_at: payload.published_at.unwrap_or_else(|| checked_at.clone()),
            release_url,
            asset_name: chosen.as_ref().map(|a| a.name.clone()),
            download_url: chosen.as_ref().map(|a| a.browser_download_url.clone()),
            asset_size: chosen.as_ref().map(|a| a.size).unwrap_or(0),
            expected_sha256: expected_sha,
            install_mode,
            store_availability: None,
            store_live_version: None,
        };

        if !is_newer {
            return self.emit_update(|s| {
                s.status = UpdateStatus::UpToDate;
                // Do not show an older stable release under "Latest" when user runs a newer alpha.
                s.release = if cmp == Ordering::Less {
                    None
                } else {
                    Some(release_info)
                };
                s.downloaded_path = None;
                s.verified_sha256 = Some(false);
                s.percent = 0.0;
                s.downloaded_bytes = 0;
                s.total_bytes = 0;
                s.bytes_per_sec = 0;
                s.last_checked_at = Some(checked_at);
                s.error_message = None;
            });
        }

        // Reuse cached verified binary ONLY when we have an Ed25519-verified SHA-256 hash.
        if let (Some(ref asset_name), Some(ref verified_sha)) =
            (&release_info.asset_name, &release_info.expected_sha256)
        {
            let cached = update_cache_dir().join(sanitize_asset_filename(asset_name));
            let cached_clone = cached.clone();
            let exp_size = (release_info.asset_size > 0).then_some(release_info.asset_size);
            let exp_sha = verified_sha.clone();
            let ver = tokio::task::spawn_blocking(move || {
                verify_windows_executable(
                    &cached_clone,
                    exp_size,
                    MIN_REAL_EXE_BYTES,
                    Some(exp_sha.as_str()),
                )
            })
            .await
            .unwrap_or(kapsul_core::ExeVerificationResult {
                ok: false,
                reason: None,
                sha256_verified: false,
            });
            if ver.ok && ver.sha256_verified {
                let sz = release_info.asset_size;
                return self.emit_update(|s| {
                    s.status = UpdateStatus::Downloaded;
                    s.release = Some(release_info);
                    s.downloaded_path = Some(cached.to_string_lossy().into_owned());
                    s.verified_sha256 = Some(true);
                    s.percent = 100.0;
                    s.downloaded_bytes = sz;
                    s.total_bytes = sz;
                    s.bytes_per_sec = 0;
                    s.last_checked_at = Some(checked_at);
                    s.error_message = None;
                });
            }
        }

        let sz = release_info.asset_size;
        self.emit_update(|s| {
            s.status = UpdateStatus::Available;
            s.release = Some(release_info);
            s.downloaded_path = None;
            s.verified_sha256 = Some(false);
            s.percent = 0.0;
            s.downloaded_bytes = 0;
            s.total_bytes = sz;
            s.bytes_per_sec = 0;
            s.last_checked_at = Some(checked_at);
            s.error_message = None;
        })
    }

    pub async fn download_update(&self) -> UpdateState {
        // Atomically guard & transition to Downloading inside a single lock acquisition to prevent
        // concurrent double-click download races corrupting `.part` or clobbering `cancel_token`.
        let token = CancellationToken::new();
        let (mut release, current_ver, checksum_url, signature_url, app_handle) = {
            let Ok(mut g) = self.inner.lock() else {
                return self.get_state();
            };
            if g.state.install_mode == UpdateInstallMode::Store
                || matches!(
                    g.state.status,
                    UpdateStatus::Downloading | UpdateStatus::Installing
                )
            {
                return g.state.clone();
            }
            let Some(release) = g.state.release.clone() else {
                g.state.status = UpdateStatus::Error;
                g.state.error_message =
                    Some("No downloadable Windows package found for this release.".into());
                let snap = g.state.clone();
                if let Some(h) = g.app_handle.clone() {
                    let _ = h.emit("updater:state", &snap);
                }
                return snap;
            };
            if release.download_url.is_none() || release.asset_name.is_none() {
                g.state.status = UpdateStatus::Error;
                g.state.error_message =
                    Some("No downloadable Windows package found for this release.".into());
                let snap = g.state.clone();
                if let Some(h) = g.app_handle.clone() {
                    let _ = h.emit("updater:state", &snap);
                }
                return snap;
            }
            if !is_trusted_download_url(release.download_url.as_deref().unwrap_or("")) {
                g.state.status = UpdateStatus::Error;
                g.state.error_message = Some("Refused untrusted update download URL.".into());
                let snap = g.state.clone();
                if let Some(h) = g.app_handle.clone() {
                    let _ = h.emit("updater:state", &snap);
                }
                return snap;
            }

            g.cancel_token = Some(token.clone());
            g.state.status = UpdateStatus::Downloading;
            g.state.percent = 0.0;
            g.state.downloaded_bytes = 0;
            g.state.total_bytes = release.asset_size;
            g.state.bytes_per_sec = 0;
            g.state.downloaded_path = None;
            g.state.verified_sha256 = Some(false);
            g.state.error_message = None;

            (
                release,
                g.state.current_version.clone(),
                g.last_checksum_url.clone(),
                g.last_signature_url.clone(),
                g.app_handle.clone(),
            )
        };

        if let Some(h) = app_handle {
            let _ = h.emit("updater:state", &self.get_state());
        }

        let download_url = release.download_url.clone().unwrap_or_default();
        let asset_name = release.asset_name.clone().unwrap_or_default();

        // Strict fail-closed integrity gate: NEVER download an executable without first
        // verifying the Ed25519 signature over SHA256SUMS.txt and resolving the asset's hash.
        if release.expected_sha256.is_none() {
            match (&checksum_url, &signature_url) {
                (Some(sum_url), Some(sig_url)) => {
                    match self
                        .fetch_verified_sha256(sum_url, sig_url, &asset_name)
                        .await
                    {
                        Ok(sha) => {
                            release.expected_sha256 = Some(sha.clone());
                            if let Ok(mut g) = self.inner.lock() {
                                if let Some(ref mut rel) = g.state.release {
                                    rel.expected_sha256 = Some(sha);
                                }
                            }
                        }
                        Err(err) => {
                            if let Ok(mut g) = self.inner.lock() {
                                g.cancel_token = None;
                            }
                            return self.emit_update(|s| {
                                s.status = UpdateStatus::Error;
                                s.bytes_per_sec = 0;
                                s.error_message = Some(err.into_message());
                            });
                        }
                    }
                }
                _ => {
                    if let Ok(mut g) = self.inner.lock() {
                        g.cancel_token = None;
                    }
                    return self.emit_update(|s| {
                        s.status = UpdateStatus::Error;
                        s.bytes_per_sec = 0;
                        s.error_message = Some(
                            "Release is missing required SHA256SUMS.txt or SHA256SUMS.txt.sig signature asset."
                                .into(),
                        );
                    });
                }
            }
        }

        let cache_dir = update_cache_dir();
        if let Err(e) = fs::create_dir_all(&cache_dir) {
            if let Ok(mut g) = self.inner.lock() {
                g.cancel_token = None;
            }
            return self.emit_update(|s| {
                s.status = UpdateStatus::Error;
                s.error_message = Some(format!("Failed to create cache dir: {e}"));
            });
        }

        let sanitized = sanitize_asset_filename(&asset_name);
        let final_path = cache_dir.join(&sanitized);
        let part_path = PathBuf::from(format!("{}.part", final_path.display()));

        let final_clone = final_path.clone();
        let exp_size = (release.asset_size > 0).then_some(release.asset_size);
        let exp_sha = release.expected_sha256.clone();
        let existing = tokio::task::spawn_blocking(move || {
            verify_windows_executable(
                &final_clone,
                exp_size,
                MIN_REAL_EXE_BYTES,
                exp_sha.as_deref(),
            )
        })
        .await
        .unwrap_or(kapsul_core::ExeVerificationResult {
            ok: false,
            reason: None,
            sha256_verified: false,
        });
        if existing.ok && existing.sha256_verified {
            if let Ok(mut g) = self.inner.lock() {
                g.cancel_token = None;
            }
            return self.emit_update(|s| {
                s.status = UpdateStatus::Downloaded;
                s.downloaded_path = Some(final_path.to_string_lossy().into_owned());
                s.verified_sha256 = Some(true);
                s.percent = 100.0;
                s.downloaded_bytes = release.asset_size;
                s.total_bytes = release.asset_size;
                s.bytes_per_sec = 0;
                s.error_message = None;
            });
        }

        let outcome = self
            .stream_with_resume(&download_url, &part_path, &final_path, &release, &token)
            .await;

        if let Ok(mut g) = self.inner.lock() {
            g.cancel_token = None;
        }

        match outcome {
            Ok((downloaded_bytes, total_bytes, sha_verified)) => {
                let _ = cleanup_update_cache(&current_ver, &cache_dir, Some(&sanitized));
                self.emit_update(|s| {
                    s.status = UpdateStatus::Downloaded;
                    s.downloaded_path = Some(final_path.to_string_lossy().into_owned());
                    s.verified_sha256 = Some(sha_verified);
                    s.downloaded_bytes = downloaded_bytes;
                    s.total_bytes = total_bytes;
                    s.percent = 100.0;
                    s.bytes_per_sec = 0;
                    s.error_message = None;
                })
            }
            Err(DownloadAbortKind::Cancelled) => {
                remove_file_with_retry(&part_path);
                self.emit_update(|s| {
                    s.status = UpdateStatus::Available;
                    s.percent = 0.0;
                    s.downloaded_bytes = 0;
                    s.bytes_per_sec = 0;
                    s.downloaded_path = None;
                    s.verified_sha256 = Some(false);
                    s.error_message = None;
                })
            }
            Err(DownloadAbortKind::Failed {
                message,
                preserve_part,
            }) => {
                if !preserve_part {
                    remove_file_with_retry(&part_path);
                }
                self.emit_update(|s| {
                    s.status = UpdateStatus::Error;
                    s.bytes_per_sec = 0;
                    s.error_message = Some(message);
                })
            }
        }
    }

    pub fn cancel_download(&self) -> UpdateState {
        if let Ok(g) = self.inner.lock() {
            if let Some(tok) = &g.cancel_token {
                tok.cancel();
            }
        }
        self.get_state()
    }

    pub fn install_update(&self) -> Result<(), String> {
        let (install_mode, downloaded_path, release, portable_exe) = {
            let Ok(mut g) = self.inner.lock() else {
                return Err("Updater state unavailable.".into());
            };
            if g.state.install_mode == UpdateInstallMode::Store {
                return Err(
                    "Microsoft Store builds must be updated through Microsoft Store.".into(),
                );
            }
            if g.state.status == UpdateStatus::Installing {
                return Ok(());
            }
            let Some(file_str) = g.state.downloaded_path.clone() else {
                return Err("No downloaded update file found.".into());
            };
            let release = g.state.release.clone();
            if release
                .as_ref()
                .and_then(|r| r.expected_sha256.as_deref())
                .is_none()
            {
                return Err(
                    "Refused to install update without a verified signed SHA-256 checksum."
                        .to_string(),
                );
            }
            // Atomically claim Installing state under lock so concurrent clicks cannot spawn duplicate installers.
            g.state.status = UpdateStatus::Installing;
            g.state.error_message = None;
            (
                g.state.install_mode,
                file_str,
                release,
                g.portable_exe_path.clone(),
            )
        };

        let revert_installing = |err: String| -> String {
            self.emit_update(|s| {
                if s.status == UpdateStatus::Installing {
                    s.status = if s.downloaded_path.is_some() {
                        UpdateStatus::Downloaded
                    } else if s.release.is_some() {
                        UpdateStatus::Available
                    } else {
                        UpdateStatus::Idle
                    };
                }
                s.error_message = Some(err.clone());
            });
            err
        };

        let file_path = PathBuf::from(&downloaded_path);
        let cache_dir = update_cache_dir();
        let canonical_cache = fs::canonicalize(&cache_dir).unwrap_or_else(|_| cache_dir.clone());
        let canonical_file = fs::canonicalize(&file_path)
            .map_err(|_| revert_installing("Update file not found in cache directory.".into()))?;
        if !canonical_file.starts_with(&canonical_cache) {
            return Err(revert_installing(
                "Update path outside cache directory.".into(),
            ));
        }

        let expected_sha = release
            .as_ref()
            .and_then(|r| r.expected_sha256.as_deref())
            .ok_or_else(|| {
                revert_installing(
                    "Refused to install update without a verified signed SHA-256 checksum."
                        .to_string(),
                )
            })?;

        let ver = verify_windows_executable(
            &canonical_file,
            release
                .as_ref()
                .and_then(|r| (r.asset_size > 0).then_some(r.asset_size)),
            MIN_REAL_EXE_BYTES,
            Some(expected_sha),
        );
        if !ver.ok || !ver.sha256_verified {
            let reason = ver
                .reason
                .unwrap_or_else(|| "Update binary verification failed.".into());
            self.emit_update(|s| {
                s.status = if s.release.is_some() {
                    UpdateStatus::Available
                } else {
                    UpdateStatus::Idle
                };
                s.downloaded_path = None;
                s.verified_sha256 = Some(false);
                s.percent = 0.0;
                s.downloaded_bytes = 0;
                s.error_message = Some(reason.clone());
            });
            return Err(reason);
        }

        if install_mode == UpdateInstallMode::Portable {
            if let Some(target_portable) = portable_exe {
                // Verify target directory is writable before exiting the current Portable process.
                let parent = target_portable.parent().ok_or_else(|| {
                    revert_installing("Cannot resolve portable executable directory.".to_string())
                })?;
                let probe = parent.join(format!(".kapsul-write-probe-{}", std::process::id()));
                fs::write(&probe, b"ok").map_err(|e| {
                    revert_installing(format!(
                        "Portable folder is not writable ({}): {e}",
                        parent.display()
                    ))
                })?;
                let _ = fs::remove_file(&probe);

                // Spawn verified cached binary in pure-Rust self-update handoff mode
                // (waits for current PID to exit, swaps target with .kapsul-bak rollback, relaunches).
                Command::new(&canonical_file)
                    .arg("--apply-portable-update")
                    .arg(std::process::id().to_string())
                    .arg(&target_portable)
                    .spawn()
                    .map_err(|e| {
                        revert_installing(format!("Failed to launch portable update handoff: {e}"))
                    })?;
            } else {
                Command::new(&canonical_file)
                    .spawn()
                    .map_err(|e| {
                        revert_installing(format!("Failed to launch portable update: {e}"))
                    })?;
            }
        } else {
            // Launch NSIS Setup via Win32 ShellExecuteW("open") so UAC elevation works cleanly
            // without ERROR_ELEVATION_REQUIRED (OS error 740).
            shell_execute_open(&canonical_file)
                .map_err(|e| revert_installing(format!("Failed to launch installer: {e}")))?;
        }

        self.emit_update(|s| {
            s.status = UpdateStatus::Installing;
            s.error_message = None;
        });

        Ok(())
    }

    async fn fetch_store_catalog(&self) -> Option<kapsul_core::StoreCatalogResult> {
        let resp = self
            .client
            .get(MICROSOFT_STORE_CATALOG_API)
            .header("Accept", "application/json")
            .timeout(Duration::from_secs(10))
            .send()
            .await
            .ok()?;
        if !resp.status().is_success() {
            return None;
        }
        let val: Value = resp.json().await.ok()?;
        parse_store_catalog_version(&val, MICROSOFT_STORE_PFN_PREFIX)
    }

    async fn fetch_latest_github_release(&self) -> Result<Option<GitHubReleaseApiResponse>, String> {
        let resp = self
            .client
            .get(LATEST_RELEASE_API)
            .header("Accept", "application/vnd.github+json")
            .timeout(Duration::from_secs(15))
            .send()
            .await
            .map_err(|e| format!("Network error: {e}"))?;

        if resp.status().as_u16() == 404 {
            return Ok(None);
        }
        if !resp.status().is_success() {
            return Err(format!("GitHub API HTTP {}", resp.status().as_u16()));
        }
        let payload: GitHubReleaseApiResponse = resp
            .json()
            .await
            .map_err(|e| format!("Invalid GitHub release JSON: {e}"))?;
        if payload.draft.unwrap_or(false) || payload.prerelease.unwrap_or(false) {
            return Ok(None);
        }
        Ok(Some(payload))
    }

    async fn fetch_verified_sha256(
        &self,
        sum_url: &str,
        sig_url: &str,
        target_name: &str,
    ) -> Result<String, ChecksumFetchError> {
        if !is_trusted_download_url(sum_url) || !is_trusted_download_url(sig_url) {
            return Err(ChecksumFetchError::VerificationFailed(
                "Refused untrusted SHA256SUMS.txt or signature URL.".into(),
            ));
        }

        let sum_bytes = self
            .fetch_trusted_bytes(sum_url, MAX_CHECKSUM_BYTES, "SHA256SUMS.txt")
            .await?;
        if sum_bytes.is_empty() {
            return Err(ChecksumFetchError::VerificationFailed(
                "Downloaded SHA256SUMS.txt is empty.".into(),
            ));
        }

        let sig_bytes = self
            .fetch_trusted_bytes(sig_url, MAX_SIGNATURE_BYTES, "SHA256SUMS.txt.sig")
            .await?;
        let sig_text = std::str::from_utf8(&sig_bytes).map_err(|_| {
            ChecksumFetchError::VerificationFailed(
                "SHA256SUMS.txt.sig is not valid UTF-8.".into(),
            )
        })?;

        // STRICT FAIL-CLOSED: verify the Ed25519 signature over the exact raw bytes of
        // SHA256SUMS.txt BEFORE parsing or trusting any SHA-256 hash.
        verify_release_checksums_signature(&sum_bytes, sig_text)
            .map_err(ChecksumFetchError::VerificationFailed)?;

        let sum_text = std::str::from_utf8(&sum_bytes).map_err(|_| {
            ChecksumFetchError::VerificationFailed("SHA256SUMS.txt is not valid UTF-8.".into())
        })?;
        let map = parse_sha256_sums(sum_text);
        let base = Path::new(target_name)
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or(target_name)
            .to_ascii_lowercase();
        map.get(&base).cloned().ok_or_else(|| {
            ChecksumFetchError::VerificationFailed(format!(
                "Signed SHA256SUMS.txt does not contain a checksum entry for '{base}'."
            ))
        })
    }

    async fn fetch_trusted_bytes(
        &self,
        url: &str,
        max_bytes: usize,
        label: &str,
    ) -> Result<Vec<u8>, ChecksumFetchError> {
        let resp = self
            .client
            .get(url)
            .header("Accept", "application/octet-stream, text/plain")
            .timeout(Duration::from_secs(10))
            .send()
            .await
            .map_err(|e| ChecksumFetchError::Transient(format!("Failed to fetch {label}: {e}")))?;

        if !resp.status().is_success() {
            return Err(ChecksumFetchError::Transient(format!(
                "Failed to fetch {label} (HTTP {}).",
                resp.status().as_u16()
            )));
        }
        if !is_trusted_download_url(resp.url().as_str()) {
            return Err(ChecksumFetchError::VerificationFailed(format!(
                "{label} redirected to an untrusted host."
            )));
        }
        if let Some(cl) = resp.content_length() {
            if cl > max_bytes as u64 {
                return Err(ChecksumFetchError::VerificationFailed(format!(
                    "{label} exceeded maximum allowed size."
                )));
            }
        }
        let mut out = Vec::new();
        let mut stream = resp.bytes_stream();
        while let Some(chunk) = stream.next().await {
            let bytes = chunk.map_err(|e| {
                ChecksumFetchError::Transient(format!("Failed reading {label}: {e}"))
            })?;
            if out.len().saturating_add(bytes.len()) > max_bytes {
                return Err(ChecksumFetchError::VerificationFailed(format!(
                    "{label} exceeded maximum allowed size."
                )));
            }
            out.extend_from_slice(&bytes);
        }
        Ok(out)
    }

    async fn stream_with_resume(
        &self,
        url: &str,
        part_path: &Path,
        final_path: &Path,
        release: &UpdateReleaseInfo,
        token: &CancellationToken,
    ) -> Result<(u64, u64, bool), DownloadAbortKind> {
        if release.expected_sha256.is_none() {
            return Err(DownloadAbortKind::Failed {
                message: "Refused to download update without a verified signed SHA-256 checksum."
                    .into(),
                preserve_part: false,
            });
        }
        let retry_delays = [1500u64, 3000, 5000];
        let max_attempts = retry_delays.len() + 1;
        let mut last_emit = Instant::now() - Duration::from_secs(1);
        let mut total_bytes = release.asset_size;
        let mut last_err = String::from("Download failed.");
        let mut preserve_part_on_fail = true;

        for attempt in 0..max_attempts {
            if token.is_cancelled() {
                return Err(DownloadAbortKind::Cancelled);
            }
            if attempt > 0 {
                let delay = retry_delays[(attempt - 1).min(retry_delays.len() - 1)];
                tokio::select! {
                    _ = token.cancelled() => return Err(DownloadAbortKind::Cancelled),
                    _ = tokio::time::sleep(Duration::from_millis(delay)) => {}
                }
            }

            let resume_offset = fs::metadata(part_path)
                .ok()
                .filter(|m| m.is_file() && m.len() > 0 && (total_bytes == 0 || m.len() < total_bytes))
                .map(|m| m.len())
                .unwrap_or(0);

            let mut req = self
                .client
                .get(url)
                .header("Accept", "application/octet-stream");
            if resume_offset > 0 {
                req = req.header("Range", format!("bytes={resume_offset}-"));
            }

            let resp = tokio::select! {
                _ = token.cancelled() => return Err(DownloadAbortKind::Cancelled),
                r = tokio::time::timeout(Duration::from_secs(DOWNLOAD_STALL_TIMEOUT_SECS), req.send()) => {
                    match r {
                        Ok(Ok(res)) => res,
                        Ok(Err(e)) => {
                            last_err = format!("Network error: {e}");
                            preserve_part_on_fail = true;
                            continue;
                        }
                        Err(_) => {
                            last_err = "Download timed out after 60 seconds of inactivity. Please retry.".into();
                            preserve_part_on_fail = true;
                            continue;
                        }
                    }
                }
            };

            let status_code = resp.status().as_u16();
            if status_code == 416 && resume_offset > 0 {
                remove_file_with_retry(part_path);
                last_err = "Download range mismatch (HTTP 416)".into();
                continue;
            }
            if !resp.status().is_success() {
                last_err = format!("Download failed (HTTP {status_code})");
                // Do not retry permanent 404/410 responses; retry transient throttling/5xx errors.
                if matches!(status_code, 403 | 408 | 429 | 500..=599) && attempt + 1 < max_attempts {
                    preserve_part_on_fail = true;
                    continue;
                }
                return Err(DownloadAbortKind::Failed {
                    message: last_err,
                    preserve_part: !matches!(status_code, 404 | 410),
                });
            }
            if !is_trusted_download_url(resp.url().as_str()) {
                return Err(DownloadAbortKind::Failed {
                    message: "Redirected to untrusted download host.".into(),
                    preserve_part: false,
                });
            }

            let (append_mode, mut downloaded_bytes) = if status_code == 206 && resume_offset > 0 {
                let cr = resp
                    .headers()
                    .get("content-range")
                    .and_then(|v| v.to_str().ok());
                if let Some((start, tot)) = parse_content_range_start(cr) {
                    if start == resume_offset {
                        if tot > 0 {
                            total_bytes = tot;
                        }
                        (true, resume_offset)
                    } else {
                        remove_file_with_retry(part_path);
                        last_err = "Unexpected Content-Range header.".into();
                        continue;
                    }
                } else {
                    remove_file_with_retry(part_path);
                    last_err = "Unexpected Content-Range header.".into();
                    continue;
                }
            } else {
                if let Some(cl) = resp.content_length() {
                    if cl > 0 {
                        total_bytes = cl;
                    }
                }
                (false, 0u64)
            };

            let max_allowed_bytes = if total_bytes > 0 {
                total_bytes.min(MAX_UPDATE_DOWNLOAD_BYTES)
            } else {
                MAX_UPDATE_DOWNLOAD_BYTES
            };

            let mut file = tokio::fs::OpenOptions::new()
                .create(true)
                .write(true)
                .append(append_mode)
                .truncate(!append_mode)
                .open(part_path)
                .await
                .map_err(|e| DownloadAbortKind::Failed {
                    message: e.to_string(),
                    preserve_part: false,
                })?;

            let session_started_at = Instant::now();
            let mut session_bytes = 0u64;
            let mut stream = resp.bytes_stream();
            let mut stream_failed = false;

            loop {
                let next_chunk = tokio::select! {
                    _ = token.cancelled() => {
                        let _ = file.flush().await;
                        drop(file);
                        return Err(DownloadAbortKind::Cancelled);
                    }
                    c = tokio::time::timeout(Duration::from_secs(DOWNLOAD_STALL_TIMEOUT_SECS), stream.next()) => c,
                };
                match next_chunk {
                    Err(_) => {
                        last_err =
                            "Download timed out after 60 seconds of inactivity. Please retry."
                                .into();
                        preserve_part_on_fail = true;
                        stream_failed = true;
                        break;
                    }
                    Ok(None) => break,
                    Ok(Some(Err(e))) => {
                        last_err = format!("Connection interrupted during download: {e}");
                        preserve_part_on_fail = true;
                        stream_failed = true;
                        break;
                    }
                    Ok(Some(Ok(bytes))) => {
                        let next_total = downloaded_bytes.saturating_add(bytes.len() as u64);
                        if next_total > max_allowed_bytes {
                            let _ = file.flush().await;
                            drop(file);
                            return Err(DownloadAbortKind::Failed {
                                message: "Downloaded payload exceeded expected maximum size.".into(),
                                preserve_part: false,
                            });
                        }
                        file.write_all(&bytes).await.map_err(|e| {
                            DownloadAbortKind::Failed {
                                message: e.to_string(),
                                preserve_part: false,
                            }
                        })?;
                        downloaded_bytes = next_total;
                        session_bytes = session_bytes.saturating_add(bytes.len() as u64);

                        if last_emit.elapsed() >= Duration::from_millis(100) {
                            last_emit = Instant::now();
                            let elapsed = session_started_at.elapsed().as_secs_f64().max(0.1);
                            let pct = if total_bytes > 0 {
                                ((downloaded_bytes as f64 / total_bytes as f64) * 100.0)
                                    .round()
                                    .min(99.0)
                            } else {
                                0.0
                            };
                            let bps = (session_bytes as f64 / elapsed).round() as u64;
                            self.emit_update(|s| {
                                s.status = UpdateStatus::Downloading;
                                s.downloaded_bytes = downloaded_bytes;
                                s.total_bytes = total_bytes;
                                s.percent = pct;
                                s.bytes_per_sec = bps;
                            });
                        }
                    }
                }
            }

            let _ = file.flush().await;
            drop(file);

            if stream_failed {
                continue;
            }
            if total_bytes > 0 && downloaded_bytes < total_bytes {
                last_err = "Connection was interrupted during download. Please retry.".into();
                preserve_part_on_fail = true;
                continue;
            }

            let part_clone = part_path.to_path_buf();
            let exp_size = (total_bytes > 0).then_some(total_bytes);
            let exp_sha = release.expected_sha256.clone();
            let ver = tokio::task::spawn_blocking(move || {
                verify_windows_executable(
                    &part_clone,
                    exp_size,
                    MIN_REAL_EXE_BYTES,
                    exp_sha.as_deref(),
                )
            })
            .await
            .map_err(|e| DownloadAbortKind::Failed {
                message: format!("Verification task failed: {e}"),
                preserve_part: false,
            })?;
            if !ver.ok || !ver.sha256_verified {
                remove_file_with_retry(part_path);
                last_err = ver
                    .reason
                    .unwrap_or_else(|| "Downloaded package failed integrity check.".into());
                preserve_part_on_fail = false;
                continue;
            }

            // Retry rename briefly to tolerate transient Windows Defender scans on newly closed .part files.
            let mut renamed = false;
            let mut rename_err = String::new();
            for retry in 0..5 {
                let _ = fs::remove_file(final_path);
                match fs::rename(part_path, final_path) {
                    Ok(()) => {
                        renamed = true;
                        break;
                    }
                    Err(e) => {
                        rename_err = e.to_string();
                        if retry < 4 {
                            tokio::time::sleep(Duration::from_millis(150 * (retry as u64 + 1)))
                                .await;
                        }
                    }
                }
            }
            if !renamed {
                return Err(DownloadAbortKind::Failed {
                    message: format!("Failed to finalize downloaded file: {rename_err}"),
                    preserve_part: true,
                });
            }

            return Ok((
                downloaded_bytes,
                if total_bytes > 0 {
                    total_bytes
                } else {
                    downloaded_bytes
                },
                ver.sha256_verified,
            ));
        }

        Err(DownloadAbortKind::Failed {
            message: last_err,
            preserve_part: preserve_part_on_fail,
        })
    }
}

fn find_checksum_asset_url(assets: &[GitHubReleaseAsset]) -> Option<String> {
    assets
        .iter()
        .find(|a| {
            let lower = a.name.to_ascii_lowercase();
            lower == "sha256sums.txt"
                && is_trusted_download_url(&a.browser_download_url)
                && (a.size == 0 || (a.size as usize) <= MAX_CHECKSUM_BYTES)
        })
        .or_else(|| {
            assets.iter().find(|a| {
                let lower = a.name.to_ascii_lowercase();
                lower == "sha256sums"
                    && is_trusted_download_url(&a.browser_download_url)
                    && (a.size == 0 || (a.size as usize) <= MAX_CHECKSUM_BYTES)
            })
        })
        .map(|a| a.browser_download_url.clone())
}

fn find_signature_asset_url(assets: &[GitHubReleaseAsset]) -> Option<String> {
    assets
        .iter()
        .find(|a| {
            let lower = a.name.to_ascii_lowercase();
            lower == "sha256sums.txt.sig"
                && is_trusted_download_url(&a.browser_download_url)
                && (a.size == 0 || (a.size as usize) <= MAX_SIGNATURE_BYTES)
        })
        .map(|a| a.browser_download_url.clone())
}

enum ChecksumFetchError {
    Transient(String),
    VerificationFailed(String),
}

impl ChecksumFetchError {
    fn into_message(self) -> String {
        match self {
            Self::Transient(m) | Self::VerificationFailed(m) => m,
        }
    }
}

fn remove_file_with_retry(path: &Path) {
    for i in 0..4 {
        if fs::remove_file(path).is_ok() || !path.exists() {
            return;
        }
        if i < 3 {
            std::thread::sleep(Duration::from_millis(80));
        }
    }
}

enum DownloadAbortKind {
    Cancelled,
    Failed { message: String, preserve_part: bool },
}

pub fn update_cache_dir() -> PathBuf {
    if let Some(local_app_data) = std::env::var_os("LOCALAPPDATA")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
    {
        return local_app_data.join("kapsul-desk").join("updates");
    }
    if let Some(app_data) = std::env::var_os("APPDATA")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
    {
        return app_data.join("kapsul-desk").join("updates");
    }
    std::env::temp_dir().join("kapsul-updates")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checksum_and_signature_asset_selection_enforces_trust_and_bounds() {
        let valid_sum = GitHubReleaseAsset {
            name: "SHA256SUMS.txt".into(),
            browser_download_url:
                "https://github.com/suleymanibis/kapsul-desk/releases/download/v2.1.0/SHA256SUMS.txt"
                    .into(),
            size: 256,
            content_type: Some("text/plain".into()),
        };
        let valid_sig = GitHubReleaseAsset {
            name: "SHA256SUMS.txt.sig".into(),
            browser_download_url:
                "https://github.com/suleymanibis/kapsul-desk/releases/download/v2.1.0/SHA256SUMS.txt.sig"
                    .into(),
            size: 89,
            content_type: Some("text/plain".into()),
        };
        let assets = vec![valid_sum.clone(), valid_sig.clone()];
        assert_eq!(
            find_checksum_asset_url(&assets).as_deref(),
            Some(valid_sum.browser_download_url.as_str())
        );
        assert_eq!(
            find_signature_asset_url(&assets).as_deref(),
            Some(valid_sig.browser_download_url.as_str())
        );

        // Reject untrusted hosts, plain HTTP, or oversized signature files
        let bad_sig_host = GitHubReleaseAsset {
            name: "SHA256SUMS.txt.sig".into(),
            browser_download_url: "https://evil.example.com/SHA256SUMS.txt.sig".into(),
            size: 89,
            content_type: None,
        };
        let bad_sig_http = GitHubReleaseAsset {
            name: "SHA256SUMS.txt.sig".into(),
            browser_download_url: "http://github.com/suleymanibis/kapsul-desk/SHA256SUMS.txt.sig"
                .into(),
            size: 89,
            content_type: None,
        };
        let oversized_sig = GitHubReleaseAsset {
            name: "SHA256SUMS.txt.sig".into(),
            browser_download_url: valid_sig.browser_download_url.clone(),
            size: (MAX_SIGNATURE_BYTES + 1) as u64,
            content_type: None,
        };
        assert!(find_signature_asset_url(&[bad_sig_host]).is_none());
        assert!(find_signature_asset_url(&[bad_sig_http]).is_none());
        assert!(find_signature_asset_url(&[oversized_sig]).is_none());
    }
}
