use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::OnceLock;

use regex::Regex;

use crate::categories::{CategorizeInput, categorize_app};
use crate::crypto::turkish_lowercase;
use crate::storage::now_iso;
use crate::types::{
    AppCategoryId, AppLaunchType, AppScanResult, AppScanStats, AppSource, AppUsageSummary,
    AutoLaunchState, InstalledApp, PersistedUserData, StartupImpact, StartupScope,
    SystemCriticalLevel, SystemCriticalReasonKey,
};

/// Raw discovered application record from Registry, Start Menu, UWP, Steam, Epic, or Riot.
#[derive(Debug, Clone)]
pub struct RawAppEntry {
    pub name: String,
    pub publisher: String,
    pub version: String,
    pub install_location: String,
    pub launch_target: String,
    pub launch_type: AppLaunchType,
    pub icon_path: String,
    pub size_bytes: Option<u64>,
    pub install_date: Option<String>,
    pub source: AppSource,
    pub platform_badge: Option<String>,
    pub uninstall_string: Option<String>,
    pub quiet_uninstall_string: Option<String>,
    pub steam_app_id: Option<String>,
}

/// Pure RFC 3174 SHA-1 returning the first 14 lowercase hex chars.
/// Matches Node.js `crypto.createHash('sha1').update(input).digest('hex').slice(0, 14)` bit-for-bit
/// so existing Electron `state.json` `categoryOverrides`, `favorites`, and `palettePinnedApps` IDs stay 100% compatible.
pub fn sha1_hex_14(input: &str) -> String {
    let bytes = input.as_bytes();
    let bit_len = (bytes.len() as u64) * 8;
    let mut padded = Vec::with_capacity((bytes.len() + 9).div_ceil(64) * 64);
    padded.extend_from_slice(bytes);
    padded.push(0x80);
    while (padded.len() % 64) != 56 {
        padded.push(0);
    }
    padded.extend_from_slice(&bit_len.to_be_bytes());

    let mut h0: u32 = 0x6745_2301;
    let mut h1: u32 = 0xEFCD_AB89;
    let mut h2: u32 = 0x98BA_DCFE;
    let mut h3: u32 = 0x1032_5476;
    let mut h4: u32 = 0xC3D2_E1F0;

    for chunk in padded.as_chunks::<64>().0 {
        let mut w = [0u32; 80];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([
                chunk[i * 4],
                chunk[i * 4 + 1],
                chunk[i * 4 + 2],
                chunk[i * 4 + 3],
            ]);
        }
        for i in 16..80 {
            w[i] = (w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]).rotate_left(1);
        }

        let (mut a, mut b, mut c, mut d, mut e) = (h0, h1, h2, h3, h4);
        for (i, &wi) in w.iter().enumerate() {
            let (f, k) = match i {
                0..=19 => ((b & c) | ((!b) & d), 0x5A82_7999u32),
                20..=39 => (b ^ c ^ d, 0x6ED9_EBA1u32),
                40..=59 => ((b & c) | (b & d) | (c & d), 0x8F1B_BCDC),
                _ => (b ^ c ^ d, 0xCA62_C1D6),
            };
            let temp = a
                .rotate_left(5)
                .wrapping_add(f)
                .wrapping_add(e)
                .wrapping_add(k)
                .wrapping_add(wi);
            e = d;
            d = c;
            c = b.rotate_left(30);
            b = a;
            a = temp;
        }

        h0 = h0.wrapping_add(a);
        h1 = h1.wrapping_add(b);
        h2 = h2.wrapping_add(c);
        h3 = h3.wrapping_add(d);
        h4 = h4.wrapping_add(e);
    }

    let full = format!("{h0:08x}{h1:08x}{h2:08x}{h3:08x}{h4:08x}");
    full[..14].to_string()
}

pub fn make_stable_app_id(normalized_key: &str) -> String {
    sha1_hex_14(normalized_key)
}

pub fn make_startup_id(scope: StartupScope, name: &str) -> String {
    sha1_hex_14(&format!("{}:{}", scope.as_str(), name.to_lowercase()))
}

pub fn normalize_app_name_key(name: &str) -> String {
    static PAREN_RX: OnceLock<Regex> = OnceLock::new();
    static ARCH_RX: OnceLock<Regex> = OnceLock::new();
    static VER_RX: OnceLock<Regex> = OnceLock::new();
    static NON_ALNUM_RX: OnceLock<Regex> = OnceLock::new();

    let paren = PAREN_RX.get_or_init(|| {
        Regex::new(r"(?i)\((x64|x86|64-bit|32-bit|user|machine|system|\d+|remove or repair)\)")
            .expect("valid paren rx")
    });
    let arch = ARCH_RX.get_or_init(|| {
        Regex::new(r"(?i)\b(x64|x86|64-bit|32-bit|64 bit|32 bit)\b").expect("valid arch rx")
    });
    let ver = VER_RX.get_or_init(|| {
        Regex::new(r"\b\d+(\.\d+){1,3}([-_]\d+)?\b").expect("valid ver rx")
    });
    let non_alnum = NON_ALNUM_RX.get_or_init(|| {
        Regex::new(r"(?i)[^a-z0-9ğüşıöç]+").expect("valid non-alnum rx")
    });

    let lower = name.to_lowercase();
    let s = paren.replace_all(&lower, "");
    let s = arch.replace_all(&s, "");
    let s = ver.replace_all(&s, "");
    let s = non_alnum.replace_all(&s, " ");
    s.trim().to_string()
}

pub fn clean_icon_path(raw: &str) -> String {
    static IDX_RX: OnceLock<Regex> = OnceLock::new();
    let rx = IDX_RX.get_or_init(|| Regex::new(r",\s*-?\d+$").expect("valid icon index rx"));

    let trimmed = raw.trim().trim_matches('"');
    if trimmed.is_empty() {
        return String::new();
    }
    rx.replace(trimmed, "")
        .trim()
        .trim_matches('"')
        .trim()
        .to_string()
}

pub fn parse_registry_install_date(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.len() != 8 || !trimmed.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let year: u32 = trimmed[0..4].parse().ok()?;
    let month: u32 = trimmed[4..6].parse().ok()?;
    let day: u32 = trimmed[6..8].parse().ok()?;
    if !(2000..=2100).contains(&year) || !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    Some(format!("{year:04}-{month:02}-{day:02}"))
}

pub fn is_noise_app_entry(name: &str) -> bool {
    let trimmed = name.trim();
    if trimmed.len() < 2 {
        return true;
    }
    static NOISE_PATTERNS: OnceLock<Vec<Regex>> = OnceLock::new();
    let patterns = NOISE_PATTERNS.get_or_init(|| {
        [
            r"(?i)^microsoft visual c\+\+ (\d{4}|v\d+)",
            r"(?i)^microsoft \.net (runtime|windows desktop runtime|asp\.net|host)",
            r"(?i)^microsoft windows desktop runtime",
            r"(?i)^microsoft odbc driver",
            r"(?i)^microsoft system clr types",
            r"(?i)^microsoft teams meeting add-in",
            r"(?i)^microsoft windows application compatibility",
            r"(?i)^epic online services$",
            r"(?i)^msi center sdk$",
            r"(?i)^msi nbfoundation service$",
            r"(?i)^windows sdk",
            r"(?i)^windows software development kit",
            r"(?i)^windows app cert kit",
            r"(?i)^universal crt",
            r"(?i)^vs_minshell",
            r"(?i)^vs_community",
            r"(?i)^vs_coreeditorfonts",
            r"(?i)^kits configuration",
            r"(?i)^clickonce",
            r"(?i)^application verifier",
            r"(?i)^debuggable package manager",
            r"(?i)^intel\(r\) (management engine|chipset|serial io|dynamic tuning)",
            r"(?i)^vulkan runtime",
            r"(?i)^directx",
            r"(?i)^(nvidia\s+)?physx system software",
            r"(?i)^openal$",
            r"(?i)^microsoft update health",
            r"(?i)^update for ",
            r"(?i)^security update",
            r"(?i)^hotfix",
            r"(?i)^kb\d{6,}",
            r"(?i)\buninstall\b",
            r"(?i)\(remove or repair\)",
            r"(?i)\bkaldır\b",
            r"(?i)\bkılavuzu$",
            r"(?i)^telemetry log for ",
            r"(?i)^about java$",
            r"(?i)^configure java$",
            r"(?i)^check for updates$",
            r"(?i)^reload configuration$",
            r"(?i)^report a problem with ",
            r"(?i)^başlarken$",
            r"(?i)^yardım alın$",
            r"(?i)^tıklayarak yap$",
            r"(?i)\bcomponents$",
            r"(?i)^readme\b",
            r"(?i)^release notes",
            r"(?i)^documentation$",
            r"(?i)^license$",
            r"(?i)^help$",
            r"(?i)^steamworks common redistributables",
            r"(?i)^microsoft edge webview2",
            r"(?i)^microsoft gameinput",
            r"(?i)^windows driver package",
            r"(?i)^office \d+ click-to-run",
            r"(?i)^microsoft onedrive.*setup",
            r"(?i)^python \d+\.\d+(\.\d+)?\s+(core|dev|doc|executables|pip|standard|tcltk|test|utility|launcher|add to path|module docs)",
        ]
        .iter()
        .map(|p| Regex::new(p).expect("valid noise regex"))
        .collect()
    });
    patterns.iter().any(|rx| rx.is_match(trimmed))
}

pub fn classify_system_criticality(
    name: &str,
    publisher: &str,
) -> (SystemCriticalLevel, Option<SystemCriticalReasonKey>) {
    static DRIVER_RX: OnceLock<Vec<Regex>> = OnceLock::new();
    static WIN_RX: OnceLock<Vec<Regex>> = OnceLock::new();
    static SEC_RX: OnceLock<Vec<Regex>> = OnceLock::new();
    static RUNTIME_RX: OnceLock<Vec<Regex>> = OnceLock::new();
    static OEM_RX: OnceLock<Vec<Regex>> = OnceLock::new();
    static VSCODE_RX: OnceLock<Regex> = OnceLock::new();

    let name = name.trim();
    let publisher = publisher.trim();

    let driver = DRIVER_RX.get_or_init(|| {
        [
            r"(?i)\bnvidia\b.*(driver|graphics|physx|audio|app|geforce|broadcast)",
            r"(?i)\bamd\b.*(software|adrenalin|chipset|driver|radeon)",
            r"(?i)\bintel\b.*(graphics|grafik|driver|chipset|wifi|wi-fi|bluetooth|network|proset|audio)",
            r"(?i)\brealtek\b",
            r"(?i)\bbluetooth\b.*\bdriver\b",
            r"(?i)\baudio\b.*\b(driver|processing|console)\b",
            r"(?i)\bdts audio\b",
            r"(?i)\bchipset\b",
            r"(?i)\bvulkan\b",
            r"(?i)\bdirectx\b",
        ]
        .iter()
        .map(|p| Regex::new(p).expect("valid rx"))
        .collect()
    });
    if driver.iter().any(|r| r.is_match(name)) {
        return (
            SystemCriticalLevel::Critical,
            Some(SystemCriticalReasonKey::DriverHardware),
        );
    }

    let win = WIN_RX.get_or_init(|| {
        [
            r"(?i)^windows (security|güvenliği|defender|terminal|backup|yedekleme)",
            r"(?i)^microsoft store$",
            r"(?i)^microsoft edge$",
            r"(?i)^settings$|^ayarlar$",
            r"(?i)^file explorer$|^dosya gezgini$",
            r"(?i)^task manager$|^görev yöneticisi$",
            r"(?i)^control panel$|^denetim masası$",
            r"(?i)^powershell",
            r"(?i)^command prompt$",
            r"(?i)^registry editor$",
            r"(?i)^system (information|configuration)$",
            r"(?i)^device manager$",
            r"(?i)^disk cleanup$",
            r"(?i)^event viewer$",
            r"(?i)^task scheduler$",
            r"(?i)^services$",
            r"(?i)^resource monitor$|^performance monitor$",
            r"(?i)\bwindows defender\b",
            r"(?i)\b\.net\b.*\b(sdk|runtime)\b",
            r"(?i)\bvisual c\+\+\b",
        ]
        .iter()
        .map(|p| Regex::new(p).expect("valid rx"))
        .collect()
    });
    if win.iter().any(|r| r.is_match(name)) {
        return (
            SystemCriticalLevel::Critical,
            Some(SystemCriticalReasonKey::WindowsCore),
        );
    }

    let sec = SEC_RX.get_or_init(|| {
        [
            r"(?i)\bkaspersky\b",
            r"(?i)\bbitdefender\b",
            r"(?i)\beset\b",
            r"(?i)\bmalwarebytes\b",
            r"(?i)\bavast\b",
            r"(?i)\bnorton\b",
            r"(?i)\bmcafee\b",
            r"(?i)\bveracrypt\b",
            r"(?i)\b1password\b",
            r"(?i)\bbitwarden\b",
            r"(?i)\bkeepass\b",
            r"(?i)\btailscale\b",
            r"(?i)\bwireguard\b",
            r"(?i)\bopenvpn\b",
        ]
        .iter()
        .map(|p| Regex::new(p).expect("valid rx"))
        .collect()
    });
    if sec.iter().any(|r| r.is_match(name)) {
        return (
            SystemCriticalLevel::Critical,
            Some(SystemCriticalReasonKey::SecurityAv),
        );
    }

    let rt = RUNTIME_RX.get_or_init(|| {
        [
            r"(?i)\bgit\b",
            r"(?i)\bnode\.?js\b",
            r"(?i)\bpython\b",
            r"(?i)\bjava\b",
            r"(?i)\bopenjdk\b",
            r"(?i)\bdocker\b",
            r"(?i)\bwsl\b",
            r"(?i)\bmysql\b",
            r"(?i)\bpostgresql\b",
            r"(?i)\bsql server\b",
            r"(?i)\bonedrive\b",
            r"(?i)\bgoogle drive\b",
            r"(?i)\bdropbox\b",
            r"(?i)\bpowertoys\b",
            r"(?i)\b7-zip\b",
            r"(?i)\bwinrar\b",
        ]
        .iter()
        .map(|p| Regex::new(p).expect("valid rx"))
        .collect()
    });
    if rt.iter().any(|r| r.is_match(name)) {
        return (
            SystemCriticalLevel::Warning,
            Some(SystemCriticalReasonKey::RuntimeDev),
        );
    }

    let oem = OEM_RX.get_or_init(|| {
        [
            r"(?i)microsoft corporation",
            r"(?i)^msi\b",
            r"(?i)\basus\b",
            r"(?i)\bdell\b",
            r"(?i)\bhp inc",
            r"(?i)\blenovo\b",
            r"(?i)\bacer\b",
            r"(?i)\blogitech\b",
            r"(?i)\brazer\b",
            r"(?i)\bcorsair\b",
            r"(?i)\bsteelseries\b",
        ]
        .iter()
        .map(|p| Regex::new(p).expect("valid rx"))
        .collect()
    });
    let vscode =
        VSCODE_RX.get_or_init(|| Regex::new(r"(?i)visual studio code|cursor").expect("valid rx"));
    if oem.iter().any(|r| r.is_match(publisher)) {
        if vscode.is_match(name) {
            return (SystemCriticalLevel::None, None);
        }
        return (
            SystemCriticalLevel::Warning,
            Some(SystemCriticalReasonKey::OemVendor),
        );
    }

    (SystemCriticalLevel::None, None)
}

/// Exact parity with `shared/appHelpers.ts::isSystemComponentApp`.
pub fn is_system_component_app(app: &InstalledApp) -> bool {
    if app.system_critical_level == SystemCriticalLevel::Critical
        && app.system_critical_reason_key == Some(SystemCriticalReasonKey::WindowsCore)
    {
        return true;
    }

    static EXACT_NAMES: OnceLock<HashSet<&'static str>> = OnceLock::new();
    let exact = EXACT_NAMES.get_or_init(|| {
        [
            "administrative tools",
            "windows administrative tools",
            "windows tools",
            "yönetimsel araçlar",
            "windows yönetimsel araçları",
            "windows araçları",
            "character map",
            "karakter eşlem",
            "settings",
            "ayarlar",
            "control panel",
            "denetim masası",
            "command prompt",
            "komut istemi",
            "windows powershell",
            "windows powershell ise",
            "powershell",
            "registry editor",
            "kayıt defteri düzenleyicisi",
            "task manager",
            "görev yöneticisi",
            "device manager",
            "aygıt yöneticisi",
            "computer management",
            "bilgisayar yönetimi",
            "component services",
            "bileşen hizmetleri",
            "event viewer",
            "olay görüntüleyicisi",
            "services",
            "hizmetler",
            "system configuration",
            "sistem yapılandırması",
            "system information",
            "sistem bilgisi",
            "resource monitor",
            "kaynak izleyicisi",
            "performance monitor",
            "performans izleyicisi",
            "task scheduler",
            "görev zamanlayıcı",
            "disk cleanup",
            "disk temizleme",
            "defragment and optimize drives",
            "sürücüleri birleştir ve iyileştir",
            "windows memory diagnostic",
            "windows bellek tanılama",
            "windows defender firewall with advanced security",
            "windows defender firewall",
            "windows security",
            "windows güvenliği",
            "windows backup",
            "windows yedekleme",
            "recovery drive",
            "kurtarma sürücüsü",
            "print management",
            "yazdırma yönetimi",
            "local security policy",
            "yerel güvenlik ilkesi",
            "iscsi initiator",
            "iscsi başlatıcısı",
            "steps recorder",
            "adım kaydedicisi",
            "remote desktop connection",
            "uzak masaüstü bağlantısı",
            "file explorer",
            "dosya gezgini",
            "run",
            "çalıştır",
            "magnifier",
            "büyüteç",
            "narrator",
            "ekran okuyucusu",
            "on-screen keyboard",
            "ekran klavyesi",
            "live captions",
            "canlı açıklamalı alt yazılar",
            "voice access",
            "sesli erişim",
            "quick assist",
            "hızlı yardım",
            "windows fax and scan",
            "windows faks ve tarama",
            "windows media player legacy",
            "sync center",
            "eşitleme merkezi",
            "hyper-v manager",
            "hyper-v quick create",
            "odbc data sources (32-bit)",
            "odbc data sources (64-bit)",
            "odbc veri kaynakları (32 bit)",
            "odbc veri kaynakları (64 bit)",
            "dfrgui",
            "recoverydrive",
            "livecaptions",
            "magnify",
            "voiceaccess",
            "memory diagnostics tool",
            "security configuration management",
            "wsl",
            "wsl settings",
            "xbox service",
            "game bar",
            "mixed reality portal",
            "başlarken",
            "get started",
            "yardım alın",
            "get help",
            "tıklayarak yap",
            "click to do",
            "tips",
            "ipuçları",
            "telemetry log for office",
            "office language preferences",
            "python launcher",
            "gpuview",
        ]
        .into_iter()
        .collect()
    });

    let lower_name = app.name.trim().to_lowercase();
    if exact.contains(lower_name.as_str()) {
        return true;
    }

    static SYS_PATTERNS: OnceLock<Vec<Regex>> = OnceLock::new();
    let sys_pats = SYS_PATTERNS.get_or_init(|| {
        [
            r"(?i)^windows (administrative|powershell|defender|security|memory diagnostic|tools|backup|fax|system|speech|performance|app cert|software development kit|sdk\b)",
            r"(?i)^(odbc data sources|odbc veri kaynakları)",
            r"(?i)^(x64|x86)(_x64|_x86)? (native|cross) tools command prompt",
            r"(?i)^developer (command prompt|powershell) for vs",
            r"(?i)^(application verifier|debuggable package manager)\b",
            r"(?i)^microsoft \.net (sdk|runtime|windows desktop runtime|asp\.net|host|targeting pack)",
            r"(?i)^microsoft visual c\+\+",
            r"(?i)^microsoft (sql server .* localdb|web deploy|odbc driver|system clr types|update health|gameinput|edge webview2|visual studio installer|windows application compatibility)",
            r"(?i)^(visual studio (installer|build tools|derleme araçları)|iis \d+(\.\d+)? express)",
            r"(?i)^nvidia (graphics driver|hd audio driver|usbc driver|physx|frameview sdk)",
            r"(?i)^(realtek|intel|amd|qualcomm|broadcom|killer|synaptics|elan|dts)\b.*(driver|audio processing|audio console|chipset|management engine|serial io|dynamic tuning|wifi|wi-fi|bluetooth|proset|grafikleri kontrol merkezi|graphics command center)",
            r"(?i)^(denuvo anti-cheat|punkbuster services|easy anti-cheat|battleye|riot vanguard)\b",
            r"(?i)^(install additional tools for node\.js|node\.js command prompt)$",
            r"(?i)^update for .*windows",
            r"(?i)\b(administrative tools|yönetimsel araçlar|character map|karakter eşlem|registry editor|kayıt defteri)\b",
            r"(?i)\b(redistributable|runtime package|driver package)\b",
            r"(?i)^microsoft\.windows\.(immersivecontrolpanel|sechealthui|shellexperiencehost)",
        ]
        .iter()
        .map(|p| Regex::new(p).expect("valid rx"))
        .collect()
    });
    if sys_pats.iter().any(|rx| rx.is_match(&lower_name)) {
        return true;
    }

    let target = app.launch_target.trim();
    let install_loc = app.install_location.as_deref().unwrap_or("").trim();

    if app.launch_type == AppLaunchType::Uwp && !target.is_empty() {
        static UWP_SYS: OnceLock<Vec<Regex>> = OnceLock::new();
        let uwp_pats = UWP_SYS.get_or_init(|| {
            [
                r"(?i)^windows\.immersivecontrolpanel_",
                r"(?i)^microsoftwindows\.client\.(cbs|coreai|webexperience)_",
                r"(?i)^microsoft\.sechealthui_",
                r"(?i)^microsoft\.gethelp_",
                r"(?i)^microsoft\.getstarted_",
                r"(?i)^microsoft\.windowsfeedbackhub_",
                r"(?i)^microsoft\.xboxgamingoverlay_",
                r"(?i)^microsoft\.mixedreality\.portal_",
                r"(?i)^microsoft\.desktopappinstaller_",
                r"(?i)^microsoft\.storepurchaseapp_",
                r"(?i)^microsoft\.services\.store\.",
                r"(?i)^microsoft\.(heif|hevc|vp9|av1|raw|webp|mpeg2|webmedia|dolby).*extension",
                r"(?i)^realteksemiconductorcorp\.realtekaudiocontrol_",
                r"(?i)^dtsinc\.dtsaudioprocessing_",
                r"(?i)^appup\.intelgraphicsexperience_",
                r"(?i)^appup\.intelarcsoftware_",
            ]
            .iter()
            .map(|p| Regex::new(p).expect("valid rx"))
            .collect()
        });
        if uwp_pats.iter().any(|rx| rx.is_match(target)) {
            return true;
        }
    }

    static WIN_BIN_RX: OnceLock<Regex> = OnceLock::new();
    static STARTMENU_SYS_RX: OnceLock<Regex> = OnceLock::new();
    static WIN_TOOLS_EXE_RX: OnceLock<Regex> = OnceLock::new();

    let win_bin = WIN_BIN_RX.get_or_init(|| {
        Regex::new(r"(?i)^[a-z]:\\windows\\(system32|syswow64|winsxs|immersivecontrolpanel|systemapps)(\\|$)")
            .expect("valid rx")
    });
    let sm_sys = STARTMENU_SYS_RX.get_or_init(|| {
        Regex::new(r"(?i)\\start menu\\programs\\(windows system|windows administrative tools|administrative tools|windows accessories|accessories|windows ease of access|accessibility|system tools|windows powershell|windows kits|windows sistemi|windows yönetimsel araçları|yönetimsel araçlar|windows donatıları|donatılar|windows erişim kolaylığı|sistem araçları)\\|\\start menu\\programs\\visual studio[^\\]*\\visual studio tools\\")
            .expect("valid rx")
    });
    let win_exe = WIN_TOOLS_EXE_RX.get_or_init(|| {
        Regex::new(r"(?i)\\windows\\(explorer|regedit|notepad|hh|winhlp32)\.exe$")
            .expect("valid rx")
    });

    let target_lower = target.to_ascii_lowercase();
    target_lower.starts_with("ms-settings:")
        || target_lower.ends_with(".msc")
        || win_bin.is_match(target)
        || win_bin.is_match(install_loc)
        || sm_sys.is_match(target)
        || win_exe.is_match(target)
        || format!("{target} {install_loc}")
            .to_ascii_lowercase()
            .contains("windows.immersivecontrolpanel")
}

fn normalize_usage_token(value: &str) -> String {
    static EXT_RX: OnceLock<Regex> = OnceLock::new();
    static PAREN_RX: OnceLock<Regex> = OnceLock::new();
    static VER_RX: OnceLock<Regex> = OnceLock::new();
    static NON_ALNUM_RX: OnceLock<Regex> = OnceLock::new();

    let lower = turkish_lowercase(value).replace('ı', "i");
    let s = EXT_RX
        .get_or_init(|| Regex::new(r"(?i)\.(exe|lnk|cmd|bat|msc)$").expect("rx"))
        .replace_all(&lower, "");
    let s = PAREN_RX
        .get_or_init(|| {
            Regex::new(r"(?i)\((x64|x86|64-bit|32-bit|user|machine|system)\)").expect("rx")
        })
        .replace_all(&s, "");
    let s = VER_RX
        .get_or_init(|| Regex::new(r"\b\d+(\.\d+){1,3}([-_]\d+)?\b").expect("rx"))
        .replace_all(&s, "");
    NON_ALNUM_RX
        .get_or_init(|| Regex::new(r"(?i)[^a-z0-9ğüşöç]+").expect("rx"))
        .replace_all(&s, "")
        .trim()
        .to_string()
}

fn normalize_core_app_token(value: &str) -> String {
    static EDITION_RX: OnceLock<Regex> = OnceLock::new();
    static YEAR_RX: OnceLock<Regex> = OnceLock::new();
    let lower = turkish_lowercase(value).replace('ı', "i");
    let no_year = YEAR_RX
        .get_or_init(|| Regex::new(r"\b20[1-3]\d\b").expect("rx"))
        .replace_all(&lower, " ");
    let stripped = EDITION_RX
        .get_or_init(|| {
            Regex::new(
                r"(?i)\b(desktop|client|launcher|browser|edition|professional|plus|community|enterprise|ultimate|pro|user|setup|update|app|microsoft|adobe|jetbrains|google|mozilla)\b",
            )
            .expect("rx")
        })
        .replace_all(&no_year, " ");
    normalize_usage_token(&stripped)
}

fn normalize_win_path_lower(raw: &str) -> String {
    let cleaned = clean_icon_path(raw);
    cleaned
        .trim()
        .trim_matches('"')
        .replace('/', "\\")
        .to_lowercase()
}

fn is_specific_install_dir(norm_dir: &str) -> bool {
    if norm_dir.len() < 6 {
        return false;
    }
    let clean = norm_dir.trim_end_matches('\\');
    if matches!(
        clean,
        "c:\\windows"
            | "c:\\windows\\system32"
            | "c:\\windows\\syswow64"
            | "c:\\program files"
            | "c:\\program files (x86)"
            | "c:\\programdata"
    ) {
        return false;
    }
    clean.split('\\').filter(|s| !s.is_empty()).count() >= 3
}

fn extract_path_basename(raw: &str) -> &str {
    let cleaned = raw.trim().trim_matches('"');
    cleaned.rsplit(['\\', '/']).next().unwrap_or("")
}

fn extract_parent_dir_prefix(norm_exe_path: &str) -> Option<String> {
    if !norm_exe_path.ends_with(".exe") {
        return None;
    }
    let (parent, _) = norm_exe_path.rsplit_once('\\')?;
    let clean = parent.trim_end_matches('\\');
    if is_specific_install_dir(clean) {
        Some(format!("{clean}\\"))
    } else {
        None
    }
}

fn collect_app_install_prefixes(app: &InstalledApp) -> Vec<String> {
    let mut prefixes = Vec::new();
    if let Some(loc) = app.install_location.as_deref() {
        let norm = normalize_win_path_lower(loc);
        let clean = norm.trim_end_matches('\\');
        if is_specific_install_dir(clean) {
            prefixes.push(format!("{clean}\\"));
        }
    }
    let launch_norm = normalize_win_path_lower(&app.launch_target);
    if let Some(p) = extract_parent_dir_prefix(&launch_norm) {
        if !prefixes.contains(&p) {
            prefixes.push(p);
        }
    }
    if let Some(icon) = app.icon_path.as_deref() {
        let icon_norm = normalize_win_path_lower(icon);
        if let Some(p) = extract_parent_dir_prefix(&icon_norm) {
            if !prefixes.contains(&p) {
                prefixes.push(p);
            }
        }
    }
    prefixes
}

/// Checks whether an `InstalledApp` matches any currently running `(proc_stem_lower, full_exe_path_lower)`
/// so actively running apps (including tray/background/UWP/child-launcher apps) are never flagged unused.
pub fn is_app_running_in_processes(app: &InstalledApp, running: &[(String, String)]) -> bool {
    if running.is_empty() {
        return false;
    }
    let app_name_tok = normalize_usage_token(&app.name);
    let app_core_tok = normalize_core_app_token(&app.name);
    let app_launch_norm = normalize_win_path_lower(&app.launch_target);
    let app_icon_norm = app
        .icon_path
        .as_deref()
        .map(normalize_win_path_lower)
        .unwrap_or_default();
    let app_launch_base = normalize_usage_token(extract_path_basename(&app_launch_norm));
    let app_icon_base = normalize_usage_token(extract_path_basename(&app_icon_norm));
    let prefixes = collect_app_install_prefixes(app);

    for (stem, exe_path) in running {
        if !app_launch_norm.is_empty() && !exe_path.is_empty() && app_launch_norm == *exe_path {
            return true;
        }
        if !app_icon_norm.is_empty()
            && app_icon_norm.ends_with(".exe")
            && !exe_path.is_empty()
            && app_icon_norm == *exe_path
        {
            return true;
        }
        if !exe_path.is_empty() && prefixes.iter().any(|p| exe_path.starts_with(p)) {
            return true;
        }
        let proc_tok = normalize_usage_token(stem);
        if proc_tok.len() >= 3
            && ((!app_launch_base.is_empty() && app_launch_base == proc_tok)
                || (!app_icon_base.is_empty() && app_icon_base == proc_tok)
                || (!app_name_tok.is_empty() && app_name_tok == proc_tok)
                || (app_core_tok.len() >= 4 && app_core_tok == proc_tok))
        {
            return true;
        }
        if !exe_path.is_empty() && app_core_tok.len() >= 5 {
            let folder_match = exe_path
                .split('\\')
                .any(|seg| normalize_usage_token(seg) == app_core_tok);
            if folder_match {
                return true;
            }
        }
    }
    false
}

/// Finds the most-recent launch timestamp (Unix ms) in Windows Explorer's `UserAssist` map
/// matching this `InstalledApp` by exact path, install directory, basename, or app name.
pub fn match_app_to_user_assist(
    app: &InstalledApp,
    user_assist: &HashMap<String, i64>,
) -> Option<i64> {
    if user_assist.is_empty() {
        return None;
    }
    let app_name_tok = normalize_usage_token(&app.name);
    let app_core_tok = normalize_core_app_token(&app.name);
    let app_launch_norm = normalize_win_path_lower(&app.launch_target);
    let app_icon_norm = app
        .icon_path
        .as_deref()
        .map(normalize_win_path_lower)
        .unwrap_or_default();
    let app_launch_base = normalize_usage_token(extract_path_basename(&app_launch_norm));
    let app_icon_base = normalize_usage_token(extract_path_basename(&app_icon_norm));
    let prefixes = collect_app_install_prefixes(app);

    let mut best_ts: Option<i64> = None;

    for (ua_path, &ts_ms) in user_assist {
        let ua_norm = ua_path.replace('/', "\\");
        let ua_base = normalize_usage_token(extract_path_basename(&ua_norm));

        let matched = (!app_launch_norm.is_empty() && ua_norm == app_launch_norm)
            || (!app_icon_norm.is_empty()
                && app_icon_norm.ends_with(".exe")
                && ua_norm == app_icon_norm)
            || prefixes.iter().any(|p| ua_norm.starts_with(p))
            || (!app_launch_base.is_empty()
                && app_launch_base.len() >= 3
                && ua_base == app_launch_base)
            || (!app_icon_base.is_empty()
                && app_icon_base.len() >= 3
                && ua_base == app_icon_base)
            || (!app_name_tok.is_empty()
                && app_name_tok.len() >= 4
                && ua_base == app_name_tok)
            || (app_core_tok.len() >= 5
                && !ua_base.is_empty()
                && (ua_base == app_core_tok
                    || (ua_base.len() >= 5
                        && (ua_base.contains(&app_core_tok) || app_core_tok.contains(&ua_base)))));

        if matched {
            best_ts = Some(match best_ts {
                Some(prev) => prev.max(ts_ms),
                None => ts_ms,
            });
        }
    }

    best_ts
}

/// Exact parity with `shared/appHelpers.ts::matchAppToUsage`.
pub fn match_app_to_usage<'a>(
    app: &InstalledApp,
    usage_items: &'a [AppUsageSummary],
) -> Option<&'a AppUsageSummary> {
    if usage_items.is_empty() {
        return None;
    }

    let app_name_tok = normalize_usage_token(&app.name);
    let app_core_tok = normalize_core_app_token(&app.name);
    let app_launch_norm = normalize_win_path_lower(&app.launch_target);
    let app_icon_norm = app
        .icon_path
        .as_deref()
        .map(normalize_win_path_lower)
        .unwrap_or_default();
    let app_base_tok = normalize_usage_token(extract_path_basename(&app_launch_norm));
    let app_icon_base_tok = normalize_usage_token(extract_path_basename(&app_icon_norm));
    let install_prefixes = collect_app_install_prefixes(app);

    let mut best: Option<&AppUsageSummary> = None;
    let mut best_score = 0u32;

    let is_better_tie = |cand: &AppUsageSummary, curr: &AppUsageSummary| -> bool {
        if cand.is_running_now != curr.is_running_now {
            return cand.is_running_now;
        }
        let cand_ts = chrono::DateTime::parse_from_rfc3339(&cand.last_seen_at)
            .ok()
            .map(|d| d.timestamp_millis());
        let curr_ts = chrono::DateTime::parse_from_rfc3339(&curr.last_seen_at)
            .ok()
            .map(|d| d.timestamp_millis());
        if let (Some(ct), Some(ut)) = (cand_ts, curr_ts) {
            if ct != ut {
                return ct > ut;
            }
        }
        cand.active_seconds > curr.active_seconds
    };

    for item in usage_items {
        let mut score = 0u32;
        let item_name_tok = normalize_usage_token(&item.display_name);
        let item_core_tok = normalize_core_app_token(&item.display_name);
        let item_key_tok = normalize_usage_token(&item.key);
        let item_proc_tok = normalize_usage_token(&item.process_name);
        let item_exe_norm = normalize_win_path_lower(&item.executable_path);
        let item_exe_base_tok = normalize_usage_token(extract_path_basename(&item_exe_norm));

        if (!app_launch_norm.is_empty() && !item_exe_norm.is_empty() && app_launch_norm == item_exe_norm)
            || (!app_icon_norm.is_empty()
                && app_icon_norm.ends_with(".exe")
                && !item_exe_norm.is_empty()
                && app_icon_norm == item_exe_norm)
        {
            score = 110;
        } else if !item_exe_norm.is_empty()
            && install_prefixes.iter().any(|p| item_exe_norm.starts_with(p))
        {
            score = 100;
        } else if (app_base_tok.len() >= 3
            && ((!item_proc_tok.is_empty() && app_base_tok == item_proc_tok)
                || (!item_exe_base_tok.is_empty() && app_base_tok == item_exe_base_tok)))
            || (app_icon_base_tok.len() >= 3
                && ((!item_proc_tok.is_empty() && app_icon_base_tok == item_proc_tok)
                    || (!item_exe_base_tok.is_empty() && app_icon_base_tok == item_exe_base_tok)))
        {
            score = 92;
        } else if !app_name_tok.is_empty()
            && ((!item_name_tok.is_empty() && app_name_tok == item_name_tok)
                || (!item_key_tok.is_empty() && app_name_tok == item_key_tok))
        {
            score = 86;
        } else if app_name_tok.len() >= 3 && !item_proc_tok.is_empty() && app_name_tok == item_proc_tok {
            score = 82;
        } else if app_core_tok.len() >= 4
            && ((!item_core_tok.is_empty() && app_core_tok == item_core_tok)
                || (!item_proc_tok.is_empty() && app_core_tok == item_proc_tok)
                || (!item_key_tok.is_empty() && app_core_tok == item_key_tok))
        {
            score = 78;
        } else if !item_exe_norm.is_empty()
            && app_core_tok.len() >= 5
            && item_exe_norm
                .split('\\')
                .any(|seg| normalize_usage_token(seg) == app_core_tok)
        {
            score = 74;
        } else if app_name_tok.len() >= 5
            && item_name_tok.len() >= 5
            && (app_name_tok.contains(&item_name_tok) || item_name_tok.contains(&app_name_tok))
        {
            score = 65;
        } else if app_core_tok.len() >= 5
            && item_core_tok.len() >= 5
            && (app_core_tok.contains(&item_core_tok) || item_core_tok.contains(&app_core_tok))
        {
            score = 60;
        }

        if score > best_score {
            best_score = score;
            best = Some(item);
        } else if score > 0 && score == best_score {
            if let Some(curr) = best {
                if is_better_tie(item, curr) {
                    best = Some(item);
                }
            }
        }
    }

    best
}

fn launch_priority(launch_type: AppLaunchType, target: &str) -> u8 {
    if target.is_empty() {
        return 0;
    }
    match launch_type {
        AppLaunchType::Uri => 5,
        AppLaunchType::Lnk => 4,
        AppLaunchType::Exe if target.to_ascii_lowercase().ends_with(".exe") => 3,
        AppLaunchType::Uwp => 2,
        AppLaunchType::Exe => 1,
    }
}

/// Deduplicates, categorizes, annotates criticality, and merges raw discovered apps
/// across Steam, Epic, Riot, Registry, Start Menu, and UWP into `AppScanResult`.
pub fn merge_raw_apps(
    raw_entries: Vec<RawAppEntry>,
    user_data: &PersistedUserData,
    duration_ms: u64,
) -> AppScanResult {
    let mut merged: HashMap<String, InstalledApp> = HashMap::new();
    let favorites_set: HashSet<&str> = user_data.favorites.iter().map(String::as_str).collect();

    for raw in raw_entries {
        if is_noise_app_entry(&raw.name) {
            continue;
        }
        let key = normalize_app_name_key(&raw.name);
        if key.is_empty() {
            continue;
        }
        let id = make_stable_app_id(&key);

        if let Some(existing) = merged.get_mut(&id) {
            if !existing.sources.contains(&raw.source) {
                existing.sources.push(raw.source);
            }
            if (existing.publisher.is_empty() || existing.publisher == "Bilinmeyen Yayıncı")
                && !raw.publisher.is_empty()
            {
                existing.publisher = raw.publisher.clone();
            }
            if existing.version.is_empty() && !raw.version.is_empty() {
                existing.version = raw.version.clone();
            }
            if existing.install_location.is_none() && !raw.install_location.is_empty() {
                existing.install_location = Some(raw.install_location.clone());
            }
            if existing.size_bytes.is_none() && raw.size_bytes.is_some() {
                existing.size_bytes = raw.size_bytes;
            }
            if existing.install_date.is_none() && raw.install_date.is_some() {
                existing.install_date = raw.install_date.clone();
            }
            if existing.platform_badge.is_none() && raw.platform_badge.is_some() {
                existing.platform_badge = raw.platform_badge.clone();
            }
            if existing.uninstall_string.is_none() && raw.uninstall_string.is_some() {
                existing.uninstall_string = raw.uninstall_string.clone();
            }
            if existing.quiet_uninstall_string.is_none() && raw.quiet_uninstall_string.is_some() {
                existing.quiet_uninstall_string = raw.quiet_uninstall_string.clone();
            }
            if existing.steam_app_id.is_none() && raw.steam_app_id.is_some() {
                existing.steam_app_id = raw.steam_app_id.clone();
            }

            if launch_priority(raw.launch_type, &raw.launch_target)
                > launch_priority(existing.launch_type, &existing.launch_target)
            {
                existing.launch_target = raw.launch_target.clone();
                existing.launch_type = raw.launch_type;
            }

            let (crit_level, crit_reason) =
                classify_system_criticality(&existing.name, &existing.publisher);
            existing.system_critical_level = crit_level;
            existing.system_critical_reason_key = crit_reason;

            if existing.icon_path.is_none() {
                if !raw.icon_path.is_empty() {
                    existing.icon_path = Some(raw.icon_path.clone());
                } else if raw.launch_type == AppLaunchType::Lnk
                    || raw.launch_target.to_ascii_lowercase().ends_with(".exe")
                {
                    existing.icon_path = Some(raw.launch_target.clone());
                }
            }

            let re_auto = categorize_app(&CategorizeInput {
                name: existing.name.clone(),
                publisher: Some(existing.publisher.clone()),
                install_location: existing.install_location.clone(),
                launch_target: Some(existing.launch_target.clone()),
                sources: existing.sources.clone(),
            });
            existing.category_auto = re_auto.category;
            if !existing.category_overridden {
                existing.category = re_auto.category;
            }
            existing.is_game = existing.category == AppCategoryId::Games;
        } else {
            let sources = vec![raw.source];
            let auto = categorize_app(&CategorizeInput {
                name: raw.name.clone(),
                publisher: Some(raw.publisher.clone()),
                install_location: Some(raw.install_location.clone()),
                launch_target: Some(raw.launch_target.clone()),
                sources: sources.clone(),
            });
            let override_cat = user_data.category_overrides.get(&id).copied();
            let final_cat = override_cat.unwrap_or(auto.category);
            let (crit_level, crit_reason) =
                classify_system_criticality(&raw.name, &raw.publisher);

            let icon_path = if !raw.icon_path.is_empty() {
                Some(raw.icon_path.clone())
            } else if raw.launch_type == AppLaunchType::Lnk
                || raw.launch_target.to_ascii_lowercase().ends_with(".exe")
            {
                Some(raw.launch_target.clone())
            } else {
                None
            };

            merged.insert(
                id.clone(),
                InstalledApp {
                    id: id.clone(),
                    name: raw.name.trim().to_string(),
                    publisher: if raw.publisher.trim().is_empty() {
                        "Bilinmeyen Yayıncı".to_string()
                    } else {
                        raw.publisher.trim().to_string()
                    },
                    version: raw.version.trim().to_string(),
                    category: final_cat,
                    category_auto: auto.category,
                    category_overridden: override_cat.is_some(),
                    sources,
                    launch_target: raw.launch_target,
                    launch_type: raw.launch_type,
                    install_location: (!raw.install_location.trim().is_empty())
                        .then(|| raw.install_location.trim().to_string()),
                    icon_path,
                    icon_data_url: None,
                    size_bytes: raw.size_bytes,
                    install_date: raw.install_date,
                    is_game: final_cat == AppCategoryId::Games,
                    is_favorite: Some(favorites_set.contains(id.as_str())),
                    platform_badge: raw.platform_badge,
                    uninstall_string: raw.uninstall_string,
                    quiet_uninstall_string: raw.quiet_uninstall_string,
                    steam_app_id: raw.steam_app_id,
                    system_critical_level: crit_level,
                    system_critical_reason_key: crit_reason,
                },
            );
        }
    }

    let mut apps: Vec<InstalledApp> = merged
        .into_values()
        .filter(|a| {
            !a.launch_target.is_empty()
                || a.install_location.is_some()
                || a.sources.contains(&AppSource::Registry)
        })
        .collect();
    apps.sort_by(|a, b| {
        turkish_lowercase(&a.name).cmp(&turkish_lowercase(&b.name))
    });

    let mut by_category: BTreeMap<AppCategoryId, usize> = BTreeMap::new();
    for cat in [
        AppCategoryId::Dev,
        AppCategoryId::Browsers,
        AppCategoryId::Games,
        AppCategoryId::Creative,
        AppCategoryId::Communication,
        AppCategoryId::Productivity,
        AppCategoryId::Security,
        AppCategoryId::Utilities,
        AppCategoryId::Other,
    ] {
        by_category.insert(cat, 0);
    }
    let mut games = 0usize;
    for app in &apps {
        *by_category.entry(app.category).or_insert(0) += 1;
        if app.category == AppCategoryId::Games {
            games += 1;
        }
    }

    AppScanResult {
        stats: AppScanStats {
            total: apps.len(),
            games,
            by_category,
        },
        apps,
        scanned_at: now_iso(),
        duration_ms,
    }
}

/// Parses a Windows `UninstallString`, converting `MsiExec /I{GUID}` -> `msiexec.exe /X{GUID}`.
pub fn parse_uninstall_command(raw: &str) -> Option<(String, String)> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }

    static MSI_RX: OnceLock<Regex> = OnceLock::new();
    static MSI_I_RX: OnceLock<Regex> = OnceLock::new();
    static EXE_RX: OnceLock<Regex> = OnceLock::new();

    let msi_rx = MSI_RX.get_or_init(|| Regex::new(r"(?i)^msiexec(\.exe)?\s+").expect("rx"));
    if let Some(m) = msi_rx.find(trimmed) {
        let rest = &trimmed[m.end()..];
        let fixed = MSI_I_RX
            .get_or_init(|| Regex::new(r"(?i)/I\s*(\{[^}]+\})").expect("rx"))
            .replace(rest, "/X$1")
            .into_owned();
        return Some(("msiexec.exe".to_string(), fixed));
    }

    if let Some(after_quote) = trimmed.strip_prefix('"') {
        if let Some(end_q) = after_quote.find('"') {
            if end_q > 0 {
                return Some((
                    after_quote[..end_q].to_string(),
                    after_quote[end_q + 1..].trim().to_string(),
                ));
            }
        }
    }

    let exe_rx = EXE_RX.get_or_init(|| Regex::new(r"(?i)^(.+?\.exe)(?:\s+(.*))?$").expect("rx"));
    if let Some(caps) = exe_rx.captures(trimmed) {
        let file = caps.get(1).map(|m| m.as_str().trim()).unwrap_or("");
        let args = caps.get(2).map(|m| m.as_str().trim()).unwrap_or("");
        if !file.is_empty() {
            return Some((file.to_string(), args.to_string()));
        }
    }

    Some((trimmed.to_string(), String::new()))
}

pub fn tokenize_win_args(arg_str: &str) -> Vec<String> {
    static TOK_RX: OnceLock<Regex> = OnceLock::new();
    let rx = TOK_RX.get_or_init(|| Regex::new(r#""([^"]*)"|(\S+)"#).expect("rx"));
    rx.captures_iter(arg_str)
        .filter_map(|c| {
            c.get(1)
                .or_else(|| c.get(2))
                .map(|m| m.as_str().to_string())
        })
        .collect()
}

pub fn extract_process_candidates(
    launch_target: &str,
    app_name: Option<&str>,
    resolved_target: Option<&str>,
) -> Vec<String> {
    const GENERIC_WRAPPERS: &[&str] = &[
        "update",
        "updater",
        "launcher",
        "bootstrapper",
        "cmd",
        "powershell",
        "pwsh",
        "explorer",
        "rundll32",
        "msiexec",
        "wscript",
        "cscript",
        "conhost",
        "svchost",
        "javaw",
        "java",
    ];

    let mut out: Vec<String> = Vec::new();
    fn push_unique(out: &mut Vec<String>, cand: &str) {
        if !cand.is_empty()
            && !out.iter().any(|existing| existing.eq_ignore_ascii_case(cand))
            && out.len() < 4
        {
            out.push(cand.to_string());
        }
    }

    let target = resolved_target
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(launch_target)
        .trim();
    if target.to_ascii_lowercase().ends_with(".exe") {
        let base = std::path::Path::new(target)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .trim();
        if !base.is_empty() && !GENERIC_WRAPPERS.contains(&base.to_ascii_lowercase().as_str()) {
            push_unique(&mut out, base);
        }
    }

    if let Some(name) = app_name.map(str::trim).filter(|s| !s.is_empty()) {
        static HINTS: OnceLock<Vec<(Regex, &'static [&'static str])>> = OnceLock::new();
        let hints = HINTS.get_or_init(|| {
            vec![
                (Regex::new(r"(?i)visual studio code|vs\s?code").unwrap(), &["Code"][..]),
                (Regex::new(r"(?i)google chrome").unwrap(), &["chrome"][..]),
                (Regex::new(r"(?i)microsoft edge").unwrap(), &["msedge"][..]),
                (Regex::new(r"(?i)mozilla firefox|firefox").unwrap(), &["firefox"][..]),
                (Regex::new(r"(?i)opera gx").unwrap(), &["opera"][..]),
                (Regex::new(r"(?i)\bbrave\b").unwrap(), &["brave"][..]),
                (Regex::new(r"(?i)\bdiscord\b").unwrap(), &["Discord"][..]),
                (Regex::new(r"(?i)\bspotify\b").unwrap(), &["Spotify"][..]),
                (Regex::new(r"(?i)\btelegram\b").unwrap(), &["Telegram"][..]),
                (Regex::new(r"(?i)\bwhatsapp\b").unwrap(), &["WhatsApp"][..]),
                (Regex::new(r"(?i)\bslack\b").unwrap(), &["slack"][..]),
                (Regex::new(r"(?i)\bsteam\b").unwrap(), &["steam"][..]),
                (Regex::new(r"(?i)\bobsidian\b").unwrap(), &["Obsidian"][..]),
                (Regex::new(r"(?i)\bnotion\b").unwrap(), &["Notion"][..]),
                (Regex::new(r"(?i)\bfigma\b").unwrap(), &["Figma"][..]),
                (Regex::new(r"(?i)docker desktop").unwrap(), &["Docker Desktop"][..]),
                (Regex::new(r"(?i)windows terminal").unwrap(), &["WindowsTerminal"][..]),
                (Regex::new(r"(?i)\bpostman\b").unwrap(), &["Postman"][..]),
                (Regex::new(r"(?i)\bcursor\b").unwrap(), &["Cursor"][..]),
                (Regex::new(r"(?i)intellij").unwrap(), &["idea64"][..]),
                (Regex::new(r"(?i)pycharm").unwrap(), &["pycharm64"][..]),
                (Regex::new(r"(?i)webstorm").unwrap(), &["webstorm64"][..]),
            ]
        });
        for (rx, procs) in hints {
            if rx.is_match(name) {
                for p in *procs {
                    push_unique(&mut out, p);
                }
            }
        }
        if out.is_empty() {
            static TRAIL_VER: OnceLock<Regex> = OnceLock::new();
            static CLEAN_WORD: OnceLock<Regex> = OnceLock::new();
            let compact = TRAIL_VER
                .get_or_init(|| Regex::new(r"\s+\d[\d.]*.*$").unwrap())
                .replace(name, "");
            let compact = compact.trim();
            if CLEAN_WORD
                .get_or_init(|| Regex::new(r"(?i)^[a-z0-9._+-]{3,32}$").unwrap())
                .is_match(compact)
                && !GENERIC_WRAPPERS.contains(&compact.to_ascii_lowercase().as_str())
            {
                push_unique(&mut out, compact);
            }
        }
    }

    out
}

// ============================================================================
// Startup & Auto-Launch Pure Helpers
// ============================================================================

pub fn extract_executable_from_command(command: &str) -> String {
    let trimmed = command.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    if let Some(rest) = trimmed.strip_prefix('"') {
        if let Some(end) = rest.find('"') {
            if end > 0 {
                return rest[..end].to_string();
            }
        }
    }
    static EXE_RX: OnceLock<Regex> = OnceLock::new();
    let rx = EXE_RX
        .get_or_init(|| Regex::new(r"(?i)^(.+?\.(?:exe|lnk|bat|cmd|vbs|ps1))").expect("rx"));
    if let Some(caps) = rx.captures(trimmed) {
        if let Some(m) = caps.get(1) {
            return m.as_str().trim().to_string();
        }
    }
    trimmed
        .split_whitespace()
        .next()
        .unwrap_or(trimmed)
        .to_string()
}

pub fn extract_command_arguments(command: &str, target_path: &str) -> String {
    let trimmed = command.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    if let Some(rest) = trimmed.strip_prefix('"') {
        if let Some(end) = rest.find('"') {
            if end > 0 {
                return rest[end + 1..].trim().to_string();
            }
        }
    }
    if !target_path.is_empty()
        && trimmed.len() >= target_path.len()
        && trimmed.is_char_boundary(target_path.len())
        && trimmed[..target_path.len()].eq_ignore_ascii_case(target_path)
    {
        return trimmed[target_path.len()..].trim().to_string();
    }
    static ARGS_RX: OnceLock<Regex> = OnceLock::new();
    let rx = ARGS_RX
        .get_or_init(|| Regex::new(r"(?i)^.+?\.(?:exe|lnk|bat|cmd|vbs|ps1)\s+(.+)$").expect("rx"));
    if let Some(caps) = rx.captures(trimmed) {
        if let Some(m) = caps.get(1) {
            return m.as_str().trim().to_string();
        }
    }
    String::new()
}

pub fn get_startup_source_detail(scope: StartupScope) -> &'static str {
    match scope {
        StartupScope::HkcuRun => "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run",
        StartupScope::HklmRun => "HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Run",
        StartupScope::HklmRun32 => {
            "HKLM\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Run"
        }
        StartupScope::UserFolder => "%APPDATA%\\Microsoft\\Windows\\Start Menu\\Programs\\Startup",
        StartupScope::CommonFolder => {
            "%ProgramData%\\Microsoft\\Windows\\Start Menu\\Programs\\Startup"
        }
    }
}

pub fn estimate_startup_impact(name: &str, target_path: &str) -> StartupImpact {
    static HIGH_RX: OnceLock<Regex> = OnceLock::new();
    static MED_RX: OnceLock<Regex> = OnceLock::new();
    static LOW_RX: OnceLock<Regex> = OnceLock::new();

    let combined = format!("{name} {target_path}").to_lowercase();
    if HIGH_RX
        .get_or_init(|| {
            Regex::new(r"(?i)(docker|steam|epic|riot|discord|teams|adobe|creative cloud|vmware|virtualbox|spotify|onedrive|chrome|edge|opera|overwolf|curseforge|icue|razer|lghub|battle\.net|ubisoft|ea desktop|origin|obs)")
                .expect("rx")
        })
        .is_match(&combined)
    {
        return StartupImpact::High;
    }
    if MED_RX
        .get_or_init(|| {
            Regex::new(r"(?i)(nvidia|amd|intel|realtek|powertoys|sharex|everything|telegram|whatsapp|slack|dropbox|google|logi|msi|asus|armoury|steelseries|corsair|zoom|notion)")
                .expect("rx")
        })
        .is_match(&combined)
    {
        return StartupImpact::Medium;
    }
    if LOW_RX
        .get_or_init(|| {
            Regex::new(r"(?i)(kapsul|securityhealth|windowsdefender|ctfmon|autohotkey|ditto|translucenttb|flux|f\.lux|eartrumpet|lightshot|greenshot|7-zip|notepad)")
                .expect("rx")
        })
        .is_match(&combined)
    {
        return StartupImpact::Low;
    }
    StartupImpact::Unknown
}

pub fn is_startup_approved_bytes_enabled(bytes: Option<&[u8]>) -> bool {
    match bytes {
        Some(b) if !b.is_empty() => (b[0] % 2) == 0,
        _ => true,
    }
}

pub fn format_startup_run_command(exec_path: &str, args: &[&str]) -> String {
    let clean_exe = exec_path.trim().trim_matches('"');
    if clean_exe.is_empty() {
        return String::new();
    }
    let quoted = format!("\"{clean_exe}\"");
    let clean_args: Vec<&str> = args.iter().map(|a| a.trim()).filter(|a| !a.is_empty()).collect();
    if clean_args.is_empty() {
        quoted
    } else {
        format!("{quoted} {}", clean_args.join(" "))
    }
}

pub fn parse_store_startup_task_state(raw: &str) -> (bool, AutoLaunchState) {
    match raw.trim().to_ascii_lowercase().as_str() {
        "enabled" | "enabled_by_policy" | "enabledbypolicy" => (true, AutoLaunchState::Enabled),
        "disabledbyuser" | "disabled_by_user" => (false, AutoLaunchState::DisabledByUser),
        "disabledbypolicy" | "disabled_by_policy" => (false, AutoLaunchState::DisabledByPolicy),
        "disabled" => (false, AutoLaunchState::Disabled),
        _ => (false, AutoLaunchState::Unsupported),
    }
}
