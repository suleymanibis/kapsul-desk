# Security Policy

## Supported Versions

Security fixes are released on the latest `1.9.x` line (GitHub Releases & Microsoft Store):

| Version | Supported |
| :--- | :--- |
| `1.9.x` (latest) | Yes |
| `< 1.9.0` | No — please upgrade to the latest release |

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities, especially issues involving:

- File deletion, symlink/junction traversal, or protected path bypasses in Cleaner, Folder Organizer, or Move Executor
- Registry allowlist bypasses (`winreg-delete`)
- Vault password hashing (`scrypt`), recovery flow, or renderer secret exposure
- Auto-updater download verification, SHA-256 checksum checks, or privilege escalation
- Preload/IPC boundary (`contextIsolation` / `window.kapsul`) or external URL handling

### How to Report Privately

1. Use **GitHub Private Vulnerability Reporting** under the repository's **Security → Advisories → Report a vulnerability** tab:  
   https://github.com/suleymanibis/kapsul-desk/security/advisories/new
2. Include:
   - Affected Kapsül version and install type (Microsoft Store, NSIS Installer, or Portable)
   - Steps to reproduce (or a minimal proof-of-concept using a temporary directory)
   - Expected vs. actual behavior and potential impact
   - Optional privacy-safe diagnostics JSON exported via **About → Export Diagnostics**

### Response Targets

- **Initial acknowledgement:** within 72 hours
- **Triage & severity assessment:** within 7 days
- **Fix & coordinated disclosure:** as soon as a verified patch and regression test are ready

## Verifying Release Binaries

Every GitHub Release ships a `SHA256SUMS.txt` file covering the NSIS Installer, Portable `.exe`, and Microsoft Store `.appx`. Verify before running:

```powershell
Get-FileHash .\Kapsul-Setup-1.9.17.exe -Algorithm SHA256
```

Compare the output against `SHA256SUMS.txt` on the corresponding [GitHub Release](https://github.com/suleymanibis/kapsul-desk/releases).

## Security & Safety Design Summary

- **Electron isolation:** `contextIsolation: true`, `nodeIntegration: false`, single typed preload bridge (`window.kapsul`).
- **Destructive operation guardrails:** Recycle Bin is the default deletion mode; Permanent Delete and Secure Shred require explicit confirmation. Extended-length/device path prefixes (`\\?\`, `\\.\`), system roots, `.git` metadata, and symlinks/Windows junctions are blocked across Cleaner, Folder Organizer, Subfolder Manager, and Move Executor.
- **Registry allowlist:** Default-deny HKCU MRU allowlist (`isProtectedRegistryPath`).
- **Database operations:** SQLite `VACUUM` is placed under **Advanced** and disabled by default.
- **Secure Shred disclosure:** Overwriting does not guarantee irreversible physical erasure on SSD/NVMe drives due to wear-leveling and TRIM; this limitation is surfaced directly in the UI.
- **Zero telemetry:** No accounts, analytics, or crash telemetry. Optional network endpoints are documented in [README.md](README.md#network--privacy).
