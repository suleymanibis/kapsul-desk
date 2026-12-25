#!/usr/bin/env node
/**
 * Ed25519 release checksums signer and self-verifier (pure Node 22 node:crypto, zero deps).
 *
 * Signs the exact raw bytes of `release/SHA256SUMS.txt` using the PKCS#8 Ed25519 private key
 * provided in `KAPSUL_RELEASE_SIGNING_KEY` (raw PEM or base64-encoded PEM), writes the
 * standard base64 64-byte signature to `release/SHA256SUMS.txt.sig`, and immediately
 * re-reads and verifies the signature against the embedded Ed25519 public key.
 *
 * NEVER logs or echoes any private key material.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const RELEASE_SIGNING_PUBLIC_KEY_HEX =
  'f378e98d7e508c70a7184c470ff4e27c27eef8ed85acd0c39a41295e87798f86';

const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');
const MAX_CHECKSUM_BYTES = 64 * 1024;

function parseArgs(argv) {
  let inputPath = path.resolve('release', 'SHA256SUMS.txt');
  let outputPath = null;
  let publicKeyHex = RELEASE_SIGNING_PUBLIC_KEY_HEX;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--input' && i + 1 < argv.length) {
      inputPath = path.resolve(argv[++i]);
    } else if (arg === '--output' && i + 1 < argv.length) {
      outputPath = path.resolve(argv[++i]);
    } else if (arg === '--public-key-hex' && i + 1 < argv.length) {
      publicKeyHex = argv[++i].trim();
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        'Usage: node scripts/sign-release.mjs [--input <SHA256SUMS.txt>] [--output <SHA256SUMS.txt.sig>] [--public-key-hex <64-hex>]'
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown or incomplete argument: ${arg}`);
    }
  }

  return {
    inputPath,
    outputPath: outputPath ?? `${inputPath}.sig`,
    publicKeyHex,
  };
}

function loadPrivateKeyFromEnv(rawValue) {
  if (!rawValue || !rawValue.trim()) {
    throw new Error('Missing KAPSUL_RELEASE_SIGNING_KEY environment variable.');
  }

  const trimmed = rawValue.trim();
  let pemText = null;

  if (trimmed.includes('-----BEGIN')) {
    pemText = trimmed.replace(/\\n/g, '\n').replace(/\r\n/g, '\n');
  } else {
    const decoded = Buffer.from(trimmed, 'base64').toString('utf8').trim();
    if (decoded.includes('-----BEGIN')) {
      pemText = decoded.replace(/\r\n/g, '\n');
    }
  }

  if (!pemText) {
    throw new Error(
      'KAPSUL_RELEASE_SIGNING_KEY is neither a valid PEM nor a base64-encoded PEM.'
    );
  }

  let privateKey;
  try {
    privateKey = crypto.createPrivateKey({ key: pemText, format: 'pem' });
  } catch {
    throw new Error('Failed to parse KAPSUL_RELEASE_SIGNING_KEY as a valid Ed25519 private key.');
  }

  if (privateKey.asymmetricKeyType !== 'ed25519') {
    throw new Error(
      `Expected Ed25519 private key, got '${privateKey.asymmetricKeyType ?? 'unknown'}'.`
    );
  }

  return privateKey;
}

function publicKeyFromRawHex(hexStr) {
  const clean = hexStr.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(clean)) {
    throw new Error('Expected 64-character hex Ed25519 public key.');
  }
  const rawPub = Buffer.from(clean, 'hex');
  const spkiDer = Buffer.concat([ED25519_SPKI_PREFIX, rawPub]);
  return crypto.createPublicKey({ key: spkiDer, format: 'der', type: 'spki' });
}

function main() {
  const { inputPath, outputPath, publicKeyHex } = parseArgs(process.argv.slice(2));

  if (!fs.existsSync(inputPath)) {
    throw new Error(`Checksums file not found: ${inputPath}`);
  }

  const checksumsBytes = fs.readFileSync(inputPath);
  if (checksumsBytes.length === 0) {
    throw new Error(`Checksums file is empty: ${inputPath}`);
  }
  if (checksumsBytes.length > MAX_CHECKSUM_BYTES) {
    throw new Error(
      `Checksums file exceeds ${MAX_CHECKSUM_BYTES} bytes (${checksumsBytes.length} bytes).`
    );
  }

  const privateKey = loadPrivateKeyFromEnv(process.env.KAPSUL_RELEASE_SIGNING_KEY);
  const expectedPublicKey = publicKeyFromRawHex(publicKeyHex);

  // Verify the provided private key corresponds to the expected embedded public key
  // before writing any signature file.
  const derivedPublicDer = crypto
    .createPublicKey(privateKey)
    .export({ type: 'spki', format: 'der' });
  const expectedPublicDer = expectedPublicKey.export({ type: 'spki', format: 'der' });
  if (!derivedPublicDer.equals(expectedPublicDer)) {
    throw new Error(
      'Signing key mismatch: KAPSUL_RELEASE_SIGNING_KEY does not match the embedded release public key.'
    );
  }

  const signatureBytes = crypto.sign(null, checksumsBytes, privateKey);
  if (signatureBytes.length !== 64) {
    throw new Error(`Unexpected Ed25519 signature length: ${signatureBytes.length}`);
  }

  const signatureBase64 = signatureBytes.toString('base64');
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${signatureBase64}\n`, { encoding: 'utf8' });

  // Immediately re-read both files from disk and self-verify against the embedded public key.
  const diskData = fs.readFileSync(inputPath);
  const diskSigText = fs.readFileSync(outputPath, 'utf8').trim();
  const diskSigBytes = Buffer.from(diskSigText, 'base64');

  const verified =
    diskSigBytes.length === 64 &&
    diskSigBytes.toString('base64') === diskSigText &&
    crypto.verify(null, diskData, expectedPublicKey, diskSigBytes);

  if (!verified) {
    try {
      fs.unlinkSync(outputPath);
    } catch {
      // Ignore cleanup failure
    }
    throw new Error('Self-verification of generated Ed25519 signature failed.');
  }

  console.log(
    `Signed ${path.basename(inputPath)} (${diskData.length} bytes) -> ${path.basename(outputPath)} [Ed25519 verified against ${publicKeyHex.slice(0, 16)}...]`
  );
}

try {
  main();
} catch (err) {
  console.error(`sign-release error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
