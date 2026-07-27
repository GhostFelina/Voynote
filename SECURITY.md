# Security

## Reporting a vulnerability

**Email kopukfad@gmail.com with "SECURITY" in the subject.** Please do not open
a public issue for anything exploitable.

Include what you found, how to reproduce it, and what you think the impact is.
A proof of concept helps enormously.

| | |
| --- | --- |
| Acknowledgement | within **72 hours** |
| Initial assessment | within **7 days** |
| Fix for a critical issue | target **14 days** |
| Credit (if you want it) | on this page and in the release notes |

### Safe harbour

If you research in good faith under the rules below, we will not pursue legal
action against you, and we will say so publicly if anyone else tries to.
[Section 4 of the Terms](legal/en/terms.md) exempts this work explicitly.

- Test only against your own account and your own data.
- Do not access, modify or exfiltrate anyone else's data. If you stumble on it,
  stop and tell us.
- No denial of service, no spam, no social engineering of us or our providers.
- Give us a reasonable window to fix things before publishing.

There is no paid bounty. Voynote is a one-person project with no revenue, and
saying so up front is fairer than letting you find out after the work.

---

## What protects your notes

### Locked notes are unreadable to us

Not a promise about our intentions — a property of the construction.

| Step | Detail |
| --- | --- |
| Key derivation | PBKDF2-SHA256, **600,000** iterations, 16-byte random salt per note |
| Cipher | AES-256-GCM, 12-byte IV, unique per encryption |
| Where | Entirely on your device, in WebCrypto |
| What we receive | Ciphertext and envelope parameters. Nothing else |

The passphrase and the derived key never leave your device. Nobody with access
to the database — us, a future acquirer, a contractor, an attacker, or anyone
presenting a court order — can read a locked note.

**The same property means we cannot recover one.** There is no mechanism by
which we could do the first without also being able to do the second, and
anyone offering you recovery *and* end-to-end encryption is not doing one of
them properly.

The iteration count follows OWASP's current PBKDF2-SHA256 guidance and is
stored in the envelope, so it can be raised later without stranding notes
written under the old cost. GCM is authenticated: a tampered ciphertext fails
loudly rather than decrypting to garbage.

**Titles and tags are not encrypted**, so that search and the graph keep
working. This is a deliberate trade, and it is stated here so you can decide
what belongs in a title.

### Everything else

- **Row-level security on every table, with no exceptions.** Supabase exposes
  PostgREST directly to the browser, so a table without policies is a public
  table. Access is denied by default and granted by explicit policy, rather
  than filtered in application code that can be bypassed.
- Authorisation helpers are `SECURITY DEFINER` with a pinned `search_path`,
  which closes the standard privilege-escalation hole in that pattern.
- Passwords are hashed with bcrypt by Supabase Auth. We never receive, log or
  store a plaintext password.
- OAuth uses PKCE. The verifier lives in a short-lived cookie and is destroyed
  on exchange.
- Session cookies are `HttpOnly`, `Secure`, `SameSite=Lax`, and rotate on
  refresh.
- TLS 1.3 everywhere, HSTS with preload, a strict Content Security Policy with
  no third-party script origins, and `X-Frame-Options: DENY`.
- Attachments live in a private bucket reachable only through short-lived
  signed URLs, with size and MIME enforced at the bucket rather than in the
  client.

---

## What protects this repository

This repo is intended to be public. Three layers keep credentials out of it,
and the redundancy is deliberate.

| Layer | What it does | Bypassable? |
| --- | --- | --- |
| `.gitignore` | `.env*` (except `.env.example`), `*.pem`, `*.p8`, `*.p12`, `*.key`, `service-account*.json`, keystores | Only by `git add -f` |
| Pre-commit hook | `scripts/check-secrets.mjs --staged` scans the **staged blob**, so editing a file after staging it does not sneak a secret through | `--no-verify` |
| CI | The same scan on every push and PR, plus a sweep of **every blob in every commit** for credential-bearing filenames | No |

Install the hook once per clone:

```bash
git config core.hooksPath .githooks
```

The scanner matches provider-specific shapes — AWS, GitHub, Slack, Stripe,
Google, Expo, private key blocks, and JWTs that actually decode to a Supabase
`service_role` claim. Generic "looks secret-ish" regexes produce so many false
positives that people start passing `--no-verify` out of habit, and then the
hook protects nothing.

### If a secret does leak

Removing it in a later commit is **not** a fix. Anyone who cloned in between
still has it, and GitHub's API can serve unreachable objects.

1. **Rotate the credential immediately.** This is the only step that actually
   helps.
2. Then rewrite history (`git filter-repo`) and force-push.
3. Then work out how it got past three layers, and fix that.

### What is safe to be public

- `NEXT_PUBLIC_SUPABASE_ANON_KEY` is *designed* to be public. It identifies the
  project, and every table it can reach is protected by RLS. That safety
  depends entirely on RLS actually being enabled, which migration `0001` does
  for every table.
- `SUPABASE_SERVICE_ROLE_KEY` bypasses RLS completely. It must never be
  prefixed `NEXT_PUBLIC_`, imported into a client component, or pasted into a
  browser console.

---

## Licensing and third-party code

- The source is MIT (see [LICENSE](LICENSE)). The Voynote name, logo and brand
  assets are excluded and remain the property of GhostFelina.
- Every runtime dependency is MIT or Apache-2.0. CI fails the build if a
  transitive dependency introduces GPL, AGPL, SSPL, BUSL or a non-commercial
  Creative Commons licence, so a licence change is noticed rather than
  discovered later.
- No fonts are bundled — the system font stack is used, so no font licence
  applies and no font CDN sees your visitors.
- Every icon is hand-written inline SVG authored for this project.
- Attributions are in [legal/en/licenses.md](legal/en/licenses.md). If
  something is attributed incorrectly, that is a bug — email us and it will be
  fixed in the next release.

---

## Known limitations

Stated plainly, because a security page that lists only strengths is marketing.

1. **Voynote is operated by one person.** There is no 24/7 on-call rotation. A
   critical report at 3am will be seen in the morning.
2. **No independent security audit has been performed.** Everything above
   describes the implementation; none of it has been verified by a third party.
3. **No SOC 2 or ISO 27001 certification.** Not currently proportionate to the
   size of the project.
4. **Note titles are not encrypted**, as described above.
5. **Push notifications carry the note title** to Apple's and Google's delivery
   services, because a notification with no title is useless. Disable
   notifications if that matters to you.
6. **Beta means beta.** No uptime guarantee. Keep your own exports.

---

## Disclosure history

None reported to date. When one is, it will be listed here after it is fixed,
with credit to the reporter.
