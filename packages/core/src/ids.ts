/**
 * Identifier generation.
 *
 * IDs are minted on the *client* so a newly dropped neuron has a stable
 * identity before the network round-trip completes — that is what lets you
 * connect two notes a quarter-second after creating them, offline.
 */

const HEX = '0123456789abcdef';

function randomBytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  const g = globalThis.crypto;
  if (g?.getRandomValues) {
    g.getRandomValues(out);
    return out;
  }
  // Deliberately loud: a silent Math.random() fallback would produce colliding
  // IDs in exactly the environments we care most about.
  throw new Error('No CSPRNG available: crypto.getRandomValues is required.');
}

/** RFC 4122 version 4 UUID. */
export function uuid(): string {
  const b = randomBytes(16);
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  let s = '';
  for (let i = 0; i < 16; i++) {
    if (i === 4 || i === 6 || i === 8 || i === 10) s += '-';
    s += HEX[b[i]! >> 4]! + HEX[b[i]! & 0x0f]!;
  }
  return s;
}

const SLUG_ALPHABET = 'abcdefghijkmnopqrstuvwxyz23456789'; // no l/1/0/o — read aloud safely

/** URL-safe share slug. 22 chars of this alphabet ≈ 110 bits of entropy. */
export function shareSlug(length = 22): string {
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += SLUG_ALPHABET[bytes[i]! % SLUG_ALPHABET.length]!;
  }
  return out;
}

/** Monotonic-ish local op id for the offline queue. Not globally unique-safe. */
export function opId(): string {
  return `${Date.now().toString(36)}-${uuid().slice(0, 8)}`;
}
