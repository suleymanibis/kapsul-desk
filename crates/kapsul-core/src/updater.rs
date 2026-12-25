use std::cmp::Ordering;
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use std::sync::OnceLock;
use std::time::{Duration, SystemTime};

use base64::Engine as _;
use ed25519_dalek::{Signature, VerifyingKey};
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use url::Url;

use crate::types::UpdateInstallMode;

pub const GITHUB_OWNER: &str = "suleymanibis";
pub const GITHUB_REPO: &str = "kapsul-desk";
pub const LATEST_RELEASE_API: &str =
    "https://api.github.com/repos/suleymanibis/kapsul-desk/releases/latest";
pub const LATEST_RELEASE_WEB_URL: &str =
    "https://github.com/suleymanibis/kapsul-desk/releases/latest";
pub const RELEASES_PAGE_URL: &str = "https://github.com/suleymanibis/kapsul-desk/releases";
pub const MICROSOFT_STORE_PRODUCT_ID: &str = "9NHKP673L85Z";
pub const MICROSOFT_STORE_PFN_PREFIX: &str = "SuleymanIbis.Kapsl";
pub const MICROSOFT_STORE_DEEP_LINK: &str = "ms-windows-store://pdp/?productid=9NHKP673L85Z";
pub const MICROSOFT_STORE_UPDATES_URI: &str = "ms-windows-store://downloadsandupdates";
pub const MICROSOFT_STORE_WEB_URL: &str = "https://apps.microsoft.com/detail/9NHKP673L85Z";
pub const MICROSOFT_STORE_CATALOG_API: &str = "https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=9NHKP673L85Z&market=US&languages=en-US&MS-CV=DGU1mcuYo0WMMp+F.1";
pub const DOWNLOAD_STALL_TIMEOUT_SECS: u64 = 60;
pub const MAX_CHECKSUM_BYTES: usize = 64 * 1024;
pub const MAX_SIGNATURE_BYTES: usize = 1024;
pub const MIN_REAL_EXE_BYTES: u64 = 2 * 1024 * 1024;
pub const MAX_UPDATE_DOWNLOAD_BYTES: u64 = 256 * 1024 * 1024;

/// Embedded 32-byte Ed25519 release signing public key used to verify `SHA256SUMS.txt.sig`
/// over the exact raw bytes of `SHA256SUMS.txt` before trusting any release SHA-256 hash.
pub const RELEASE_SIGNING_PUBLIC_KEY_HEX: &str =
    "f378e98d7e508c70a7184c470ff4e27c27eef8ed85acd0c39a41295e87798f86";
pub const RELEASE_SIGNING_PUBLIC_KEY: [u8; 32] = [
    0xf3, 0x78, 0xe9, 0x8d, 0x7e, 0x50, 0x8c, 0x70, 0xa7, 0x18, 0x4c, 0x47, 0x0f, 0xf4, 0xe2, 0x7c,
    0x27, 0xee, 0xf8, 0xed, 0x85, 0xac, 0xd0, 0xc3, 0x9a, 0x41, 0x29, 0x5e, 0x87, 0x79, 0x8f, 0x86,
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedSemver {
    pub major: u64,
    pub minor: u64,
    pub patch: u64,
    pub revision: u64,
    pub prerelease: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StoreCatalogResult {
    pub version: String,
    pub package_full_name: String,
    pub last_modified_date: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GitHubReleaseAsset {
    pub name: String,
    pub browser_download_url: String,
    #[serde(default)]
    pub size: u64,
    #[serde(default)]
    pub content_type: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ExeVerificationResult {
    pub ok: bool,
    pub reason: Option<String>,
    pub sha256_verified: bool,
}

pub fn normalize_version(raw: &str) -> String {
    let trimmed = raw.trim();
    trimmed
        .strip_prefix('v')
        .or_else(|| trimmed.strip_prefix('V'))
        .unwrap_or(trimmed)
        .to_string()
}

pub fn parse_semver(raw: &str) -> Option<ParsedSemver> {
    let cleaned = normalize_version(raw);
    static SEMVER_RE: OnceLock<Regex> = OnceLock::new();
    let re = SEMVER_RE.get_or_init(|| {
        Regex::new(r"^(\d+)\.(\d+)\.(\d+)(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$")
            .expect("valid semver regex")
    });
    let caps = re.captures(&cleaned)?;
    Some(ParsedSemver {
        major: caps.get(1)?.as_str().parse().ok()?,
        minor: caps.get(2)?.as_str().parse().ok()?,
        patch: caps.get(3)?.as_str().parse().ok()?,
        revision: caps
            .get(4)
            .and_then(|m| m.as_str().parse().ok())
            .unwrap_or(0),
        prerelease: caps.get(5).map(|m| m.as_str().to_string()),
    })
}

pub fn is_prerelease_version(raw: &str) -> bool {
    parse_semver(raw)
        .map(|p| p.prerelease.is_some())
        .unwrap_or(false)
}

/// Maps SemVer (`2.0.1` or `2.0.1-alpha` / `2.0.1-alpha.2`) to a strictly monotonic
/// 4-part Windows APPX/MSIX version so prereleases never collide with final releases:
/// - Final `X.Y.Z` -> `X.Y.Z.0` (Microsoft Store requires 4th segment `.0`)
/// - Prerelease `X.Y.Z-alpha[.N]` -> strictly below `X.Y.Z.0` using revision `9000 + N`
///   on the previous patch (`2.0.1-alpha` -> `2.0.0.9001`, `2.0.1-beta` -> `2.0.0.9101`).
pub fn compute_appx_four_part_version(raw: &str) -> Option<String> {
    let p = parse_semver(raw)?;
    if let Some(pre) = p.prerelease.as_deref() {
        let lower = pre.to_ascii_lowercase();
        let (base_offset, num_part) = if lower.starts_with("rc") {
            (9200u64, lower.trim_start_matches("rc"))
        } else if lower.starts_with("beta") {
            (9100u64, lower.trim_start_matches("beta"))
        } else {
            (9000u64, lower.trim_start_matches("alpha"))
        };
        let iter_num = num_part
            .trim_start_matches(['.', '-'])
            .parse::<u64>()
            .unwrap_or(1)
            .clamp(1, 99);
        let rev = base_offset + iter_num;
        let (maj, min, pat) = if p.patch > 0 {
            (p.major, p.minor, p.patch - 1)
        } else if p.minor > 0 {
            (p.major, p.minor - 1, 999)
        } else if p.major > 0 {
            (p.major - 1, 999, 999)
        } else {
            return None;
        };
        Some(format!("{maj}.{min}.{pat}.{rev}"))
    } else {
        Some(format!("{}.{}.{}.{}", p.major, p.minor, p.patch, p.revision))
    }
}

fn compare_prerelease(a: &str, b: &str) -> Ordering {
    let parts_a: Vec<&str> = a.split('.').collect();
    let parts_b: Vec<&str> = b.split('.').collect();
    let len = parts_a.len().max(parts_b.len());
    for i in 0..len {
        let ia = parts_a.get(i).copied();
        let ib = parts_b.get(i).copied();
        match (ia, ib) {
            (None, Some(_)) => return Ordering::Less,
            (Some(_), None) => return Ordering::Greater,
            (None, None) => return Ordering::Equal,
            (Some(sa), Some(sb)) => {
                if sa == sb {
                    continue;
                }
                let a_num = sa.parse::<u64>().ok();
                let b_num = sb.parse::<u64>().ok();
                match (a_num, b_num) {
                    (Some(na), Some(nb)) => {
                        let cmp = na.cmp(&nb);
                        if cmp != Ordering::Equal {
                            return cmp;
                        }
                    }
                    (Some(_), None) => return Ordering::Less,
                    (None, Some(_)) => return Ordering::Greater,
                    (None, None) => return sa.cmp(sb),
                }
            }
        }
    }
    Ordering::Equal
}

pub fn compare_semver(a: &str, b: &str) -> Ordering {
    match (parse_semver(a), parse_semver(b)) {
        (Some(pa), Some(pb)) => pa
            .major
            .cmp(&pb.major)
            .then_with(|| pa.minor.cmp(&pb.minor))
            .then_with(|| pa.patch.cmp(&pb.patch))
            .then_with(|| pa.revision.cmp(&pb.revision))
            .then_with(|| match (&pa.prerelease, &pb.prerelease) {
                (None, Some(_)) => Ordering::Greater,
                (Some(_), None) => Ordering::Less,
                (Some(ra), Some(rb)) => compare_prerelease(ra, rb),
                (None, None) => Ordering::Equal,
            }),
        _ => normalize_version(a).cmp(&normalize_version(b)),
    }
}

pub fn normalize_store_version(raw: &str) -> String {
    match parse_semver(raw) {
        Some(p) if p.revision > 0 => format!("{}.{}.{}.{}", p.major, p.minor, p.patch, p.revision),
        Some(p) => format!("{}.{}.{}", p.major, p.minor, p.patch),
        None => normalize_version(raw),
    }
}

pub fn parse_store_catalog_version(
    payload: &Value,
    expected_pfn_prefix: &str,
) -> Option<StoreCatalogResult> {
    let products = payload.get("Products")?.as_array()?;
    let prefix_lower = expected_pfn_prefix.to_ascii_lowercase();
    static PFN_RE: OnceLock<Regex> = OnceLock::new();
    let pfn_re = PFN_RE.get_or_init(|| {
        Regex::new(r"(?i)^[^_]+_(\d+\.\d+\.\d+(?:\.\d+)?)_([^_]+)_").expect("valid pfn regex")
    });
    let mut best: Option<StoreCatalogResult> = None;

    for product in products {
        let last_mod = product
            .get("LastModifiedDate")
            .and_then(Value::as_str)
            .map(String::from);
        let Some(avails) = product
            .get("DisplaySkuAvailabilities")
            .and_then(Value::as_array)
        else {
            continue;
        };
        for avail in avails {
            let Some(packages) = avail
                .pointer("/Sku/Properties/Packages")
                .and_then(Value::as_array)
            else {
                continue;
            };
            for pkg in packages {
                let Some(full_name) = pkg
                    .get("PackageFullName")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                else {
                    continue;
                };
                if !prefix_lower.is_empty()
                    && !full_name
                        .to_ascii_lowercase()
                        .starts_with(&format!("{prefix_lower}_"))
                {
                    continue;
                }
                let Some(caps) = pfn_re.captures(full_name) else {
                    continue;
                };
                let arch = caps[2].to_ascii_lowercase();
                if !matches!(arch.as_str(), "x64" | "neutral" | "arm64") {
                    continue;
                }
                let version = normalize_store_version(&caps[1]);
                let is_better = best
                    .as_ref()
                    .is_none_or(|cur| compare_semver(&version, &cur.version) == Ordering::Greater);
                if is_better {
                    best = Some(StoreCatalogResult {
                        version,
                        package_full_name: full_name.to_string(),
                        last_modified_date: last_mod.clone(),
                    });
                }
            }
        }
    }
    best
}

pub fn parse_ed25519_signature(signature_text: &str) -> Result<[u8; 64], String> {
    if signature_text.len() > MAX_SIGNATURE_BYTES {
        return Err("Release signature exceeds maximum allowed size.".into());
    }
    let trimmed = signature_text.trim();
    if trimmed.is_empty() {
        return Err("Release signature is empty.".into());
    }
    let raw = if trimmed.len() == 128 && trimmed.bytes().all(|b| b.is_ascii_hexdigit()) {
        hex::decode(trimmed).map_err(|_| "Malformed hex-encoded Ed25519 signature.".to_string())?
    } else {
        base64::engine::general_purpose::STANDARD
            .decode(trimmed)
            .map_err(|_| "Malformed base64-encoded Ed25519 signature.".to_string())?
    };
    raw.try_into().map_err(|v: Vec<u8>| {
        format!(
            "Invalid Ed25519 signature length (expected 64 bytes, got {}).",
            v.len()
        )
    })
}

/// Verifies an Ed25519 detached signature over the exact raw bytes of `SHA256SUMS.txt`
/// using RFC 8032 strict verification (rejecting malleable or small-order signatures).
/// Accepts standard base64 or 128-char hex encoding (trimmed).
pub fn verify_checksums_signature(
    checksums_bytes: &[u8],
    signature_text: &str,
    public_key: &[u8; 32],
) -> Result<(), String> {
    let sig_bytes = parse_ed25519_signature(signature_text)?;
    let verifying_key = VerifyingKey::from_bytes(public_key)
        .map_err(|_| "Invalid Ed25519 release public key.".to_string())?;
    let signature = Signature::from_bytes(&sig_bytes);
    verifying_key
        .verify_strict(checksums_bytes, &signature)
        .map_err(|_| "Ed25519 signature verification failed for SHA256SUMS.txt.".to_string())
}

/// Verifies `SHA256SUMS.txt` raw bytes against Kapsül's embedded `RELEASE_SIGNING_PUBLIC_KEY`.
pub fn verify_release_checksums_signature(
    checksums_bytes: &[u8],
    signature_text: &str,
) -> Result<(), String> {
    verify_checksums_signature(checksums_bytes, signature_text, &RELEASE_SIGNING_PUBLIC_KEY)
}

pub fn parse_sha256_sums(content: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    static SHA_RE: OnceLock<Regex> = OnceLock::new();
    let re = SHA_RE.get_or_init(|| Regex::new(r"^([a-fA-F0-9]{64})\s+\*?(.+)$").expect("sha regex"));
    let cleaned = content.trim_start_matches('\u{FEFF}');
    for raw_line in cleaned.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if let Some(caps) = re.captures(line) {
            let hash = caps[1].to_ascii_lowercase();
            let raw_name = caps[2].trim();
            let base = Path::new(raw_name)
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or(raw_name)
                .to_ascii_lowercase();
            if !base.is_empty() {
                map.insert(base, hash);
            }
        }
    }
    map
}

pub fn is_trusted_download_url(raw_url: &str) -> bool {
    let Ok(parsed) = Url::parse(raw_url) else {
        return false;
    };
    if parsed.scheme() != "https" {
        return false;
    }
    let Some(host) = parsed.host_str() else {
        return false;
    };
    let lower = host.to_ascii_lowercase();
    lower == "github.com"
        || lower == "api.github.com"
        || lower == "objects.githubusercontent.com"
        || lower == "release-assets.githubusercontent.com"
        || lower.ends_with(".githubusercontent.com")
}

pub fn select_release_asset(
    assets: &[GitHubReleaseAsset],
    mode: UpdateInstallMode,
) -> Option<&GitHubReleaseAsset> {
    if mode == UpdateInstallMode::Store {
        return None;
    }
    let exe_assets: Vec<&GitHubReleaseAsset> = assets
        .iter()
        .filter(|a| {
            let lower = a.name.to_ascii_lowercase();
            lower.ends_with(".exe")
                && !lower.contains("uninstall")
                && is_trusted_download_url(&a.browser_download_url)
        })
        .collect();
    if exe_assets.is_empty() {
        return None;
    }

    match mode {
        UpdateInstallMode::Portable => exe_assets
            .iter()
            .find(|a| a.name.to_ascii_lowercase().contains("portable"))
            .or_else(|| {
                exe_assets
                    .iter()
                    .find(|a| !a.name.to_ascii_lowercase().contains("setup"))
            })
            .copied(),
        UpdateInstallMode::Installer => exe_assets
            .iter()
            .find(|a| a.name.to_ascii_lowercase().contains("setup"))
            .or_else(|| {
                exe_assets
                    .iter()
                    .find(|a| !a.name.to_ascii_lowercase().contains("portable"))
            })
            .copied(),
        UpdateInstallMode::Store => None,
    }
}

pub fn sanitize_asset_filename(name: &str) -> String {
    let base = Path::new(name)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("Kapsul-Update.exe");
    let cleaned: String = base
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-') {
                c
            } else {
                '_'
            }
        })
        .collect();
    if cleaned.to_ascii_lowercase().ends_with(".exe") {
        cleaned
    } else {
        format!("{cleaned}.exe")
    }
}

pub fn parse_content_range_start(header: Option<&str>) -> Option<(u64, u64)> {
    let raw = header?.trim();
    static RANGE_RE: OnceLock<Regex> = OnceLock::new();
    let re = RANGE_RE.get_or_init(|| {
        Regex::new(r"(?i)^bytes\s+(\d+)-(\d+)/(\d+|\*)$").expect("valid content-range regex")
    });
    let caps = re.captures(raw)?;
    let start: u64 = caps[1].parse().ok()?;
    let total: u64 = if &caps[3] == "*" {
        0
    } else {
        caps[3].parse().ok()?
    };
    Some((start, total))
}

pub fn compute_file_sha256(path: &Path) -> std::io::Result<String> {
    let mut file = File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hex::encode(hasher.finalize()))
}

pub fn verify_windows_executable(
    file_path: &Path,
    expected_size: Option<u64>,
    min_bytes: u64,
    expected_sha256: Option<&str>,
) -> ExeVerificationResult {
    let meta = match fs::metadata(file_path) {
        Ok(m) => m,
        Err(e) => {
            return ExeVerificationResult {
                ok: false,
                reason: Some(e.to_string()),
                sha256_verified: false,
            };
        }
    };
    if !meta.is_file() {
        return ExeVerificationResult {
            ok: false,
            reason: Some("Downloaded target is not a file.".into()),
            sha256_verified: false,
        };
    }
    let size = meta.len();
    if size < min_bytes {
        return ExeVerificationResult {
            ok: false,
            reason: Some("Downloaded file is incomplete or too small.".into()),
            sha256_verified: false,
        };
    }
    if let Some(exp) = expected_size {
        if exp > 0 && size != exp {
            return ExeVerificationResult {
                ok: false,
                reason: Some(format!("File size mismatch (expected {exp}, got {size}).")),
                sha256_verified: false,
            };
        }
    }

    // Validate DOS "MZ" header + PE signature ("PE\0\0") + supported Windows machine architecture.
    let mut dos_header = [0u8; 64];
    let mut file = match File::open(file_path) {
        Ok(f) => f,
        Err(e) => {
            return ExeVerificationResult {
                ok: false,
                reason: Some(e.to_string()),
                sha256_verified: false,
            };
        }
    };
    if file.read_exact(&mut dos_header).is_err() || dos_header[0..2] != [0x4D, 0x5A] {
        return ExeVerificationResult {
            ok: false,
            reason: Some("Invalid Windows executable header (expected MZ).".into()),
            sha256_verified: false,
        };
    }
    let e_lfanew = u32::from_le_bytes([
        dos_header[0x3C],
        dos_header[0x3D],
        dos_header[0x3E],
        dos_header[0x3F],
    ]) as u64;
    let pe_ok = e_lfanew >= 64
        && e_lfanew.saturating_add(6) <= size
        && file.seek(SeekFrom::Start(e_lfanew)).is_ok()
        && {
            let mut pe_hdr = [0u8; 6];
            file.read_exact(&mut pe_hdr).is_ok()
                && pe_hdr[0..4] == *b"PE\0\0"
                && matches!(
                    u16::from_le_bytes([pe_hdr[4], pe_hdr[5]]),
                    0x8664 | 0x014C | 0xAA64
                )
        };
    if !pe_ok {
        return ExeVerificationResult {
            ok: false,
            reason: Some("Invalid Windows PE executable signature.".into()),
            sha256_verified: false,
        };
    }

    if let Some(exp_sha) = expected_sha256 {
        let clean_sha = exp_sha.trim();
        if clean_sha.len() != 64 || !clean_sha.bytes().all(|b| b.is_ascii_hexdigit()) {
            return ExeVerificationResult {
                ok: false,
                reason: Some("Malformed expected SHA-256 checksum.".into()),
                sha256_verified: false,
            };
        }
        match compute_file_sha256(file_path) {
            Ok(actual) => {
                if !actual.eq_ignore_ascii_case(clean_sha) {
                    return ExeVerificationResult {
                        ok: false,
                        reason: Some(format!(
                            "SHA-256 checksum mismatch (expected {}..., got {}...).",
                            &clean_sha[..12],
                            &actual[..12]
                        )),
                        sha256_verified: false,
                    };
                }
                return ExeVerificationResult {
                    ok: true,
                    reason: None,
                    sha256_verified: true,
                };
            }
            Err(e) => {
                return ExeVerificationResult {
                    ok: false,
                    reason: Some(e.to_string()),
                    sha256_verified: false,
                };
            }
        }
    }

    ExeVerificationResult {
        ok: true,
        reason: None,
        sha256_verified: false,
    }
}

pub fn cleanup_update_cache(
    current_version: &str,
    cache_dir: &Path,
    keep_file_name: Option<&str>,
) -> usize {
    let Ok(entries) = fs::read_dir(cache_dir) else {
        return 0;
    };
    let keep_lower = keep_file_name.map(|s| s.to_ascii_lowercase());
    static VER_RE: OnceLock<Regex> = OnceLock::new();
    let ver_re = VER_RE.get_or_init(|| {
        Regex::new(r"(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)").expect("valid version regex")
    });
    let now = SystemTime::now();
    let mut removed = 0usize;

    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        let lower = name.to_ascii_lowercase();
        if keep_lower.as_deref() == Some(lower.as_str()) {
            continue;
        }
        let age = entry
            .metadata()
            .ok()
            .and_then(|m| m.modified().ok())
            .and_then(|mt| now.duration_since(mt).ok())
            .unwrap_or(Duration::ZERO);

        if lower.ends_with(".part") {
            if age > Duration::from_secs(600) && fs::remove_file(&path).is_ok() {
                removed += 1;
            }
            continue;
        }
        if lower.ends_with(".exe") {
            let stripped = lower
                .trim_end_matches(".exe")
                .trim_end_matches("-portable");
            if let Some(caps) = ver_re.captures(stripped) {
                if compare_semver(&caps[1], current_version) != Ordering::Greater
                    && fs::remove_file(&path).is_ok()
                {
                    removed += 1;
                }
            }
        }
    }

    removed
}
