# Security Policy

## Supported Versions

| Version | Supported |
| :--- | :--- |
| `2.1.x` (Rust / Tauri v2, latest stable) | Yes |
| `< 2.1.0` | No — please upgrade to `2.1.x` |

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

Every GitHub Release includes `SHA256SUMS.txt` (covering Setup, Portable `.exe`, and Store `.appx`) and an Ed25519 detached signature `SHA256SUMS.txt.sig` verified fail-closed by the built-in updater against the embedded public key:

```text
Ed25519 Public Key (32-byte hex):
f378e98d7e508c70a7184c470ff4e27c27eef8ed85acd0c39a41295e87798f86
```

1. Verify the file's SHA-256 hash against `SHA256SUMS.txt` on the matching [GitHub Release](https://github.com/suleymanibis/kapsul-desk/releases):

```powershell
Get-FileHash .\Kapsul-2.1.3-Portable.exe -Algorithm SHA256
```

2. Verify `SHA256SUMS.txt.sig` (base64 Ed25519 signature over raw `SHA256SUMS.txt` bytes) with Node.js 22+:

```powershell
node -e "const fs=require('fs'),c=require('crypto');const spki=Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),Buffer.from('f378e98d7e508c70a7184c470ff4e27c27eef8ed85acd0c39a41295e87798f86','hex')]);const pub=c.createPublicKey({key:spki,format:'der',type:'spki'});const ok=c.verify(null,fs.readFileSync('SHA256SUMS.txt'),pub,Buffer.from(fs.readFileSync('SHA256SUMS.txt.sig','utf8').trim(),'base64'));console.log('Ed25519 valid:',ok);process.exit(ok?0:1)"
```

## Security Design Summary

- **Native Rust + Tauri v2 Isolation:** Strict CSP (`script-src 'self'; object-src 'none'`), minimal capability ACL (`src-tauri/capabilities/default.json` restricted to `core:default` and `core:window:allow-start-dragging` — no direct frontend `opener:default` or `dialog:default`), single typed `window.kapsul` bridge, catalog-verified app launches, uninstalls, and leftover install-location exceptions, canonical unlocked-group membership checks for item open/reveal, allowlisted external URLs, fail-closed vault password verification, and zero runtime `powershell.exe`, `reg.exe`, `tasklist`, or dynamic C#.
- **Signed Release Updates:** Built-in updater requires both `SHA256SUMS.txt` and `SHA256SUMS.txt.sig` over hop-by-hop trusted HTTPS hosts, enforces strict RFC 8032 Ed25519 verification over raw `SHA256SUMS.txt` bytes before trusting any SHA-256 hash, stages downloads in a per-user `%LOCALAPPDATA%\kapsul-desk\updates` cache with canonical path checks, and serializes installer execution under an atomic `Installing` lock.
- **Destructive Guardrails & 8.3 Short-Path Guard:** Recycle Bin default (with absolute-path enforcement and rejection reporting in `SHFileOperationW`); 1-hour default safety buffer on temp directories (opt-in recent-file toggle); explicit confirmation for Permanent Delete and Secure Shred. Blocks Win32 device/volume namespace paths (`\\?\Volume{...}`, `\\?\GlobalRoot\...`, `\\.\` devices), `\\?\`/`\\.\` bypasses, 8.3 short-path aliases (`GetLongPathNameW` + ancestor expansion), single-segment filename traversal and `root_path` escape in `move_executor`, system roots, `.git`, symlinks, and NTFS junctions across all file-mutation modules. Windows subdirectory traversal is strictly allowlisted to `Temp`, `Logs\CBS`, and `Logs\DISM` only.
- **ReDoS, Rule Sanitization & Registry Safety:** Linear-time Rust `regex` engine, linear-time frontend Markdown link parser (`MarkdownNotes.tsx`), custom JSON cleaner rule key sanitization, and default-deny HKCU MRU allowlist (`is_protected_registry_path`).
- **Database & SSD Notices:** `SQLite VACUUM` (`rusqlite`) lives under **Advanced** and defaults off. Secure Shred cannot guarantee physical erasure on SSD/NVMe due to TRIM/wear-leveling; this is disclosed in the UI.
- **Zero Telemetry:** No accounts, analytics, or crash telemetry. Optional endpoints: [README.md](README.md#network--privacy).
