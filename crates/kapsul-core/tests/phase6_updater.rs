use std::cmp::Ordering;
use std::fs;
use std::path::PathBuf;
use std::process::Command;

use base64::Engine as _;
use ed25519_dalek::{Signer, SigningKey, VerifyingKey};
use kapsul_core::updater::{
    MAX_SIGNATURE_BYTES, RELEASE_SIGNING_PUBLIC_KEY, RELEASE_SIGNING_PUBLIC_KEY_HEX,
    verify_checksums_signature, verify_release_checksums_signature,
};
use kapsul_core::{
    GitHubReleaseAsset, MICROSOFT_STORE_PFN_PREFIX, UpdateInstallMode, cleanup_update_cache,
    compare_semver, compute_appx_four_part_version, compute_file_sha256, is_prerelease_version,
    is_trusted_download_url, normalize_store_version, normalize_version,
    parse_content_range_start, parse_semver, parse_sha256_sums, parse_store_catalog_version,
    sanitize_asset_filename, select_release_asset, verify_windows_executable,
};
use serde_json::json;
use tempfile::tempdir;

fn make_minimal_valid_pe(total_len: usize) -> Vec<u8> {
    let len = total_len.max(128);
    let mut buf = vec![0u8; len];
    // DOS header: "MZ" + e_lfanew = 0x40 at offset 0x3C
    buf[0] = 0x4D;
    buf[1] = 0x5A;
    buf[0x3C..0x40].copy_from_slice(&0x40u32.to_le_bytes());
    // PE header at 0x40: "PE\0\0" + IMAGE_FILE_MACHINE_AMD64 (0x8664)
    buf[0x40..0x44].copy_from_slice(b"PE\0\0");
    buf[0x44..0x46].copy_from_slice(&0x8664u16.to_le_bytes());
    buf
}

#[test]
fn semver_and_store_version_comparison() {
    assert_eq!(normalize_version("v2.0.1-alpha"), "2.0.1-alpha");
    assert_eq!(normalize_version("V1.9.18"), "1.9.18");

    let parsed = parse_semver("v2.0.1-alpha.1").unwrap();
    assert_eq!((parsed.major, parsed.minor, parsed.patch), (2, 0, 1));
    assert_eq!(parsed.prerelease.as_deref(), Some("alpha.1"));
    assert!(is_prerelease_version("2.0.1-alpha"));
    assert!(!is_prerelease_version("2.0.1"));

    assert_eq!(compare_semver("2.0.1", "1.9.18"), Ordering::Greater);
    assert_eq!(compare_semver("2.0.1", "2.0.1-alpha"), Ordering::Greater);
    assert_eq!(compare_semver("2.0.1-alpha", "1.9.18"), Ordering::Greater);
    assert_eq!(compare_semver("2.0.1-alpha", "2.0.0-alpha"), Ordering::Greater);
    assert_eq!(compare_semver("2.0.1-beta", "2.0.1-alpha"), Ordering::Greater);
    assert_eq!(compare_semver("2.0.1-alpha.10", "2.0.1-alpha.2"), Ordering::Greater);
    assert_eq!(compare_semver("1.9.18.0", "1.9.18"), Ordering::Equal);
    assert_eq!(compare_semver("1.9.18.1", "1.9.18.0"), Ordering::Greater);

    assert_eq!(normalize_store_version("1.9.18.0"), "1.9.18");
    assert_eq!(normalize_store_version("1.9.18.2"), "1.9.18.2");

    // APPX 4-part version mapping: alpha and final never collide and remain strictly monotonic
    let appx_alpha1 = compute_appx_four_part_version("2.0.1-alpha").unwrap();
    let appx_alpha2 = compute_appx_four_part_version("2.0.1-alpha.2").unwrap();
    let appx_beta = compute_appx_four_part_version("2.0.1-beta").unwrap();
    let appx_final = compute_appx_four_part_version("2.0.1").unwrap();
    assert_eq!(appx_alpha1, "2.0.0.9001");
    assert_eq!(appx_alpha2, "2.0.0.9002");
    assert_eq!(appx_beta, "2.0.0.9101");
    assert_eq!(appx_final, "2.0.1.0");
    assert_eq!(compare_semver(&appx_alpha1, "2.0.0.0"), Ordering::Greater);
    assert_eq!(compare_semver(&appx_alpha2, &appx_alpha1), Ordering::Greater);
    assert_eq!(compare_semver(&appx_beta, &appx_alpha2), Ordering::Greater);
    assert_eq!(compare_semver(&appx_final, &appx_beta), Ordering::Greater);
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
                            { "PackageFullName": "SuleymanIbis.Kapsl_2.0.1.0_x64__8wekyb3d8bbwe" },
                            { "PackageFullName": "SuleymanIbis.Kapsl_2.1.0.0_x86__8wekyb3d8bbwe" }
                        ]
                    }
                }
            }]
        }]
    });

    let found = parse_store_catalog_version(&catalog, MICROSOFT_STORE_PFN_PREFIX)
        .expect("matching store package should parse");
    assert_eq!(found.version, "2.0.1");
    assert!(found.package_full_name.starts_with("SuleymanIbis.Kapsl_2.0.1.0_x64_"));
    assert_eq!(found.last_modified_date.as_deref(), Some("2026-12-20T10:00:00Z"));
}

#[test]
fn trusted_download_urls_and_release_asset_selection() {
    assert!(is_trusted_download_url(
        "https://github.com/suleymanibis/kapsul-desk/releases/download/v2.0.1-alpha/Kapsul-2.0.1-alpha-Portable.exe"
    ));
    assert!(is_trusted_download_url(
        "https://objects.githubusercontent.com/github-production-release-asset/123"
    ));
    assert!(!is_trusted_download_url("http://github.com/foo/bar.exe"));
    assert!(!is_trusted_download_url("https://evil.example.com/Kapsul.exe"));
    assert!(!is_trusted_download_url("https://github.com.evil.com/Kapsul.exe"));

    let assets = vec![
        GitHubReleaseAsset {
            name: "Kapsul-Setup-2.0.1-alpha.exe".into(),
            browser_download_url:
                "https://github.com/suleymanibis/kapsul-desk/releases/download/v2.0.1-alpha/Kapsul-Setup-2.0.1-alpha.exe"
                    .into(),
            size: 10_000_000,
            content_type: None,
        },
        GitHubReleaseAsset {
            name: "Kapsul-2.0.1-alpha-Portable.exe".into(),
            browser_download_url:
                "https://github.com/suleymanibis/kapsul-desk/releases/download/v2.0.1-alpha/Kapsul-2.0.1-alpha-Portable.exe"
                    .into(),
            size: 9_500_000,
            content_type: None,
        },
        GitHubReleaseAsset {
            name: "uninstall.exe".into(),
            browser_download_url:
                "https://github.com/suleymanibis/kapsul-desk/releases/download/v2.0.1-alpha/uninstall.exe"
                    .into(),
            size: 100_000,
            content_type: None,
        },
    ];

    assert_eq!(
        select_release_asset(&assets, UpdateInstallMode::Installer).unwrap().name,
        "Kapsul-Setup-2.0.1-alpha.exe"
    );
    assert_eq!(
        select_release_asset(&assets, UpdateInstallMode::Portable).unwrap().name,
        "Kapsul-2.0.1-alpha-Portable.exe"
    );
    // Policy 10.2.5: Store mode MUST NEVER select a GitHub release asset
    assert!(select_release_asset(&assets, UpdateInstallMode::Store).is_none());

    // Cross-mode safety: never hand Portable binary to Installer users or Setup to Portable users
    let portable_only = vec![assets[1].clone()];
    assert!(select_release_asset(&portable_only, UpdateInstallMode::Installer).is_none());
    let setup_only = vec![assets[0].clone()];
    assert!(select_release_asset(&setup_only, UpdateInstallMode::Portable).is_none());

    assert_eq!(sanitize_asset_filename("../../evil name?.exe"), "evil_name_.exe");
    assert_eq!(parse_content_range_start(Some("bytes 1024-2047/4096")), Some((1024, 4096)));
    assert_eq!(parse_content_range_start(Some("bytes 0-511/*")), Some((0, 0)));
    assert_eq!(parse_content_range_start(Some("invalid")), None);
}

#[test]
fn sha256sums_parser_exe_verifier_and_cache_cleanup() {
    // Include UTF-8 BOM to verify BOM-resilient SHA256SUMS parsing
    let sums = parse_sha256_sums(
        "\u{FEFF}# Release checksums\n\
         aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa  Kapsul-2.0.1-alpha-Portable.exe\n\
         BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB *release/Kapsul-Setup-2.0.1-alpha.exe\n",
    );
    assert_eq!(
        sums.get("kapsul-2.0.1-alpha-portable.exe").map(String::as_str),
        Some("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")
    );
    assert_eq!(
        sums.get("kapsul-setup-2.0.1-alpha.exe").map(String::as_str),
        Some("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb")
    );

    let dir = tempdir().unwrap();
    let good_exe = dir.path().join("Kapsul-2.0.1-alpha-Portable.exe");
    let payload = make_minimal_valid_pe(4096);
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

    // Malformed SHA-256 must fail closed (never silently pass)
    let malformed_sha = verify_windows_executable(
        &good_exe,
        Some(payload.len() as u64),
        1024,
        Some("not-a-valid-sha256"),
    );
    assert!(!malformed_sha.ok);

    // Raw MZ without valid PE signature must fail
    let mz_only = dir.path().join("mz_only.exe");
    let mut bad_pe = vec![0x90u8; 4096];
    bad_pe[0] = 0x4D;
    bad_pe[1] = 0x5A;
    fs::write(&mz_only, &bad_pe).unwrap();
    assert!(!verify_windows_executable(&mz_only, None, 1024, None).ok);

    // Wrong size must fail
    let bad_size = verify_windows_executable(&good_exe, Some(999_999), 1024, None);
    assert!(!bad_size.ok);

    // Non-MZ file must fail
    let not_exe = dir.path().join("fake.exe");
    fs::write(&not_exe, vec![0x50, 0x4B, 0x03, 0x04, 0, 0, 0, 0]).unwrap();
    let bad_mz = verify_windows_executable(&not_exe, None, 4, None);
    assert!(!bad_mz.ok);

    // Cache cleanup deletes older executables while keeping newer & kept file
    let old_exe = dir.path().join("Kapsul-1.9.18-Portable.exe");
    let newer_exe = dir.path().join("Kapsul-2.1.0-Portable.exe");
    fs::write(&old_exe, b"MZold").unwrap();
    fs::write(&newer_exe, b"MZnew").unwrap();

    let removed = cleanup_update_cache("2.0.1-alpha", dir.path(), Some("Kapsul-2.0.1-alpha-Portable.exe"));
    assert_eq!(removed, 1);
    assert!(!old_exe.exists());
    assert!(good_exe.exists());
    assert!(newer_exe.exists());
}

#[test]
fn ed25519_checksums_signature_verification_and_tamper_rejection() {
    // Embedded public key constant matches its hex representation and is a valid Ed25519 point.
    let decoded_pub = hex::decode(RELEASE_SIGNING_PUBLIC_KEY_HEX).expect("valid hex public key");
    assert_eq!(decoded_pub.as_slice(), &RELEASE_SIGNING_PUBLIC_KEY);
    VerifyingKey::from_bytes(&RELEASE_SIGNING_PUBLIC_KEY)
        .expect("embedded release public key must be valid Ed25519 point");

    // Deterministic test keypair
    let signing_key = SigningKey::from_bytes(&[0x42u8; 32]);
    let verifying_key = signing_key.verifying_key();
    let pub_bytes = verifying_key.to_bytes();

    let payload = b"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa  Kapsul-2.1.0-Portable.exe\r\n\
bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb  Kapsul-Setup-2.1.0.exe\r\n";

    let sig = signing_key.sign(payload);
    let sig_bytes = sig.to_bytes();
    let sig_b64 = format!("  {}\r\n", base64::engine::general_purpose::STANDARD.encode(sig_bytes));
    let sig_hex = format!("{}\n", hex::encode(sig_bytes));

    // Valid base64 and 128-char hex signatures both pass
    assert!(verify_checksums_signature(payload, &sig_b64, &pub_bytes).is_ok());
    assert!(verify_checksums_signature(payload, &sig_hex, &pub_bytes).is_ok());

    // 1-bit tampered SHA256SUMS.txt MUST fail
    let mut tampered_payload = payload.to_vec();
    tampered_payload[0] ^= 0x01;
    assert!(verify_checksums_signature(&tampered_payload, &sig_b64, &pub_bytes).is_err());

    // 1-bit tampered signature MUST fail
    let mut tampered_sig = sig_bytes;
    tampered_sig[63] ^= 0x01;
    let tampered_sig_b64 = base64::engine::general_purpose::STANDARD.encode(tampered_sig);
    assert!(verify_checksums_signature(payload, &tampered_sig_b64, &pub_bytes).is_err());

    // Wrong public key MUST fail (including against embedded release key)
    let other_key = SigningKey::from_bytes(&[0x99u8; 32]).verifying_key().to_bytes();
    assert!(verify_checksums_signature(payload, &sig_b64, &other_key).is_err());
    assert!(verify_release_checksums_signature(payload, &sig_b64).is_err());

    // Missing, empty, malformed, truncated, or oversized signatures MUST fail
    assert!(verify_checksums_signature(payload, "", &pub_bytes).is_err());
    assert!(verify_checksums_signature(payload, "   \r\n\t  ", &pub_bytes).is_err());
    assert!(verify_checksums_signature(payload, "not-valid-base64!!!", &pub_bytes).is_err());
    let short_b64 = base64::engine::general_purpose::STANDARD.encode(&sig_bytes[..32]);
    assert!(verify_checksums_signature(payload, &short_b64, &pub_bytes).is_err());
    let oversized = "A".repeat(MAX_SIGNATURE_BYTES + 1);
    assert!(verify_checksums_signature(payload, &oversized, &pub_bytes).is_err());
}

#[test]
fn sign_release_script_end_to_end_matches_rust_verifier() {
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let script_path = manifest_dir
        .join("..")
        .join("..")
        .join("scripts")
        .join("sign-release.mjs");
    assert!(
        script_path.is_file(),
        "sign-release.mjs not found at {}",
        script_path.display()
    );

    let dir = tempdir().unwrap();
    let sums_path = dir.path().join("SHA256SUMS.txt");
    let sig_path = dir.path().join("SHA256SUMS.txt.sig");
    let sample_sums = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef  Kapsul-2.1.0-Portable.exe\r\n\
fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210  Kapsul-Setup-2.1.0.exe\r\n";
    fs::write(&sums_path, sample_sums.as_bytes()).unwrap();

    // Generate an ephemeral Ed25519 keypair in Node, invoke sign-release.mjs via base64 PEM env,
    // and return ONLY the public key hex (private key never leaves the child process).
    let helper = r#"
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const [scriptPath, sumsPath, sigPath] = process.argv.slice(1);
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
const pubHex = publicKey.export({ type: 'spki', format: 'der' }).subarray(12).toString('hex');
const env = { ...process.env, KAPSUL_RELEASE_SIGNING_KEY: Buffer.from(pem, 'utf8').toString('base64') };
const res = spawnSync(process.execPath, [scriptPath, '--input', sumsPath, '--output', sigPath, '--public-key-hex', pubHex], {
  env,
  encoding: 'utf8',
});
if (res.status !== 0) {
  console.error(res.stderr || res.stdout);
  process.exit(res.status || 1);
}
process.stdout.write(pubHex);
"#;

    let output = Command::new("node")
        .arg("-e")
        .arg(helper)
        .arg(&script_path)
        .arg(&sums_path)
        .arg(&sig_path)
        .output()
        .expect("node must be available to run sign-release.mjs E2E test");
    assert!(
        output.status.success(),
        "sign-release.mjs E2E failed: {}",
        String::from_utf8_lossy(&output.stderr)
    );

    let pub_hex = String::from_utf8(output.stdout).unwrap();
    let pub_vec = hex::decode(pub_hex.trim()).expect("valid ephemeral public key hex");
    let pub_key: [u8; 32] = pub_vec.try_into().expect("32-byte public key");

    let raw_sums = fs::read(&sums_path).unwrap();
    let sig_text = fs::read_to_string(&sig_path).unwrap();

    // Rust verifier accepts the exact signature produced by scripts/sign-release.mjs
    verify_checksums_signature(&raw_sums, &sig_text, &pub_key)
        .expect("Rust verifier must accept Node sign-release.mjs signature");

    // 1-bit tamper on disk fails verification
    let mut tampered = raw_sums.clone();
    tampered[5] ^= 0x01;
    assert!(verify_checksums_signature(&tampered, &sig_text, &pub_key).is_err());
}
