use rand::TryRng;
use rand::rngs::SysRng;
use scrypt::{Params, scrypt};
use subtle::ConstantTimeEq;
use thiserror::Error;

/// Fills `buf` from the OS cryptographic RNG (`rand 0.10` `SysRng`).
pub(crate) fn fill_os_random(buf: &mut [u8]) {
    SysRng
        .try_fill_bytes(buf)
        .expect("OS cryptographic RNG unavailable");
}

/// Exact recovery alphabet used by `electron/services/desktopGroupManager.ts`.
pub const RECOVERY_ALPHABET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/// Node.js `crypto.scryptSync(password, salt, 32)` default parameters:
/// `N = 16384 (2^14)`, `r = 8`, `p = 1`, `keylen = 32`.
const SCRYPT_LOG_N: u8 = 14;
const SCRYPT_R: u32 = 8;
const SCRYPT_P: u32 = 1;
const SCRYPT_KEY_LEN: usize = 32;

#[derive(Debug, Error)]
pub enum CryptoError {
    #[error("invalid scrypt parameters")]
    InvalidParams,
    #[error("scrypt derivation failed")]
    DerivationFailed,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PasswordHashPair {
    pub hash: String,
    pub salt: String,
}

/// Generates a one-time recovery key formatted as `KPS-XXXX-XXXX-XXXX`.
pub fn generate_recovery_key() -> String {
    let mut bytes = [0u8; 12];
    fill_os_random(&mut bytes);
    let chars: String = bytes
        .iter()
        .map(|&b| RECOVERY_ALPHABET[(b as usize) % RECOVERY_ALPHABET.len()] as char)
        .collect();
    format!("KPS-{}-{}-{}", &chars[0..4], &chars[4..8], &chars[8..12])
}

/// Mirrors `normalizeRecoverySecret`: trim, uppercase, remove all whitespace.
pub fn normalize_recovery_secret(secret: &str) -> String {
    secret
        .trim()
        .to_uppercase()
        .chars()
        .filter(|c| !c.is_whitespace())
        .collect()
}

/// Turkish-safe lowercase conversion matching `toLocaleLowerCase('tr-TR').replace(/\u0307/g, '')`.
pub fn turkish_lowercase(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            'I' => out.push('ı'),
            'İ' => out.push('i'),
            '\u{0307}' => {}
            other => {
                for lower in other.to_lowercase() {
                    if lower != '\u{0307}' {
                        out.push(lower);
                    }
                }
            }
        }
    }
    out
}

/// Mirrors `normalizeSecurityAnswer`:
/// `(answer || '').trim().toLocaleLowerCase('tr-TR').replace(/\u0307/g, '').replace(/\s+/g, ' ')`.
pub fn normalize_security_answer(answer: &str) -> String {
    let lowered = turkish_lowercase(answer.trim());
    lowered.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Hashes a password/secret with Node.js-compatible `scryptSync(password, saltHex, 32)`.
/// IMPORTANT: Like Node.js `crypto.scryptSync`, `saltHex` is passed as UTF-8 bytes of the hex string,
/// NOT hex-decoded bytes.
pub fn hash_group_password(
    password: &str,
    salt_hex: Option<&str>,
) -> Result<PasswordHashPair, CryptoError> {
    let salt = match salt_hex {
        Some(s) if !s.is_empty() => s.to_string(),
        _ => {
            let mut salt_bytes = [0u8; 16];
            fill_os_random(&mut salt_bytes);
            hex::encode(salt_bytes)
        }
    };

    let params =
        Params::new(SCRYPT_LOG_N, SCRYPT_R, SCRYPT_P, SCRYPT_KEY_LEN).map_err(|_| CryptoError::InvalidParams)?;
    let mut output = [0u8; SCRYPT_KEY_LEN];
    scrypt(password.as_bytes(), salt.as_bytes(), &params, &mut output)
        .map_err(|_| CryptoError::DerivationFailed)?;

    Ok(PasswordHashPair {
        hash: hex::encode(output),
        salt,
    })
}

/// Constant-time verification of a password/secret against a Node.js or Rust `scrypt` hash/salt pair.
pub fn verify_group_password(password: &str, hash_hex: &str, salt_hex: &str) -> bool {
    if password.is_empty() || hash_hex.is_empty() || salt_hex.is_empty() {
        return false;
    }

    let Ok(expected) = hex::decode(hash_hex) else {
        return false;
    };
    if expected.len() != SCRYPT_KEY_LEN {
        return false;
    }

    let Ok(params) = Params::new(SCRYPT_LOG_N, SCRYPT_R, SCRYPT_P, SCRYPT_KEY_LEN) else {
        return false;
    };
    let mut derived = [0u8; SCRYPT_KEY_LEN];
    if scrypt(password.as_bytes(), salt_hex.as_bytes(), &params, &mut derived).is_err() {
        return false;
    }

    bool::from(derived.ct_eq(&expected))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Golden vectors produced verbatim by Node.js 22 `crypto.scryptSync(p, s, 32).toString('hex')`
    /// matching `electron/services/desktopGroupManager.ts`.
    const NODE_GOLDEN_VECTORS: &[(&str, &str, &str)] = &[
        (
            "test-password-123",
            "0123456789abcdef0123456789abcdef",
            "adc5010e087f548f339d088567e44bce910a436f02a07205624fb707b76d10c2",
        ),
        (
            "Şifre!2026_Kapsül",
            "deadbeefcafebabe0011223344556677",
            "b7dbdc45989570add60b079a288d0332930a2b5e78757c2b4901647fea21a00f",
        ),
        (
            "KPS-ABCD-2345-WXYZ",
            "aabbccddeeff00112233445566778899",
            "3fb955f9d5199a4cf07e10c8cea64ad10ef17d3121ce5066e36bdd0c63ffb009",
        ),
        (
            "istanbul kadıköy",
            "11223344556677889900aabbccddeeff",
            "8234f04484770eb59c6c0f4edd8a26182524853939c05270a0d27a68757aec9b",
        ),
    ];

    #[test]
    fn matches_nodejs_scrypt_golden_vectors_byte_for_byte() {
        for &(password, salt, expected_hash) in NODE_GOLDEN_VECTORS {
            let derived = hash_group_password(password, Some(salt)).expect("scrypt should succeed");
            assert_eq!(derived.salt, salt);
            assert_eq!(derived.hash, expected_hash, "mismatch for password: {password}");
            assert!(verify_group_password(password, expected_hash, salt));
            assert!(!verify_group_password("wrong-password", expected_hash, salt));
        }
    }

    #[test]
    fn rejects_empty_or_malformed_inputs() {
        assert!(!verify_group_password("", "aa", "bb"));
        assert!(!verify_group_password("pass", "", "bb"));
        assert!(!verify_group_password("pass", "not-hex", "0123456789abcdef"));
        assert!(!verify_group_password("pass", "abcd", "0123456789abcdef"));
    }

    #[test]
    fn generates_valid_recovery_keys_and_normalizes_secrets() {
        let key = generate_recovery_key();
        assert_eq!(key.len(), 18);
        assert!(key.starts_with("KPS-"));
        assert_eq!(key.as_bytes()[8], b'-');
        assert_eq!(key.as_bytes()[13], b'-');
        for part in key[4..].split('-') {
            assert_eq!(part.len(), 4);
            assert!(part.bytes().all(|b| RECOVERY_ALPHABET.contains(&b)));
        }

        assert_eq!(
            normalize_recovery_secret("  kps-ab cd-2345-wxyz "),
            "KPS-ABCD-2345-WXYZ"
        );
    }

    #[test]
    fn normalizes_turkish_security_answers_compatibly() {
        assert_eq!(
            normalize_security_answer("  İSTANBUL   KADIKÖY  "),
            "istanbul kadıköy"
        );
        assert_eq!(
            normalize_security_answer("IĞDIR\t\nİZMİR"),
            "ığdır izmir"
        );
        // Verify normalized answer matches the Node golden vector hash!
        let normalized = normalize_security_answer("  İSTANBUL   KADIKÖY ");
        assert!(verify_group_password(
            &normalized,
            "8234f04484770eb59c6c0f4edd8a26182524853939c05270a0d27a68757aec9b",
            "11223344556677889900aabbccddeeff"
        ));
    }

    #[test]
    fn random_salt_round_trip() {
        let pair = hash_group_password("MyVault#42", None).expect("hash");
        assert_eq!(pair.salt.len(), 32);
        assert_eq!(pair.hash.len(), 64);
        assert!(verify_group_password("MyVault#42", &pair.hash, &pair.salt));
    }
}
