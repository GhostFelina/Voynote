---
title: Security
version: 1.0.0
effective: 2026-07-27
lastUpdated: 2026-07-27
locale: en
authoritative: true
---

# Security

**Version 1.0.0 · 27 July 2026**

This page describes how Voynote is secured and how to report a problem. It is
written to be verifiable: nearly everything below can be checked against the
source at
[github.com/GhostFelina/Voynote](https://github.com/GhostFelina/Voynote).

---

## Reporting a vulnerability

**Email kopukfad@gmail.com** with "SECURITY" in the subject.

Please include what you found, how to reproduce it, and what you think the
impact is. A proof of concept helps enormously.

**What we commit to:**

| | |
| --- | --- |
| Acknowledge your report | Within **72 hours** |
| Initial assessment | Within **7 days** |
| Fix for a critical issue | Target **14 days** |
| Credit you (if you want it) | On this page and in the release notes |

**Safe harbour.** If you research in good faith under the rules below, we will
not pursue legal action against you, and we will say so publicly if anyone else
tries to. Section 4 of the [Terms](/legal/terms) explicitly exempts this work.

**Rules of engagement:**

- Test only against your own account and your own data.
- Do not access, modify or exfiltrate anyone else's data. If you stumble on it,
  stop and tell us.
- No denial of service, no spam, no social engineering of us or our providers.
- Give us a reasonable window to fix things before publishing.

We do not currently run a paid bug bounty — Voynote is a one-person project with
no revenue. We will credit you properly, and we will be honest about that
limitation up front rather than after you have done the work.

---

## How the system is secured

### Transport

- TLS 1.3 everywhere. HTTP is redirected, never served.
- HSTS with `max-age=63072000`, `includeSubDomains`, `preload`.
- A strict Content Security Policy on every response. `script-src` does not
  allow `unsafe-eval`; there are no third-party script origins.
- `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
  `Referrer-Policy: strict-origin-when-cross-origin`, and a `Permissions-Policy`
  that switches off camera, microphone and geolocation.

### Authentication

- Passwords are hashed with bcrypt by Supabase Auth. We never receive, log or
  store a plaintext password.
- OAuth (Google, Apple, GitHub) uses PKCE. The code verifier lives in a
  short-lived cookie and is destroyed on exchange.
- Session tokens are `HttpOnly`, `Secure`, `SameSite=Lax`, and rotate on
  refresh.
- Sign-in attempts are rate limited.

### Authorisation

Every table in the database has row-level security enabled, with no exceptions.
This matters more than it sounds: Supabase exposes PostgREST directly to the
browser, so a table without policies is a public table. Access is **denied by
default** and granted by explicit policy, rather than filtered in application
code that can be bypassed.

The authorisation helper functions are `SECURITY DEFINER` with a pinned
`search_path`, which closes the standard privilege-escalation hole in that
pattern.

### Encryption of locked notes

When you lock a note:

| Step | Detail |
| --- | --- |
| Key derivation | PBKDF2-SHA256, **600,000** iterations, 16-byte random salt per note |
| Cipher | AES-256-GCM, 12-byte IV, unique per encryption |
| Where | Entirely on your device, in WebCrypto |
| What we receive | The ciphertext and the envelope parameters. Nothing else |

The iteration count follows OWASP's current PBKDF2-SHA256 guidance and is stored
in the envelope, so it can be raised later without stranding existing notes.
GCM is authenticated, so a tampered ciphertext fails loudly instead of decrypting
to garbage.

**We cannot read a locked note, and we cannot recover one.** That is the same
property stated twice — there is no mechanism by which we could do the first
without also being able to do the second.

Titles and tags are not encrypted, so that search and the graph keep working.
This is a deliberate trade and it is stated here so you can decide what belongs
in a title.

### Storage

- Attachments live in a private bucket, reachable only via short-lived signed
  URLs.
- Upload size and MIME type are enforced at the bucket, not just in the client.
- Storage policies authorise on the object path, scoped to the owning workspace.

### Data handling

- Deleted rows are soft-deleted and hard-erased after 30 days by a scheduled
  job.
- Account deletion cascades through every table via foreign keys — there is one
  statement, not a checklist someone can forget an item on.
- Backups roll on a 30-day window.

---

## Known limitations

Stated plainly, because a security page that lists only strengths is marketing:

1. **Voynote is operated by one person.** There is no 24/7 on-call rotation.
   A critical issue reported at 3am will be seen in the morning.
2. **No independent security audit has been performed yet.** The claims above
   describe the implementation; they have not been verified by a third party.
3. **No formal SOC 2 or ISO 27001 certification.** These are not currently
   proportionate to the size of the project.
4. **Note titles are not encrypted**, as described above.
5. **Push notifications carry the note title** to Apple's and Google's delivery
   services, because a notification with no title is not useful. Disable
   notifications if that matters to you.
6. **Beta means beta.** There is no uptime guarantee, and you should keep your
   own exports of anything you cannot afford to lose.

---

## Disclosure history

No vulnerabilities have been reported to date. When one is, it will be listed
here after it is fixed, with credit to the reporter.

---

**Contact:** kopukfad@gmail.com (subject: SECURITY)
