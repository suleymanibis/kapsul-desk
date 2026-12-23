use std::cmp::Ordering;
use std::fs;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use futures_util::StreamExt;
use kapsul_core::{
    AppSettingsPatch, DOWNLOAD_STALL_TIMEOUT_SECS, GitHubReleaseAsset, LATEST_RELEASE_API,
    MAX_CHECKSUM_BYTES, MICROSOFT_STORE_CATALOG_API, MICROSOFT_STORE_PFN_PREFIX,
    MICROSOFT_STORE_WEB_URL, RELEASES_PAGE_URL, StorageManager, StoreUpdateAvailability,
    UpdateInstallMode, UpdateReleaseInfo, UpdateState, UpdateStatus, cleanup_update_cache,
    compare_semver, is_trusted_download_url, normalize_version, now_iso, parse_content_range_start,
    parse_sha256_sums, parse_store_catalog_version, sanitize_asset_filename, select_release_asset,
    verify_windows_executable,
};
use serde::Deserialize;
use serde_json::Value;
use tauri::{AppHandle, Emitter};
use tokio::io::AsyncWriteExt;
use tokio_util::sync::CancellationToken;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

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
        let (install_mode, portable_exe_path) = detect_install_mode(is_store_package);
        let skipped = storage
            .load_user_data()
            .settings
            .skipped_update_version
            .map(|v| normalize_version(&v));
        let norm_ver = normalize_version(
            &std::env::var("KAPSUL_SIMULATE_VERSION")
                .ok()
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| current_version.to_string()),
        );

        if install_mode != UpdateInstallMode::Store {
            let _ = cleanup_update_cache(&norm_ver, &update_cache_dir(), None);
        }

        let client = reqwest::Client::builder()
            .user_agent(format!("Kapsul-Desktop/{norm_ver}"))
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
            let Ok(g) = self.inner.lock() else {
                return self.get_state();
            };
            if matches!(
                g.state.status,
                UpdateStatus::Downloading | UpdateStatus::Installing | UpdateStatus::Checking
            ) {
                return g.state.clone();
            }
            (
                g.state.status,
                g.state.current_version.clone(),
                g.state.install_mode,
            )
        };

        if !silent {
            self.emit_update(|s| {
                s.status = UpdateStatus::Checking;
                s.error_message = None;
            });
        }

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

            let store_newer =
                compare_semver(&store_cat.version, &current_version) == Ordering::Greater;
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
                s.release = Some(release_info);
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

        // Standard Installer / Portable build: query GitHub Releases latest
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
        let is_newer = compare_semver(&latest_ver, &current_version) == Ordering::Greater;
        let assets = payload.assets.unwrap_or_default();
        let chosen = select_release_asset(&assets, install_mode).cloned();
        let expected_sha = if is_newer {
            if let Some(ref asset) = chosen {
                self.fetch_sha256_for_asset(&assets, &asset.name).await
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
                s.release = Some(release_info);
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

        // Reuse cached verified binary if already present
        if let Some(ref asset_name) = release_info.asset_name {
            let cached = update_cache_dir().join(sanitize_asset_filename(asset_name));
            let ver = verify_windows_executable(
                &cached,
                (release_info.asset_size > 0).then_some(release_info.asset_size),
                65536,
                release_info.expected_sha256.as_deref(),
            );
            if ver.ok {
                let sz = release_info.asset_size;
                return self.emit_update(|s| {
                    s.status = UpdateStatus::Downloaded;
                    s.release = Some(release_info);
                    s.downloaded_path = Some(cached.to_string_lossy().into_owned());
                    s.verified_sha256 = Some(ver.sha256_verified);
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
        let (install_mode, status, release_opt, current_ver) = {
            let Ok(g) = self.inner.lock() else {
                return self.get_state();
            };
            (
                g.state.install_mode,
                g.state.status,
                g.state.release.clone(),
                g.state.current_version.clone(),
            )
        };

        if install_mode == UpdateInstallMode::Store {
            return self.get_state();
        }
        if matches!(status, UpdateStatus::Downloading | UpdateStatus::Installing) {
            return self.get_state();
        }

        let Some(release) = release_opt else {
            return self.emit_update(|s| {
                s.status = UpdateStatus::Error;
                s.error_message = Some("No downloadable Windows package found for this release.".into());
            });
        };
        let (Some(download_url), Some(asset_name)) =
            (release.download_url.clone(), release.asset_name.clone())
        else {
            return self.emit_update(|s| {
                s.status = UpdateStatus::Error;
                s.error_message = Some("No downloadable Windows package found for this release.".into());
            });
        };

        if !is_trusted_download_url(&download_url) {
            return self.emit_update(|s| {
                s.status = UpdateStatus::Error;
                s.error_message = Some("Refused untrusted update download URL.".into());
            });
        }

        let cache_dir = update_cache_dir();
        if let Err(e) = fs::create_dir_all(&cache_dir) {
            return self.emit_update(|s| {
                s.status = UpdateStatus::Error;
                s.error_message = Some(format!("Failed to create cache dir: {e}"));
            });
        }

        let sanitized = sanitize_asset_filename(&asset_name);
        let final_path = cache_dir.join(&sanitized);
        let part_path = PathBuf::from(format!("{}.part", final_path.display()));

        let existing = verify_windows_executable(
            &final_path,
            (release.asset_size > 0).then_some(release.asset_size),
            65536,
            release.expected_sha256.as_deref(),
        );
        if existing.ok {
            return self.emit_update(|s| {
                s.status = UpdateStatus::Downloaded;
                s.downloaded_path = Some(final_path.to_string_lossy().into_owned());
                s.verified_sha256 = Some(existing.sha256_verified);
                s.percent = 100.0;
                s.downloaded_bytes = release.asset_size;
                s.total_bytes = release.asset_size;
                s.bytes_per_sec = 0;
                s.error_message = None;
            });
        }

        let token = CancellationToken::new();
        if let Ok(mut g) = self.inner.lock() {
            g.cancel_token = Some(token.clone());
        }

        self.emit_update(|s| {
            s.status = UpdateStatus::Downloading;
            s.percent = 0.0;
            s.downloaded_bytes = 0;
            s.total_bytes = release.asset_size;
            s.bytes_per_sec = 0;
            s.downloaded_path = None;
            s.verified_sha256 = Some(false);
            s.error_message = None;
        });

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
                let _ = fs::remove_file(&part_path);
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
            Err(DownloadAbortKind::Failed(msg)) => {
                let _ = fs::remove_file(&part_path);
                self.emit_update(|s| {
                    s.status = UpdateStatus::Error;
                    s.bytes_per_sec = 0;
                    s.error_message = Some(msg);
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
        let (install_mode, status, downloaded_path, release, portable_exe) = {
            let Ok(g) = self.inner.lock() else {
                return Err("Updater state unavailable.".into());
            };
            (
                g.state.install_mode,
                g.state.status,
                g.state.downloaded_path.clone(),
                g.state.release.clone(),
                g.portable_exe_path.clone(),
            )
        };

        if install_mode == UpdateInstallMode::Store {
            return Err("Microsoft Store builds must be updated through Microsoft Store.".into());
        }
        if status == UpdateStatus::Installing {
            return Ok(());
        }
        let Some(file_str) = downloaded_path else {
            return Err("No downloaded update file found.".into());
        };
        let file_path = PathBuf::from(&file_str);
        let cache_dir = update_cache_dir();
        if !file_path.starts_with(&cache_dir) {
            return Err("Update path outside cache directory.".into());
        }

        let ver = verify_windows_executable(
            &file_path,
            release.as_ref().and_then(|r| (r.asset_size > 0).then_some(r.asset_size)),
            65536,
            release.as_ref().and_then(|r| r.expected_sha256.as_deref()),
        );
        if !ver.ok {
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

        // Launch verified installer/portable directly without spawning PowerShell
        if install_mode == UpdateInstallMode::Portable {
            if let Some(target_portable) = portable_exe {
                let staged = PathBuf::from(format!("{}.kapsul-new", target_portable.display()));
                if fs::copy(&file_path, &staged).is_ok() {
                    let _ = Command::new(&staged)
                        .creation_flags(CREATE_NO_WINDOW)
                        .spawn();
                } else {
                    Command::new(&file_path)
                        .spawn()
                        .map_err(|e| format!("Failed to launch portable update: {e}"))?;
                }
            } else {
                Command::new(&file_path)
                    .spawn()
                    .map_err(|e| format!("Failed to launch portable update: {e}"))?;
            }
        } else {
            Command::new(&file_path)
                .current_dir(file_path.parent().unwrap_or(&cache_dir))
                .spawn()
                .map_err(|e| format!("Failed to launch installer: {e}"))?;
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

    async fn fetch_sha256_for_asset(
        &self,
        assets: &[GitHubReleaseAsset],
        target_name: &str,
    ) -> Option<String> {
        let sum_asset = assets.iter().find(|a| {
            let lower = a.name.to_ascii_lowercase();
            (lower == "sha256sums" || lower == "sha256sums.txt")
                && is_trusted_download_url(&a.browser_download_url)
                && (a.size == 0 || (a.size as usize) <= MAX_CHECKSUM_BYTES)
        })?;

        let resp = self
            .client
            .get(&sum_asset.browser_download_url)
            .header("Accept", "text/plain")
            .timeout(Duration::from_secs(10))
            .send()
            .await
            .ok()?;
        if !resp.status().is_success() || !is_trusted_download_url(resp.url().as_str()) {
            return None;
        }
        let text = resp.text().await.ok()?;
        if text.len() > MAX_CHECKSUM_BYTES {
            return None;
        }
        let map = parse_sha256_sums(&text);
        let base = Path::new(target_name)
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or(target_name)
            .to_ascii_lowercase();
        map.get(&base).cloned()
    }

    async fn stream_with_resume(
        &self,
        url: &str,
        part_path: &Path,
        final_path: &Path,
        release: &UpdateReleaseInfo,
        token: &CancellationToken,
    ) -> Result<(u64, u64, bool), DownloadAbortKind> {
        let retry_delays = [1500u64, 3000, 5000];
        let max_attempts = retry_delays.len() + 1;
        let started_at = Instant::now();
        let mut last_emit = Instant::now() - Duration::from_secs(1);
        let mut total_bytes = release.asset_size;
        let mut last_err = String::from("Download failed.");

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
                            continue;
                        }
                        Err(_) => {
                            return Err(DownloadAbortKind::Failed(
                                "Download timed out after 60 seconds of inactivity. Please retry.".into()
                            ));
                        }
                    }
                }
            };

            let status_code = resp.status().as_u16();
            if status_code == 416 && resume_offset > 0 {
                let _ = fs::remove_file(part_path);
                last_err = "Download range mismatch (HTTP 416)".into();
                continue;
            }
            if !resp.status().is_success() {
                last_err = format!("Download failed (HTTP {status_code})");
                if matches!(status_code, 403 | 404 | 408 | 410 | 429 | 500..=599)
                    && attempt + 1 < max_attempts
                {
                    continue;
                }
                return Err(DownloadAbortKind::Failed(last_err));
            }
            if !is_trusted_download_url(resp.url().as_str()) {
                return Err(DownloadAbortKind::Failed(
                    "Redirected to untrusted download host.".into(),
                ));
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
                        let _ = fs::remove_file(part_path);
                        last_err = "Unexpected Content-Range header.".into();
                        continue;
                    }
                } else {
                    let _ = fs::remove_file(part_path);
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

            let mut file = tokio::fs::OpenOptions::new()
                .create(true)
                .write(true)
                .append(append_mode)
                .truncate(!append_mode)
                .open(part_path)
                .await
                .map_err(|e| DownloadAbortKind::Failed(e.to_string()))?;

            let mut stream = resp.bytes_stream();
            let mut stream_failed = false;

            loop {
                let next_chunk = tokio::select! {
                    _ = token.cancelled() => return Err(DownloadAbortKind::Cancelled),
                    c = tokio::time::timeout(Duration::from_secs(DOWNLOAD_STALL_TIMEOUT_SECS), stream.next()) => c,
                };
                match next_chunk {
                    Err(_) => {
                        return Err(DownloadAbortKind::Failed(
                            "Download timed out after 60 seconds of inactivity. Please retry.".into(),
                        ));
                    }
                    Ok(None) => break,
                    Ok(Some(Err(e))) => {
                        last_err = format!("Connection interrupted during download: {e}");
                        stream_failed = true;
                        break;
                    }
                    Ok(Some(Ok(bytes))) => {
                        file.write_all(&bytes)
                            .await
                            .map_err(|e| DownloadAbortKind::Failed(e.to_string()))?;
                        downloaded_bytes += bytes.len() as u64;

                        if last_emit.elapsed() >= Duration::from_millis(100) {
                            last_emit = Instant::now();
                            let elapsed = started_at.elapsed().as_secs_f64().max(0.1);
                            let pct = if total_bytes > 0 {
                                ((downloaded_bytes as f64 / total_bytes as f64) * 100.0)
                                    .round()
                                    .min(99.0)
                            } else {
                                0.0
                            };
                            let bps = (downloaded_bytes as f64 / elapsed).round() as u64;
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
                continue;
            }

            let ver = verify_windows_executable(
                part_path,
                (total_bytes > 0).then_some(total_bytes),
                65536,
                release.expected_sha256.as_deref(),
            );
            if !ver.ok {
                let _ = fs::remove_file(part_path);
                last_err = ver
                    .reason
                    .unwrap_or_else(|| "Downloaded package failed integrity check.".into());
                continue;
            }

            let _ = fs::remove_file(final_path);
            fs::rename(part_path, final_path)
                .map_err(|e| DownloadAbortKind::Failed(e.to_string()))?;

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

        Err(DownloadAbortKind::Failed(last_err))
    }
}

enum DownloadAbortKind {
    Cancelled,
    Failed(String),
}

pub fn update_cache_dir() -> PathBuf {
    std::env::temp_dir().join("kapsul-updates")
}

fn detect_install_mode(is_store_package: bool) -> (UpdateInstallMode, Option<PathBuf>) {
    if is_store_package {
        return (UpdateInstallMode::Store, None);
    }
    if let Ok(exe) = std::env::current_exe() {
        let exe_str = exe.to_string_lossy();
        if exe_str.to_ascii_lowercase().contains("\\windowsapps\\") {
            return (UpdateInstallMode::Store, None);
        }
        if exe_str.to_ascii_lowercase().contains("portable") {
            return (UpdateInstallMode::Portable, Some(exe));
        }
    }
    if let Ok(p) = std::env::var("PORTABLE_EXECUTABLE_FILE") {
        let trimmed = p.trim();
        if !trimmed.is_empty() && trimmed.to_ascii_lowercase().ends_with(".exe") {
            return (UpdateInstallMode::Portable, Some(PathBuf::from(trimmed)));
        }
    }
    (UpdateInstallMode::Installer, None)
}
