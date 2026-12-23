use std::cmp::Ordering;
use std::fs;

use kapsul_core::{
    GitHubReleaseAsset, MICROSOFT_STORE_PFN_PREFIX, UpdateInstallMode, cleanup_update_cache,
    compare_semver, compute_file_sha256, is_trusted_download_url, normalize_store_version,
    normalize_version, parse_content_range_start, parse_semver, parse_sha256_sums,
    parse_store_catalog_version, sanitize_asset_filename, select_release_asset,
    verify_windows_executable,
};
use serde_json::json;
use tempfile::tempdir;

#[test]
fn semver_and_store_version_comparison() {
    assert_eq!(normalize_version("v2.0.0-alpha"), "2.0.0-alpha");
    assert_eq!(normalize_version("V1.9.18"), "1.9.18");

    let parsed = parse_semver("v2.0.0-alpha.1").unwrap();
    assert_eq!((parsed.major, parsed.minor, parsed.patch), (2, 0, 0));
    assert_eq!(parsed.prerelease.as_deref(), Some("alpha.1"));

    assert_eq!(compare_semver("2.0.0", "1.9.18"), Ordering::Greater);
    assert_eq!(compare_semver("2.0.0", "2.0.0-alpha"), Ordering::Greater);
    assert_eq!(compare_semver("2.0.0-alpha", "1.9.18"), Ordering::Greater);
    assert_eq!(compare_semver("2.0.0-alpha.2", "2.0.0-alpha.1"), Ordering::Greater);
    assert_eq!(compare_semver("1.9.18.0", "1.9.18"), Ordering::Equal);
    assert_eq!(compare_semver("1.9.18.1", "1.9.18.0"), Ordering::Greater);

    assert_eq!(normalize_store_version("1.9.18.0"), "1.9.18");
    assert_eq!(normalize_store_version("1.9.18.2"), "1.9.18.2");
}

#[test]
fn store_policy_10_2_5_catalog_parser_picks_highest_matching_pfn() {
    let catalog = json!({
        "Products": [{
            "LastModifiedDate": "2026-12-20T10:00:00Z",
            "DisplaySkuAvailabilities": [{
                "Sku": {
                    "Properties": {
                        "Packages": [
                            { "PackageFullName": "OtherApp.Unrelated_9.9.9.0_x64__abc" },
                            { "PackageFullName": "SuleymanIbis.Kapsl_1.9.17.0_x64__8wekyb3d8bbwe" },
                            { "PackageFullName": "SuleymanIbis.Kapsl_2.0.0.0_x64__8wekyb3d8bbwe" },
                            { "PackageFullName": "SuleymanIbis.Kapsl_2.1.0.0_x86__8wekyb3d8bbwe" }
                        ]
                    }
                }
            }]
        }]
    });

    let found = parse_store_catalog_version(&catalog, MICROSOFT_STORE_PFN_PREFIX)
        .expect("matching store package should parse");
    assert_eq!(found.version, "2.0.0");
    assert!(found.package_full_name.starts_with("SuleymanIbis.Kapsl_2.0.0.0_x64_"));
    assert_eq!(found.last_modified_date.as_deref(), Some("2026-12-20T10:00:00Z"));
}

#[test]
fn trusted_download_urls_and_release_asset_selection() {
    assert!(is_trusted_download_url(
        "https://github.com/suleymanibis/kapsul-desk/releases/download/v2.0.0-alpha/Kapsul-2.0.0-alpha-Portable.exe"
    ));
    assert!(is_trusted_download_url(
        "https://objects.githubusercontent.com/github-production-release-asset/123"
    ));
    // Reject HTTP and untrusted domains
    assert!(!is_trusted_download_url("http://github.com/foo/bar.exe"));
    assert!(!is_trusted_download_url("https://evil.example.com/Kapsul.exe"));
    assert!(!is_trusted_download_url("https://github.com.evil.com/Kapsul.exe"));

    let assets = vec![
        GitHubReleaseAsset {
            name: "Kapsul-Setup-2.0.0-alpha.exe".into(),
            browser_download_url:
                "https://github.com/suleymanibis/kapsul-desk/releases/download/v2.0.0-alpha/Kapsul-Setup-2.0.0-alpha.exe"
                    .into(),
            size: 10_000_000,
            content_type: None,
        },
        GitHubReleaseAsset {
            name: "Kapsul-2.0.0-alpha-Portable.exe".into(),
            browser_download_url:
                "https://github.com/suleymanibis/kapsul-desk/releases/download/v2.0.0-alpha/Kapsul-2.0.0-alpha-Portable.exe"
                    .into(),
            size: 9_500_000,
            content_type: None,
        },
        GitHubReleaseAsset {
            name: "Kapsul-Uninstaller.exe".into(),
            browser_download_url: "https://github.com/suleymanibis/kapsul-desk/releases/download/v2.0.0-alpha/Kapsul-Uninstaller.exe".into(),
            size: 100_000,
            content_type: None,
        },
    ];

    assert_eq!(
        select_release_asset(&assets, UpdateInstallMode::Installer).unwrap().name,
        "Kapsul-Setup-2.0.0-alpha.exe"
    );
    assert_eq!(
        select_release_asset(&assets, UpdateInstallMode::Portable).unwrap().name,
        "Kapsul-2.0.0-alpha-Portable.exe"
    );
    // Policy 10.2.5: Store mode MUST NEVER select a GitHub release asset
    assert!(select_release_asset(&assets, UpdateInstallMode::Store).is_none());

    assert_eq!(sanitize_asset_filename("../../evil name?.exe"), "evil_name_.exe");
    assert_eq!(parse_content_range_start(Some("bytes 1024-2047/4096")), Some((1024, 4096)));
    assert_eq!(parse_content_range_start(Some("bytes 0-511/*")), Some((0, 0)));
    assert_eq!(parse_content_range_start(Some("invalid")), None);
}

#[test]
fn sha256sums_parser_exe_verifier_and_cache_cleanup() {
    let sums = parse_sha256_sums(
        "# Release checksums\n\
         aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa  Kapsul-2.0.0-alpha-Portable.exe\n\
         BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB *release/Kapsul-Setup-2.0.0-alpha.exe\n",
    );
    assert_eq!(
        sums.get("kapsul-2.0.0-alpha-portable.exe").map(String::as_str),
        Some("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")
    );
    assert_eq!(
        sums.get("kapsul-setup-2.0.0-alpha.exe").map(String::as_str),
        Some("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb")
    );

    let dir = tempdir().unwrap();
    let good_exe = dir.path().join("Kapsul-2.0.0-alpha-Portable.exe");
    let mut payload = vec![0x4D, 0x5A]; // "MZ"
    payload.extend_from_slice(&vec![0x90u8; 4096]);
    fs::write(&good_exe, &payload).unwrap();
    let expected_sha = compute_file_sha256(&good_exe).unwrap();

    let ok_res = verify_windows_executable(
        &good_exe,
        Some(payload.len() as u64),
        1024,
        Some(&expected_sha),
    );
    assert!(ok_res.ok && ok_res.sha256_verified);

    // Wrong SHA-256 must fail
    let bad_sha = verify_windows_executable(
        &good_exe,
        Some(payload.len() as u64),
        1024,
        Some("0000000000000000000000000000000000000000000000000000000000000000"),
    );
    assert!(!bad_sha.ok);

    // Wrong size must fail
    let bad_size = verify_windows_executable(&good_exe, Some(999_999), 1024, None);
    assert!(!bad_size.ok);

    // Non-MZ file must fail
    let not_exe = dir.path().join("fake.exe");
    fs::write(&not_exe, vec![0x50, 0x4B, 0x03, 0x04, 0, 0, 0, 0]).unwrap();
    let bad_mz = verify_windows_executable(&not_exe, None, 4, None);
    assert!(!bad_mz.ok);

    // Cache cleanup deletes older executables while keeping newer & kept file
    let old_exe = dir.path().join("Kapsul-1.9.17-Portable.exe");
    let newer_exe = dir.path().join("Kapsul-2.1.0-Portable.exe");
    fs::write(&old_exe, b"MZold").unwrap();
    fs::write(&newer_exe, b"MZnew").unwrap();

    let removed = cleanup_update_cache("2.0.0-alpha", dir.path(), Some("Kapsul-2.0.0-alpha-Portable.exe"));
    assert_eq!(removed, 1);
    assert!(!old_exe.exists());
    assert!(good_exe.exists());
    assert!(newer_exe.exists());
}
