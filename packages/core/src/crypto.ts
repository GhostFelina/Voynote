/**
 * End-to-end encryption for "locked" notes.
 *
 * Threat model: the server (Supabase/Postgres, its backups, and anyone with
 * database access including us) must not be able to read a locked note. The
 * passphrase never leaves the device, and the derived key is never persisted —
 * it lives in memory for the duration of the unlocked session only.
 *
 * Construction: PBKDF2-SHA256 (600k iterations, per-note 16-byte salt) →
 * AES-256-GCM (12-byte IV, unique per encryption). GCM gives us authenticated
 * encryption, so tampering with a stored envelope fails loudly on decrypt
 * rather than yielding garbage plaintext.
 *
 * The 600k iteration count follows OWASP's 2023+ PBKDF2-SHA256 guidance. It is
 * stored *in the envelope*, so we can raise it later without stranding rows
 * that were written under the old cost.
 *
 * Platform note: this module targets the standard WebCrypto `SubtleCrypto`
 * interface. Browsers and Node ≥ 20 provide it natively. React Native does not,
 * so the mobile app installs a polyfill at startup and calls `setCryptoProvider`
 * — see `apps/mobile/src/lib/crypto-polyfill.ts`.
 */
import type { EncryptedEnvelope } from './types';

/* ------------------------------------------------------------------ */
/* Provider injection                                                  */
/* ------------------------------------------------------------------ */

export interface CryptoProvider {
  subtle: SubtleCrypto;
  getRandomValues<T extends ArrayBufferView>(array: T): T;
}

let provider: CryptoProvider | null = null;

/** Point the module at a non-global WebCrypto implementation (React Native). */
export function setCryptoProvider(next: CryptoProvider): void {
  provider = next;
}

function getCrypto(): CryptoProvider {
  if (provider) return provider;
  const g = globalThis.crypto;
  if (!g?.subtle) {
    throw new VoynoteCryptoError(
      'crypto_unavailable',
      'WebCrypto is not available. Call setCryptoProvider() before encrypting.',
    );
  }
  return g as unknown as CryptoProvider;
}

export class VoynoteCryptoError extends Error {
  constructor(
    readonly code: 'crypto_unavailable' | 'wrong_passphrase' | 'corrupt_envelope' | 'weak_passphrase',
    message: string,
  ) {
    super(message);
    this.name = 'VoynoteCryptoError';
  }
}

/* ------------------------------------------------------------------ */
/* Parameters                                                          */
/* ------------------------------------------------------------------ */

export const PBKDF2_ITERATIONS = 600_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const KEY_BITS = 256;

/* ------------------------------------------------------------------ */
/* base64 helpers (no Buffer — must work in browsers and RN alike)     */
/* ------------------------------------------------------------------ */

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  // Chunked so we never blow the argument limit on large payloads.
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

export function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

/* ------------------------------------------------------------------ */
/* Key derivation                                                      */
/* ------------------------------------------------------------------ */

async function deriveKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number,
): Promise<CryptoKey> {
  const { subtle } = getCrypto();
  const material = await subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase.normalize('NFKC')),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: KEY_BITS },
    false,
    ['encrypt', 'decrypt'],
  );
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

/**
 * Encrypt an arbitrary JSON-serialisable value into a storable envelope.
 *
 * Each call generates a fresh salt *and* a fresh IV. Reusing an IV under the
 * same key would break GCM catastrophically, so this is never configurable.
 */
export async function encryptJson(
  value: unknown,
  passphrase: string,
  options: { hint?: string; iterations?: number } = {},
): Promise<EncryptedEnvelope> {
  assertPassphraseStrength(passphrase);

  const crypto = getCrypto();
  const iterations = options.iterations ?? PBKDF2_ITERATIONS;
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const key = await deriveKey(passphrase, salt, iterations);

  const plaintext = new TextEncoder().encode(JSON.stringify(value));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    plaintext as BufferSource,
  );

  return {
    v: 1,
    alg: 'AES-GCM-256',
    kdf: 'PBKDF2-SHA256',
    iterations,
    salt: toBase64(salt),
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(ciphertext)),
    ...(options.hint ? { hint: options.hint } : {}),
  };
}

/**
 * Decrypt an envelope produced by {@link encryptJson}.
 *
 * A wrong passphrase surfaces as `wrong_passphrase` rather than a raw
 * `OperationError`, because GCM authentication failure is indistinguishable
 * from tampering and both should tell the user the same thing.
 */
export async function decryptJson<T = unknown>(
  envelope: EncryptedEnvelope,
  passphrase: string,
): Promise<T> {
  if (envelope.v !== 1 || envelope.alg !== 'AES-GCM-256') {
    throw new VoynoteCryptoError('corrupt_envelope', `Unsupported envelope: v${envelope.v}`);
  }

  const crypto = getCrypto();
  let salt: Uint8Array;
  let iv: Uint8Array;
  let ciphertext: Uint8Array;
  try {
    salt = fromBase64(envelope.salt);
    iv = fromBase64(envelope.iv);
    ciphertext = fromBase64(envelope.ciphertext);
  } catch {
    throw new VoynoteCryptoError('corrupt_envelope', 'Envelope is not valid base64.');
  }

  const key = await deriveKey(passphrase, salt, envelope.iterations);

  let plaintext: ArrayBuffer;
  try {
    plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ciphertext as BufferSource,
    );
  } catch {
    throw new VoynoteCryptoError('wrong_passphrase', 'Wrong passphrase, or the note was altered.');
  }

  return JSON.parse(new TextDecoder().decode(plaintext)) as T;
}

/* ------------------------------------------------------------------ */
/* Passphrase quality                                                  */
/* ------------------------------------------------------------------ */

/**
 * Rough strength estimate, 0–4, in the spirit of zxcvbn but dependency-free.
 *
 * This is guidance shown in the UI, not a gate — we only *block* passphrases
 * that are trivially short, because a user locking their own diary is entitled
 * to make that call.
 */
export function passphraseStrength(passphrase: string): {
  score: 0 | 1 | 2 | 3 | 4;
  bits: number;
} {
  const len = passphrase.length;
  let pool = 0;
  if (/[a-z]/.test(passphrase)) pool += 26;
  if (/[A-Z]/.test(passphrase)) pool += 26;
  if (/[0-9]/.test(passphrase)) pool += 10;
  if (/[^a-zA-Z0-9]/.test(passphrase)) pool += 33;

  let bits = len > 0 && pool > 0 ? Math.round(len * Math.log2(pool)) : 0;

  // Penalise obvious patterns: repeats and straight runs.
  if (/(.)\1{2,}/.test(passphrase)) bits -= 12;
  if (/(?:012|123|234|345|456|567|678|789|abc|qwe|asd)/i.test(passphrase)) bits -= 16;
  bits = Math.max(0, bits);

  const score = bits < 28 ? 0 : bits < 40 ? 1 : bits < 60 ? 2 : bits < 80 ? 3 : 4;
  return { score: score as 0 | 1 | 2 | 3 | 4, bits };
}

function assertPassphraseStrength(passphrase: string): void {
  if (passphrase.length < 8) {
    throw new VoynoteCryptoError(
      'weak_passphrase',
      'Passphrase must be at least 8 characters long.',
    );
  }
}

/* ------------------------------------------------------------------ */
/* Non-secret hashing                                                  */
/* ------------------------------------------------------------------ */

/** SHA-256 hex digest. Used for share-link slugs and content de-duplication. */
export async function sha256Hex(input: string): Promise<string> {
  const { subtle } = getCrypto();
  const digest = await subtle.digest('SHA-256', new TextEncoder().encode(input) as BufferSource);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
