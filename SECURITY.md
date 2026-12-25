# Security Policy

## Supported Versions

| Version | Supported |
| :--- | :--- |
| `2.0.x` (Rust / Tauri v2, latest stable) | Yes |
| `< 2.0.0` (legacy Electron) | No — please upgrade to `2.0.x` |

## Reporting a Vulnerability

Please **do not** open a public issue for security vulnerabilities — especially:

- File deletion, symlink/junction traversal, or protected path bypasses in Cleaner, Folder Organizer, or Move Executor
- Registry allowlist bypasses (`winreg-delete`)
- Vault `scrypt` hashing, recovery flow, or renderer secret exposure
- Updater verification, SHA-256 checks, or privilege escalation
- Tauri v2 capability/IPC boundary (`window.kapsul`) or external URL handling

Report privately via **GitHub Private Vulnerability Reporting**:  
https://github.com/suleymanibis/kapsul-desk/security/advisories/new

Include affected version, install type (Store, NSIS, or Portable), reproduction steps (using a temp directory), expected vs. actual behavior, and an optional JSON report from **About → Export Diagnostics**.

### Response Targets
- **Acknowledgement:** 72 hours
- **Triage:** 7 days
- **Fix & disclosure:** once a verified patch and regression test are ready

## Verifying Release Binaries

Every GitHub Release includes `SHA256SUMS.txt` covering Setup, Portable `.exe`, and Store `.appx`:

```powershell
Get-FileHash .\Kapsul-2.0.1-Portable.exe -Algorithm SHA256
```

Compare against `SHA256SUMS.txt` on the matching [GitHub Release](https://github.com/suleymanibis/kapsul-desk/releases).

## Security Design Summary

- **Native Rust + Tauri v2 Isolation:** Strict CSP (`script-src 'self'; object-src 'none'`), minimal capability ACL (`src-tauri/capabilities/`), single typed `window.kapsul` bridge, catalog-verified uninstalls, allowlisted external URLs, and zero runtime `powershell.exe`, `reg.exe`, `tasklist`, or dynamic C#.
- **Destructive Guardrails:** Recycle Bin default; explicit confirmation for Permanent Delete and Secure Shred. Blocks `\\?\`/`\\.\` prefixes, system roots, `.git`, symlinks, and NTFS junctions across all file-mutation modules.
- **ReDoS & Registry Safety:** Linear-time Rust `regex` engine and default-deny HKCU MRU allowlist (`is_protected_registry_path`).
- **Database & SSD Notices:** `SQLite VACUUM` (`rusqlite`) lives under **Advanced** and defaults off. Secure Shred cannot guarantee physical erasure on SSD/NVMe due to TRIM/wear-leveling; this is disclosed in the UI.
- **Zero Telemetry:** No accounts, analytics, or crash telemetry. Optional endpoints: [README.md](README.md#network--privacy).
