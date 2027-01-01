use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use chrono::{DateTime, Datelike, Duration as ChronoDuration, Local, NaiveDate, Timelike};
use crate::crypto::fill_os_random;
use serde::{Deserialize, Serialize};

use crate::categories::{CategorizeInput, categorize_app};
use crate::storage::now_iso;
use crate::types::{
    AppCategoryId, AppUsageSummary, InstalledApp, UsageRange, UsageSnapshot, UsageTimelinePoint,
};

fn ignored_processes() -> &'static HashSet<&'static str> {
    static SET: OnceLock<HashSet<&'static str>> = OnceLock::new();
    SET.get_or_init(|| {
        [
            "idle",
            "system",
            "registry",
            "smss",
            "csrss",
            "wininit",
            "services",
            "lsass",
            "svchost",
            "fontdrvhost",
            "winlogon",
            "dwm",
            "memory compression",
            "sihost",
            "taskhostw",
            "ctfmon",
            "conhost",
            "runtimebroker",
            "searchhost",
            "searchindexer",
            "startmenuexperiencehost",
            "shellexperiencehost",
            "textinputhost",
            "lockapp",
            "dllhost",
            "wmiprvse",
            "spoolsv",
            "audiodg",
            "msmpeng",
            "nissrv",
            "securityhealthservice",
            "securityhealthsystray",
            "smartscreen",
            "applicationframehost",
            "backgroundtaskhost",
            "compattelrunner",
            "trustedinstaller",
            "tiworker",
            "wuauclt",
            "usoclient",
            "mousocoreworker",
            "powershell",
            "pwsh",
            "cmd",
            "wscript",
            "cscript",
            "electron",
        ]
        .into_iter()
        .collect()
    })
}

fn friendly_process_names() -> &'static HashMap<&'static str, &'static str> {
    static MAP: OnceLock<HashMap<&'static str, &'static str>> = OnceLock::new();
    MAP.get_or_init(|| {
        [
            ("code", "Visual Studio Code"),
            ("chrome", "Google Chrome"),
            ("msedge", "Microsoft Edge"),
            ("firefox", "Mozilla Firefox"),
            ("brave", "Brave Browser"),
            ("opera", "Opera"),
            ("idea64", "IntelliJ IDEA"),
            ("pycharm64", "PyCharm"),
            ("webstorm64", "WebStorm"),
            ("clion64", "CLion"),
            ("rider64", "JetBrains Rider"),
            ("datagrip64", "DataGrip"),
            ("studio64", "Android Studio"),
            ("devenv", "Visual Studio"),
            ("cursor", "Cursor"),
            ("antigravity", "Antigravity"),
            ("discord", "Discord"),
            ("slack", "Slack"),
            ("spotify", "Spotify"),
            ("steam", "Steam"),
            ("steamwebhelper", "Steam"),
            ("epicgameslauncher", "Epic Games Launcher"),
            ("riotclientservices", "Riot Client"),
            ("riotclientux", "Riot Client"),
            ("valorant", "VALORANT"),
            ("valorant-win64-shipping", "VALORANT"),
            ("leagueclient", "League of Legends"),
            ("league of legends", "League of Legends"),
            ("cs2", "Counter-Strike 2"),
            ("docker desktop", "Docker Desktop"),
            ("obs64", "OBS Studio"),
            ("photoshop", "Adobe Photoshop"),
            ("premiere", "Adobe Premiere Pro"),
            ("afterfx", "Adobe After Effects"),
            ("blender", "Blender"),
            ("vlc", "VLC Media Player"),
            ("telegram", "Telegram"),
            ("whatsapp", "WhatsApp"),
            ("winword", "Microsoft Word"),
            ("excel", "Microsoft Excel"),
            ("powerpnt", "Microsoft PowerPoint"),
            ("onenote", "Microsoft OneNote"),
            ("outlook", "Microsoft Outlook"),
            ("notion", "Notion"),
            ("obsidian", "Obsidian"),
            ("windowsterminal", "Windows Terminal"),
            ("explorer", "File Explorer"),
            ("kapsul", "Kapsül"),
            ("kapsul-desk", "Kapsül"),
            ("totalcmd64", "Total Commander"),
            ("qbittorrent", "qBittorrent"),
            ("zoom", "Zoom"),
            ("ms-teams", "Microsoft Teams"),
            ("teams", "Microsoft Teams"),
            ("vivaldi", "Vivaldi"),
            ("arc", "Arc"),
            ("zen", "Zen Browser"),
            ("thunderbird", "Mozilla Thunderbird"),
            ("figma", "Figma"),
            ("resolve", "DaVinci Resolve"),
            ("capcut", "CapCut"),
            ("gimp-2.10", "GIMP"),
            ("krita", "Krita"),
            ("audacity", "Audacity"),
            ("notepad++", "Notepad++"),
            ("sublime_text", "Sublime Text"),
            ("windsurf", "Windsurf"),
            ("zed", "Zed"),
            ("goland64", "GoLand"),
            ("phpstorm64", "PhpStorm"),
            ("postman", "Postman"),
            ("dbeaver", "DBeaver"),
            ("githubdesktop", "GitHub Desktop"),
            ("gitkraken", "GitKraken"),
            ("robloxplayerbeta", "Roblox"),
            ("eadesktop", "EA app"),
            ("upc", "Ubisoft Connect"),
            ("battle.net", "Battle.net"),
            ("galaxyclient", "GOG Galaxy"),
            ("playnite.desktopapp", "Playnite"),
            ("lghub", "Logitech G HUB"),
            ("logioptionsplus_ui", "Logi Options+"),
            ("icue", "CORSAIR iCUE"),
            ("msiafterburner", "MSI Afterburner"),
            ("anydesk", "AnyDesk"),
            ("teamviewer", "TeamViewer"),
            ("parsec", "Parsec"),
            ("sharex", "ShareX"),
            ("everything", "Everything"),
            ("acrobat", "Adobe Acrobat"),
            ("acrord32", "Adobe Acrobat Reader"),
            ("soffice.bin", "LibreOffice"),
            ("bitwarden", "Bitwarden"),
            ("1password", "1Password"),
            ("keepassxc", "KeePassXC"),
            ("protonvpn", "Proton VPN"),
            ("nordvpn", "NordVPN"),
            ("filezilla", "FileZilla"),
            ("winscp", "WinSCP"),
            ("mpv", "mpv"),
            ("potplayermini64", "PotPlayer"),
            ("idman", "Internet Download Manager"),
        ]
        .into_iter()
        .collect()
    })
}

fn slugify_ascii(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut prev_dash = false;
    for ch in input.chars() {
        let lower = ch.to_ascii_lowercase();
        if lower.is_ascii_alphanumeric() {
            out.push(lower);
            prev_dash = false;
        } else if !prev_dash {
            out.push('-');
            prev_dash = true;
        }
    }
    out.trim_matches('-').to_string()
}

pub fn normalize_app_process_key(proc_name: &str, desc: Option<&str>) -> (String, String, bool) {
    let trimmed = proc_name.trim();
    let lower = trimmed
        .to_ascii_lowercase()
        .strip_suffix(".exe")
        .unwrap_or(&trimmed.to_ascii_lowercase())
        .trim()
        .to_string();

    if let Some(&friendly) = friendly_process_names().get(lower.as_str()) {
        return (slugify_ascii(friendly), friendly.to_string(), true);
    }
    if lower.starts_with("steamweb") {
        return ("steam".into(), "Steam".into(), true);
    }
    if lower.starts_with("msedgewebview") {
        return ("microsoft-edge".into(), "Microsoft Edge".into(), true);
    }
    if lower.starts_with("chrome") {
        return ("google-chrome".into(), "Google Chrome".into(), true);
    }
    if lower.starts_with("discord") {
        return ("discord".into(), "Discord".into(), true);
    }

    let clean_desc = desc.unwrap_or("").trim();
    let desc_lower = clean_desc.to_ascii_lowercase();
    let use_desc = clean_desc.chars().count() >= 2
        && clean_desc.chars().count() <= 48
        && !desc_lower.contains("host process")
        && !desc_lower.contains("windows");

    let display_name = if use_desc {
        clean_desc.to_string()
    } else {
        trimmed
            .strip_suffix(".exe")
            .or_else(|| trimmed.strip_suffix(".EXE"))
            .unwrap_or(trimmed)
            .to_string()
    };
    let key = {
        let s = slugify_ascii(&lower);
        if s.is_empty() {
            "unknown".to_string()
        } else {
            s
        }
    };
    (key, display_name, false)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UsageSamplingMode {
    Active,
    Window,
    Background,
}

impl UsageSamplingMode {
    pub fn interval_ms(self) -> u64 {
        match self {
            Self::Active => 10_000,
            Self::Window => 20_000,
            Self::Background => 45_000,
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DailyBucket {
    #[serde(default)]
    pub active_seconds: u64,
    #[serde(default)]
    pub running_seconds: u64,
    #[serde(default)]
    pub ram_sum_bytes: u64,
    #[serde(default)]
    pub peak_ram_bytes: u64,
    #[serde(default)]
    pub cpu_pct_sum: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cpu_sample_count: Option<u64>,
    #[serde(default)]
    pub gpu_pct_sum: f64,
    #[serde(default)]
    pub sample_count: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hourly_active: Option<BTreeMap<String, u64>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hourly_running: Option<BTreeMap<String, u64>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersistedAppRecord {
    pub key: String,
    pub display_name: String,
    pub process_name: String,
    pub executable_path: String,
    pub category: AppCategoryId,
    #[serde(default)]
    pub storage_bytes: u64,
    pub last_seen_at: String,
    #[serde(default)]
    pub daily: BTreeMap<String, DailyBucket>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersistedUsageFile {
    pub version: u32,
    #[serde(default)]
    pub records: BTreeMap<String, PersistedAppRecord>,
}

#[derive(Debug, Clone, Default)]
pub struct LiveMetricState {
    pub is_running_now: bool,
    pub is_foreground_now: bool,
    pub live_ram_bytes: u64,
    pub live_cpu_pct: f64,
    pub live_gpu_pct: f64,
}

#[derive(Debug, Clone)]
pub struct RawSampleProcess {
    pub pid: u32,
    pub name: String,
    pub path: String,
    pub desc: String,
    pub ram_bytes: u64,
    pub cpu_ms: f64,
    pub has_window: bool,
}

#[derive(Debug, Clone)]
pub struct RawSamplePayload {
    pub fg_pid: u32,
    pub cpu_count: usize,
    pub ts_ms: u64,
    pub procs: Vec<RawSampleProcess>,
    pub gpu_by_pid: HashMap<u32, f64>,
}

pub fn format_date_key(date: NaiveDate) -> String {
    format!("{:04}-{:02}-{:02}", date.year(), date.month(), date.day())
}

pub fn build_usage_timeline(
    records: &BTreeMap<String, PersistedAppRecord>,
    range: UsageRange,
    now_local: DateTime<Local>,
) -> Vec<UsageTimelinePoint> {
    let today_date = now_local.date_naive();
    let today_key = format_date_key(today_date);
    let current_hour = format!("{:02}", now_local.hour());

    if range == UsageRange::Today {
        let mut active_by_hour: HashMap<String, u64> = HashMap::new();
        let mut running_max_by_hour: HashMap<String, u64> = HashMap::new();

        for rec in records.values() {
            let Some(bucket) = rec.daily.get(&today_key) else {
                continue;
            };
            if let Some(ref ha) = bucket.hourly_active {
                for (hr, &secs) in ha {
                    *active_by_hour.entry(hr.clone()).or_insert(0) += secs;
                }
            }
            if let Some(ref hr_map) = bucket.hourly_running {
                for (hr, &secs) in hr_map {
                    let entry = running_max_by_hour.entry(hr.clone()).or_insert(0);
                    if secs > *entry {
                        *entry = secs;
                    }
                }
            }
        }

        return (0..24)
            .map(|h| {
                let hr = format!("{h:02}");
                UsageTimelinePoint {
                    key: format!("{today_key}T{hr}"),
                    label: format!("{hr}:00"),
                    active_seconds: active_by_hour.get(&hr).copied().unwrap_or(0).min(3600),
                    running_seconds: running_max_by_hour.get(&hr).copied().unwrap_or(0).min(3600),
                    is_current: Some(hr == current_hour),
                }
            })
            .collect();
    }

    let day_count: i64 = if range == UsageRange::SevenDays { 7 } else { 14 };
    let mut active_by_day: HashMap<String, u64> = HashMap::new();
    let mut running_max_by_day: HashMap<String, u64> = HashMap::new();

    for rec in records.values() {
        for (day_key, bucket) in &rec.daily {
            *active_by_day.entry(day_key.clone()).or_insert(0) += bucket.active_seconds;
            let entry = running_max_by_day.entry(day_key.clone()).or_insert(0);
            if bucket.running_seconds > *entry {
                *entry = bucket.running_seconds;
            }
        }
    }

    let mut points = Vec::with_capacity(day_count as usize);
    for offset in (0..day_count).rev() {
        let d = today_date - ChronoDuration::days(offset);
        let key = format_date_key(d);
        points.push(UsageTimelinePoint {
            key: key.clone(),
            label: key.clone(),
            active_seconds: active_by_day.get(&key).copied().unwrap_or(0),
            running_seconds: running_max_by_day.get(&key).copied().unwrap_or(0),
            is_current: Some(key == today_key),
        });
    }
    points
}

pub struct UsageTrackerStore {
    data_dir: PathBuf,
    loaded: bool,
    load_failed: bool,
    running: bool,
    paused: bool,
    mode: UsageSamplingMode,
    active_boost_until: Option<Instant>,
    records: BTreeMap<String, PersistedAppRecord>,
    live_map: HashMap<String, LiveMetricState>,
    prev_pid_cpu_ms: HashMap<String, f64>,
    prev_sample_ts_ms: u64,
    last_sampled_at: Option<String>,
    installed_size_index: HashMap<String, u64>,
    folder_size_cache: HashMap<String, u64>,
    dirty: bool,
    last_save: Option<Instant>,
}

impl UsageTrackerStore {
    pub fn new(data_dir: PathBuf) -> Self {
        Self {
            data_dir,
            loaded: false,
            load_failed: false,
            running: false,
            paused: false,
            mode: UsageSamplingMode::Background,
            active_boost_until: None,
            records: BTreeMap::new(),
            live_map: HashMap::new(),
            prev_pid_cpu_ms: HashMap::new(),
            prev_sample_ts_ms: 0,
            last_sampled_at: None,
            installed_size_index: HashMap::new(),
            folder_size_cache: HashMap::new(),
            dirty: false,
            last_save: None,
        }
    }

    fn store_path(&self) -> PathBuf {
        self.data_dir.join("usage-stats.json")
    }

    pub fn ensure_loaded(&mut self) {
        if self.loaded {
            return;
        }
        let path = self.store_path();
        match fs::read_to_string(&path) {
            Ok(raw) => {
                let trimmed = raw.strip_prefix('\u{feff}').unwrap_or(&raw);
                match serde_json::from_str::<PersistedUsageFile>(trimmed) {
                    Ok(parsed) => {
                        self.records = parsed.records;
                        self.prune_stale_daily_buckets(365);
                        self.loaded = true;
                        self.load_failed = false;
                    }
                    Err(_) => {
                        // Preserve corrupt history file as a backup before starting fresh
                        let backup = self.data_dir.join(format!(
                            "usage-stats.corrupt.{}.json",
                            chrono::Utc::now().timestamp_millis()
                        ));
                        let _ = fs::copy(&path, &backup);
                        self.loaded = true;
                        self.load_failed = false;
                    }
                }
            }
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
                self.loaded = true;
                self.load_failed = false;
            }
            Err(_) => {
                // Transient I/O / lock error: keep load_failed=true so flush_save never overwrites 365d history
                self.load_failed = true;
            }
        }
    }

    fn prune_stale_daily_buckets(&mut self, max_retention_days: i64) {
        let cutoff = Local::now().date_naive() - ChronoDuration::days(max_retention_days);
        let cutoff_key = format_date_key(cutoff);
        let mut empty_keys = Vec::new();

        for (rec_key, rec) in &mut self.records {
            let before = rec.daily.len();
            rec.daily.retain(|day_key, _| day_key.as_str() >= cutoff_key.as_str());
            if rec.daily.len() != before {
                self.dirty = true;
            }
            if rec.daily.is_empty() {
                empty_keys.push(rec_key.clone());
            }
        }
        for k in empty_keys {
            self.records.remove(&k);
            self.dirty = true;
        }
    }

    pub fn flush_save(&mut self, force: bool) {
        if self.load_failed {
            self.ensure_loaded();
            if self.load_failed {
                return;
            }
        }
        if !self.dirty && !force {
            return;
        }
        if !force {
            if let Some(last) = self.last_save {
                if last.elapsed() < Duration::from_secs(20) {
                    return;
                }
            }
        }
        self.last_save = Some(Instant::now());
        let _ = fs::create_dir_all(&self.data_dir);
        #[derive(Serialize)]
        struct BorrowedUsageFile<'a> {
            version: u32,
            records: &'a BTreeMap<String, PersistedAppRecord>,
        }
        let payload = BorrowedUsageFile {
            version: 1,
            records: &self.records,
        };
        let Ok(json) = serde_json::to_string(&payload) else {
            return;
        };
        let mut rand_bytes = [0u8; 4];
        fill_os_random(&mut rand_bytes);
        let tmp_path = self
            .data_dir
            .join(format!("usage-stats.{}.tmp", hex::encode(rand_bytes)));
        let res = (|| -> std::io::Result<()> {
            let mut f = File::create(&tmp_path)?;
            f.write_all(json.as_bytes())?;
            f.sync_all()?;
            drop(f);
            fs::rename(&tmp_path, self.store_path())?;
            Ok(())
        })();
        if res.is_ok() {
            self.dirty = false;
        } else {
            let _ = fs::remove_file(&tmp_path);
        }
    }

    pub fn set_running(&mut self, running: bool) {
        self.running = running;
    }

    pub fn set_paused(&mut self, paused: bool) {
        self.paused = paused;
        if paused {
            self.flush_save(false);
        }
    }

    pub fn is_paused(&self) -> bool {
        self.paused
    }

    pub fn set_mode(&mut self, mode: UsageSamplingMode) {
        self.mode = mode;
        if mode == UsageSamplingMode::Background {
            self.active_boost_until = None;
        }
    }

    pub fn boost_active_mode(&mut self, duration: Duration) {
        let target = Instant::now() + duration;
        self.active_boost_until = Some(match self.active_boost_until {
            Some(prev) if prev > target => prev,
            _ => target,
        });
    }

    pub fn effective_mode(&self) -> UsageSamplingMode {
        if let Some(until) = self.active_boost_until {
            if until > Instant::now() {
                return UsageSamplingMode::Active;
            }
        }
        self.mode
    }

    pub fn current_interval_ms(&self) -> u64 {
        self.effective_mode().interval_ms()
    }

    pub fn seed_installed_apps(&mut self, apps: &[InstalledApp]) {
        for app in apps {
            if let Some(sz) = app.size_bytes {
                if sz > 0 {
                    self.installed_size_index
                        .insert(app.name.to_lowercase(), sz);
                    if let Some(ref loc) = app.install_location {
                        self.installed_size_index
                            .insert(loc.trim().replace('/', "\\").to_lowercase(), sz);
                    }
                }
            }
        }
    }

    fn estimate_storage_for_app(&mut self, display_name: &str, exec_path: &str) -> u64 {
        if let Some(&sz) = self.installed_size_index.get(&display_name.to_lowercase()) {
            if sz > 0 {
                return sz;
            }
        }
        if exec_path.is_empty() {
            return 0;
        }
        let pb = Path::new(exec_path);
        let Some(parent) = pb.parent() else {
            return 0;
        };
        let parent_lower = parent.to_string_lossy().replace('/', "\\").to_lowercase();
        if matches!(
            parent_lower.as_str(),
            "c:\\windows" | "c:\\windows\\system32" | "c:\\program files" | "c:\\program files (x86)"
        ) {
            return fs::metadata(pb).map(|m| m.len()).unwrap_or(0);
        }

        for (loc, &sz) in &self.installed_size_index {
            if !loc.contains('\\') {
                continue;
            }
            let clean = loc.trim_end_matches('\\');
            if clean.split('\\').filter(|s| !s.is_empty()).count() < 3 {
                continue;
            }
            if parent_lower == clean || parent_lower.starts_with(&format!("{clean}\\")) {
                return sz;
            }
        }

        if let Some(&cached) = self.folder_size_cache.get(&parent_lower) {
            return cached;
        }

        // Fast bounded directory size estimation (depth 2, max 350 files)
        let mut total = 0u64;
        let mut count = 0usize;
        fn walk(dir: &Path, depth: usize, total: &mut u64, count: &mut usize) {
            if *count > 350 {
                return;
            }
            let Ok(entries) = fs::read_dir(dir) else {
                return;
            };
            for entry in entries.flatten() {
                if *count > 350 {
                    break;
                }
                *count += 1;
                let fp = entry.path();
                let Ok(meta) = fs::symlink_metadata(&fp) else {
                    continue;
                };
                if meta.is_file() {
                    *total = total.saturating_add(meta.len());
                } else if meta.is_dir() && depth < 2 {
                    walk(&fp, depth + 1, total, count);
                }
            }
        }
        walk(parent, 0, &mut total, &mut count);
        if self.folder_size_cache.len() >= 500 {
            if let Some(first_key) = self.folder_size_cache.keys().next().cloned() {
                self.folder_size_cache.remove(&first_key);
            }
        }
        self.folder_size_cache.insert(parent_lower, total);
        total
    }

    pub fn ingest_sample(&mut self, sample: RawSamplePayload) {
        self.ensure_loaded();
        let cpu_count = sample.cpu_count.max(1) as f64;
        let raw_delta_ms = if self.prev_sample_ts_ms > 0 {
            sample.ts_ms.saturating_sub(self.prev_sample_ts_ms)
        } else {
            0
        };
        let current_interval = self.current_interval_ms();
        let sleep_gap_threshold = 45_000u64.max((current_interval * 5) / 2);
        let resumed_from_sleep = raw_delta_ms > sleep_gap_threshold;
        let delta_wall_ms = if self.prev_sample_ts_ms > 0 && !resumed_from_sleep {
            raw_delta_ms.max(1000)
        } else {
            current_interval
        };
        let delta_sec = ((delta_wall_ms + 500) / 1000).max(1);

        struct GroupAgg {
            display_name: String,
            process_name: String,
            executable_path: String,
            ram_bytes: u64,
            cpu_pct: f64,
            has_cpu_delta: bool,
            gpu_pct: f64,
            is_foreground: bool,
            has_window: bool,
            is_known_friendly: bool,
        }

        let mut grouped: HashMap<String, GroupAgg> = HashMap::new();
        let mut next_pid_cpu: HashMap<String, f64> = HashMap::new();

        for proc in &sample.procs {
            let lower = proc
                .name
                .to_ascii_lowercase()
                .strip_suffix(".exe")
                .unwrap_or(&proc.name.to_ascii_lowercase())
                .to_string();
            let pid_key = format!("{}:{lower}", proc.pid);
            next_pid_cpu.insert(pid_key.clone(), proc.cpu_ms);
            if lower.is_empty() || ignored_processes().contains(lower.as_str()) {
                continue;
            }

            let mut cpu_pct = 0.0;
            let mut got_cpu_delta = false;
            if !resumed_from_sleep && self.prev_sample_ts_ms > 0 {
                if let Some(&prev_cpu) = self.prev_pid_cpu_ms.get(&pid_key) {
                    if proc.cpu_ms >= prev_cpu {
                        cpu_pct = (((proc.cpu_ms - prev_cpu) / (delta_wall_ms as f64 * cpu_count))
                            * 100.0)
                            .min(100.0);
                        got_cpu_delta = true;
                    }
                }
            }

            let gpu_pct = sample.gpu_by_pid.get(&proc.pid).copied().unwrap_or(0.0);
            let (key, display_name, is_known_friendly) =
                normalize_app_process_key(&proc.name, Some(&proc.desc));

            let entry = grouped.entry(key).or_insert_with(|| GroupAgg {
                display_name,
                process_name: proc
                    .name
                    .strip_suffix(".exe")
                    .or_else(|| proc.name.strip_suffix(".EXE"))
                    .unwrap_or(&proc.name)
                    .to_string(),
                executable_path: proc.path.clone(),
                ram_bytes: 0,
                cpu_pct: 0.0,
                has_cpu_delta: false,
                gpu_pct: 0.0,
                is_foreground: false,
                has_window: false,
                is_known_friendly: false,
            });
            entry.ram_bytes = entry.ram_bytes.saturating_add(proc.ram_bytes);
            entry.cpu_pct = (entry.cpu_pct + cpu_pct).min(100.0);
            if got_cpu_delta {
                entry.has_cpu_delta = true;
            }
            entry.gpu_pct = (entry.gpu_pct + gpu_pct).min(100.0);
            if proc.pid == sample.fg_pid {
                entry.is_foreground = true;
            }
            if proc.has_window {
                entry.has_window = true;
            }
            if is_known_friendly {
                entry.is_known_friendly = true;
            }
            if entry.executable_path.is_empty() && !proc.path.is_empty() {
                entry.executable_path = proc.path.clone();
            }
        }

        self.prev_pid_cpu_ms = next_pid_cpu;
        self.prev_sample_ts_ms = sample.ts_ms;
        let now_str = now_iso();
        self.last_sampled_at = Some(now_str.clone());

        let now_local = Local::now();
        let today = format_date_key(now_local.date_naive());
        let hour_key = format!("{:02}", now_local.hour());
        let mut next_live: HashMap<String, LiveMetricState> = HashMap::new();

        for (key, item) in grouped {
            if !item.has_window && !item.is_foreground && !item.is_known_friendly {
                continue;
            }

            next_live.insert(
                key.clone(),
                LiveMetricState {
                    is_running_now: true,
                    is_foreground_now: item.is_foreground,
                    live_ram_bytes: item.ram_bytes,
                    live_cpu_pct: (item.cpu_pct * 10.0).round() / 10.0,
                    live_gpu_pct: (item.gpu_pct * 10.0).round() / 10.0,
                },
            );

            let needs_storage = self
                .records
                .get(&key)
                .map(|r| r.storage_bytes == 0)
                .unwrap_or(true);
            let exec_for_est = self
                .records
                .get(&key)
                .map(|r| {
                    if r.executable_path.is_empty() {
                        item.executable_path.clone()
                    } else {
                        r.executable_path.clone()
                    }
                })
                .unwrap_or_else(|| item.executable_path.clone());
            let estimated_storage = if needs_storage
                && (!exec_for_est.is_empty() || !item.display_name.is_empty())
            {
                self.estimate_storage_for_app(&item.display_name, &exec_for_est)
            } else {
                0
            };

            let rec = self.records.entry(key.clone()).or_insert_with(|| {
                let cat = categorize_app(&CategorizeInput {
                    name: item.display_name.clone(),
                    publisher: None,
                    install_location: None,
                    launch_target: Some(item.executable_path.clone()),
                    sources: Vec::new(),
                });
                PersistedAppRecord {
                    key: key.clone(),
                    display_name: item.display_name.clone(),
                    process_name: item.process_name.clone(),
                    executable_path: item.executable_path.clone(),
                    category: cat.category,
                    storage_bytes: 0,
                    last_seen_at: now_str.clone(),
                    daily: BTreeMap::new(),
                }
            });

            rec.last_seen_at = now_str.clone();
            if rec.executable_path.is_empty() && !item.executable_path.is_empty() {
                rec.executable_path = item.executable_path.clone();
            }
            if rec.storage_bytes == 0 && estimated_storage > 0 {
                rec.storage_bytes = estimated_storage;
            }

            let bucket = rec.daily.entry(today.clone()).or_default();
            bucket.running_seconds = bucket.running_seconds.saturating_add(delta_sec);
            *bucket
                .hourly_running
                .get_or_insert_with(BTreeMap::new)
                .entry(hour_key.clone())
                .or_insert(0) += delta_sec;
            if item.is_foreground {
                bucket.active_seconds = bucket.active_seconds.saturating_add(delta_sec);
                *bucket
                    .hourly_active
                    .get_or_insert_with(BTreeMap::new)
                    .entry(hour_key.clone())
                    .or_insert(0) += delta_sec;
            }
            bucket.ram_sum_bytes = bucket.ram_sum_bytes.saturating_add(item.ram_bytes);
            if item.ram_bytes > bucket.peak_ram_bytes {
                bucket.peak_ram_bytes = item.ram_bytes;
            }
            if item.has_cpu_delta {
                bucket.cpu_pct_sum += item.cpu_pct;
                let prev_cnt = bucket.cpu_sample_count.unwrap_or(bucket.sample_count);
                bucket.cpu_sample_count = Some(prev_cnt + 1);
            }
            bucket.gpu_pct_sum += item.gpu_pct;
            bucket.sample_count += 1;
            self.dirty = true;
        }

        self.live_map = next_live;
        self.flush_save(false);
    }

    pub fn get_snapshot(&mut self, range: UsageRange) -> UsageSnapshot {
        self.ensure_loaded();
        let now_local = Local::now();
        let today = format_date_key(now_local.date_naive());
        let cutoff = format_date_key(now_local.date_naive() - ChronoDuration::days(6));

        let mut items: Vec<AppUsageSummary> = Vec::new();

        for rec in self.records.values() {
            let mut active_seconds = 0u64;
            let mut running_seconds = 0u64;
            let mut ram_sum_bytes = 0u64;
            let mut peak_ram_bytes = 0u64;
            let mut cpu_pct_sum = 0.0f64;
            let mut cpu_sample_count = 0u64;
            let mut gpu_pct_sum = 0.0f64;
            let mut sample_count = 0u64;

            for (day_key, bucket) in &rec.daily {
                if range == UsageRange::Today && day_key != &today {
                    continue;
                }
                if range == UsageRange::SevenDays && day_key.as_str() < cutoff.as_str() {
                    continue;
                }
                active_seconds += bucket.active_seconds;
                running_seconds += bucket.running_seconds;
                ram_sum_bytes = ram_sum_bytes.saturating_add(bucket.ram_sum_bytes);
                if bucket.peak_ram_bytes > peak_ram_bytes {
                    peak_ram_bytes = bucket.peak_ram_bytes;
                }
                cpu_pct_sum += bucket.cpu_pct_sum;
                cpu_sample_count += bucket.cpu_sample_count.unwrap_or(bucket.sample_count);
                gpu_pct_sum += bucket.gpu_pct_sum;
                sample_count += bucket.sample_count;
            }

            let live = self.live_map.get(&rec.key);
            if sample_count == 0 && live.is_none() {
                continue;
            }

            let avg_ram_bytes = ram_sum_bytes
                .saturating_add(sample_count / 2)
                .checked_div(sample_count)
                .unwrap_or_else(|| live.map(|l| l.live_ram_bytes).unwrap_or(0));
            let avg_cpu_pct = if cpu_sample_count > 0 {
                ((cpu_pct_sum / cpu_sample_count as f64) * 10.0).round() / 10.0
            } else {
                live.map(|l| l.live_cpu_pct).unwrap_or(0.0)
            };
            let avg_gpu_pct = if sample_count > 0 {
                ((gpu_pct_sum / sample_count as f64) * 10.0).round() / 10.0
            } else {
                live.map(|l| l.live_gpu_pct).unwrap_or(0.0)
            };

            let live_ram = live.map(|l| l.live_ram_bytes).unwrap_or(0);
            items.push(AppUsageSummary {
                key: rec.key.clone(),
                display_name: rec.display_name.clone(),
                process_name: rec.process_name.clone(),
                executable_path: rec.executable_path.clone(),
                icon_path: (!rec.executable_path.is_empty()).then(|| rec.executable_path.clone()),
                category: rec.category,
                is_running_now: live.map(|l| l.is_running_now).unwrap_or(false),
                is_foreground_now: live.map(|l| l.is_foreground_now).unwrap_or(false),
                active_seconds,
                running_seconds,
                avg_ram_bytes,
                peak_ram_bytes: peak_ram_bytes.max(live_ram),
                live_ram_bytes: live_ram,
                avg_cpu_pct,
                live_cpu_pct: live.map(|l| l.live_cpu_pct).unwrap_or(0.0),
                avg_gpu_pct,
                live_gpu_pct: live.map(|l| l.live_gpu_pct).unwrap_or(0.0),
                storage_bytes: rec.storage_bytes,
                sample_count,
                last_seen_at: rec.last_seen_at.clone(),
            });
        }

        items.sort_by(|a, b| {
            b.active_seconds
                .cmp(&a.active_seconds)
                .then_with(|| b.running_seconds.cmp(&a.running_seconds))
                .then_with(|| b.avg_ram_bytes.cmp(&a.avg_ram_bytes))
        });

        let total_active_seconds = items.iter().map(|i| i.active_seconds).sum();
        let total_running_seconds = items.iter().map(|i| i.running_seconds).sum();
        let live_total_ram_bytes = items.iter().map(|i| i.live_ram_bytes).sum();
        let live_total_cpu_pct =
            ((items.iter().map(|i| i.live_cpu_pct).sum::<f64>()).min(100.0) * 10.0).round() / 10.0;
        let live_total_gpu_pct =
            ((items.iter().map(|i| i.live_gpu_pct).sum::<f64>()).min(100.0) * 10.0).round() / 10.0;
        let timeline = build_usage_timeline(&self.records, range, now_local);

        UsageSnapshot {
            range,
            items,
            timeline: Some(timeline),
            total_active_seconds,
            total_running_seconds,
            live_total_ram_bytes,
            live_total_cpu_pct,
            live_total_gpu_pct,
            last_sampled_at: self.last_sampled_at.clone(),
            tracking_active: self.running,
        }
    }

    pub fn reset(&mut self) {
        self.records.clear();
        self.live_map.clear();
        self.prev_pid_cpu_ms.clear();
        self.prev_sample_ts_ms = 0;
        self.last_sampled_at = None;
        self.dirty = true;
        self.flush_save(true);
    }

    /// Returns the earliest tracked date across all recorded usage buckets (as UTC epoch ms),
    /// allowing PC Health to avoid falsely marking apps "60+ days unused" before 60 days of tracking exist.
    pub fn earliest_tracked_ms(&mut self) -> Option<i64> {
        self.ensure_loaded();
        let mut earliest: Option<NaiveDate> = None;
        for rec in self.records.values() {
            for day_key in rec.daily.keys() {
                if let Ok(d) = NaiveDate::parse_from_str(day_key, "%Y-%m-%d") {
                    earliest = Some(match earliest {
                        Some(prev) if prev <= d => prev,
                        _ => d,
                    });
                }
            }
        }
        earliest.and_then(|d| d.and_hms_opt(0, 0, 0).map(|dt| dt.and_utc().timestamp_millis()))
    }

    pub fn now_unix_ms() -> u64 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0)
    }
}
