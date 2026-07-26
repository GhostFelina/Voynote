import * as ExpoCrypto from 'expo-crypto';

import { setCryptoProvider } from '@voynote/core';

/**
 * WebCrypto for React Native.
 *
 * `packages/core/src/crypto.ts` is written against the standard `SubtleCrypto`
 * interface, which browsers and Node provide natively. Hermes does not. This
 * module supplies what is missing so the *same* encryption code runs on all
 * three platforms — a second implementation for mobile would be a second
 * chance to get end-to-end encryption subtly wrong.
 *
 * ### What is real and what is not
 *
 * `getRandomValues` is genuinely secure: `expo-crypto` bridges to the
 * platform CSPRNG (`SecRandomCopyBytes` on iOS, `SecureRandom` on Android).
 *
 * `subtle` is **not** implemented here. PBKDF2 at 600,000 iterations and
 * AES-256-GCM in pure JavaScript on Hermes would take seconds per note and
 * drain the battery doing it. The correct answer is a native module —
 * `react-native-quick-crypto`, which binds OpenSSL — installed by the app
 * before anything calls into `@voynote/core`'s crypto.
 *
 * Until that module is wired up, locking a note on mobile fails loudly with a
 * clear message rather than silently falling back to something weaker. A
 * quiet downgrade in a security path is worse than an outage: the user would
 * believe their note was protected when it was not.
 */

/** Set once the native crypto backend is installed. */
let subtleBackend: SubtleCrypto | null = null;

/**
 * Register a native `SubtleCrypto` implementation.
 *
 * Call this from `app/_layout.tsx` after installing the native module:
 *
 * ```ts
 * import { install } from 'react-native-quick-crypto';
 * install();
 * registerSubtle(globalThis.crypto.subtle);
 * ```
 */
export function registerSubtle(subtle: SubtleCrypto): void {
  subtleBackend = subtle;
  applyProvider();
}

const unavailable = new Proxy({} as SubtleCrypto, {
  get(_target, property) {
    return () => {
      throw new Error(
        `crypto.subtle.${String(property)} is unavailable on this device. ` +
          'Install a native WebCrypto backend and call registerSubtle() before ' +
          'locking or unlocking notes. Voynote will not fall back to a weaker ' +
          'cipher.',
      );
    };
  },
});

function applyProvider(): void {
  setCryptoProvider({
    subtle: subtleBackend ?? unavailable,
    getRandomValues: <T extends ArrayBufferView>(array: T): T => {
      // `expo-crypto` fills the buffer in place and returns it.
      return ExpoCrypto.getRandomValues(array as unknown as Uint8Array) as unknown as T;
    },
  });
}

/**
 * Install the provider.
 *
 * Called once at app startup, before any screen renders. Doing it lazily would
 * mean the first note to need randomness races the install.
 */
export function installCrypto(): void {
  // A native backend may already have patched the global — prefer it.
  const global = globalThis.crypto as Crypto | undefined;
  if (global?.subtle) subtleBackend = global.subtle;
  applyProvider();
}

/** Whether locking a note will work on this device right now. */
export function isEncryptionAvailable(): boolean {
  return subtleBackend !== null;
}
