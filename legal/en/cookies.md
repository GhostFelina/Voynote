---
title: Cookie Policy
version: 1.0.0
effective: 2026-07-27
lastUpdated: 2026-07-27
locale: en
authoritative: true
---

# Cookie Policy

**Effective 27 July 2026 · Version 1.0.0**

Voynote sets three cookies. Two are required for the service to function at all,
and one remembers your language. Nothing else runs unless you switch it on.

There is no cookie wall, because there is nothing to negotiate about the two
that are strictly necessary — and under GDPR art. 5(3) of the ePrivacy Directive
and KVKK, strictly necessary cookies do not require consent.

---

## What we set

| Name | Purpose | Type | Lifetime | Consent needed |
| --- | --- | --- | --- | --- |
| `sb-<project>-auth-token` | Keeps you signed in. Set by Supabase Auth, HttpOnly and Secure | Strictly necessary | 1 hour, refreshed while active | No |
| `sb-<project>-auth-token-code-verifier` | PKCE verifier during sign-in. Deleted immediately after | Strictly necessary | Minutes | No |
| `voynote_locale` | Remembers which of the ten languages you chose | Preference | 1 year | No — it stores only a language code you selected |

That is the complete list. We do not set analytics, advertising, or
fingerprinting cookies, and we do not embed third-party scripts that set their
own.

---

## Optional storage, off by default

| Feature | What it stores | Where | Default |
| --- | --- | --- | --- |
| Anonymous usage statistics | Counts of which features were used. Never note contents, never an identifier that follows you | Our own servers | **Off** |
| Offline cache | Your boards and notes, so the app works without a connection | `IndexedDB` on your device, never sent anywhere | On, and clearable from Settings |

Usage statistics are opt-in and can be turned off again at any time in
**Settings → Privacy**. Turning them off stops collection immediately.

---

## Local storage vs cookies

The offline cache uses `IndexedDB`, not cookies. It is not transmitted to us; it
exists so that opening a board on a train works. Clearing site data in your
browser, or **Settings → Your data**, removes it.

---

## Managing cookies

You can block or delete cookies in your browser settings. Be aware that blocking
the authentication cookies means you cannot stay signed in — the app will work,
but it will not remember you.

- [Chrome](https://support.google.com/chrome/answer/95647)
- [Safari](https://support.apple.com/guide/safari/manage-cookies-sfri11471/mac)
- [Firefox](https://support.mozilla.org/kb/enhanced-tracking-protection-firefox-desktop)
- [Edge](https://support.microsoft.com/microsoft-edge)

---

## Do Not Track and Global Privacy Control

We honour **Global Privacy Control** (`Sec-GPC: 1`) as a valid opt-out signal
for optional analytics. Since analytics are off by default anyway, in practice
this changes nothing — but the signal is respected rather than ignored.

---

## Changes

If we ever add a cookie, this page changes first and the version number changes
with it. Past versions live in the public repository.

**Questions:** kopukfad@gmail.com
