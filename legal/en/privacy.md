---
title: Privacy Policy
version: 1.0.0
effective: 2026-07-27
lastUpdated: 2026-07-27
locale: en
authoritative: true
---

# Privacy Policy

**Effective 27 July 2026 · Version 1.0.0**

This policy explains what Voynote collects, why, how long it is kept, and what
you can do about it. It is written to be read, not to be survived.

Wherever this policy says "we", it means the operator of Voynote identified in
[Who we are](#1-who-we-are).

---

## 1. Who we are

Voynote is operated by **GhostFelina** (sole operator), contactable at
**kopukfad@gmail.com**.

For the purposes of the EU/UK General Data Protection Regulation, we are the
**data controller** for the personal data described here. Under Turkish Law No.
6698 on the Protection of Personal Data (KVKK), we are the **veri sorumlusu**
(data controller). See the separate [KVKK Disclosure](/legal/kvkk) for the
notice required by KVKK art. 10.

> **A note on scale.** Voynote is run by one person. We do not have a legal
> department, and we do not pretend to. What we do have is a deliberately small
> data footprint, so that there is very little about you for us to mishandle.

---

## 2. What we collect

### 2.1 Data you give us

| Data | Why we have it | Legal basis (GDPR art. 6) |
| --- | --- | --- |
| Email address | To create your account, sign you in, and send security notices | Contract, art. 6(1)(b) |
| Password (hashed) | To authenticate you. We never see the plaintext | Contract, art. 6(1)(b) |
| Display name, avatar (optional) | To show who you are on shared boards | Contract, art. 6(1)(b) |
| Your notes, boards and connections | This is the product. Storing them is the service | Contract, art. 6(1)(b) |
| Attachments you upload | To display them inside your notes | Contract, art. 6(1)(b) |
| Language, timezone, theme | To show the app the way you asked for it | Contract, art. 6(1)(b) |

### 2.2 Data we generate

| Data | Why | Legal basis |
| --- | --- | --- |
| Account and content timestamps | Sync, conflict resolution, the 30-day restore window | Contract, art. 6(1)(b) |
| Device push token (if you enable notifications) | To deliver reminders you asked for | Consent, art. 6(1)(a) |
| Security logs: IP address, user agent, sign-in attempts | To detect credential stuffing and abuse | Legitimate interests, art. 6(1)(f) |
| Anonymous usage counts (only if you switch them on) | To learn which features are worth keeping | Consent, art. 6(1)(a) |

### 2.3 What we deliberately do **not** collect

- We do not use advertising trackers, and we do not embed third-party
  analytics scripts.
- We do not read, scan, profile or train models on the contents of your notes.
- We do not sell, rent or share personal data with data brokers. There is no
  arrangement under which we would.
- We do not collect special-category data (GDPR art. 9 / KVKK art. 6) on
  purpose. If you choose to write it into a note, it is protected exactly like
  every other note — and if you lock the note, we cannot read it at all.

---

## 3. Notes you lock are unreadable to us

This is a technical guarantee, not a promise about our intentions.

When you lock a note, the passphrase is used **on your device** to derive a key
(PBKDF2-SHA256, 600,000 iterations) which encrypts the note with AES-256-GCM.
Only the ciphertext is transmitted and stored. The passphrase and the derived
key never leave your device and are never sent to us.

The consequences are symmetric and worth stating plainly:

- Nobody with access to our database — including us, a future acquirer, a
  contractor, an attacker, or anyone presenting a court order — can read a
  locked note.
- **If you forget the passphrase, the note is unrecoverable.** We cannot reset
  it. There is no back door, because a back door for us would be a back door
  for everyone else.

Note titles and tags are *not* encrypted, so that search and the graph keep
working. Do not put secrets in a title.

---

## 4. Who processes data on our behalf

We use a small number of processors. Each is bound by a data processing
agreement and may only act on our instructions.

| Processor | Role | Where | Safeguard |
| --- | --- | --- | --- |
| **Supabase** (Supabase Inc.) | Database, authentication, file storage | EU region (Frankfurt) by default | DPA; EU SCCs where transfer occurs |
| **Vercel** (Vercel Inc.) | Web hosting and CDN | Global edge network | DPA; EU SCCs |
| **Apple / Google** | Push notification delivery (only if you enable it) | Global | Their respective terms |

Push notifications carry the note **title** so the notification is useful. If
that matters to you, either do not enable notifications, or keep the title
generic.

### International transfers

Vercel's CDN is global, so requests are served from the edge location nearest
you. Where personal data leaves the EEA, UK or Türkiye, the transfer is covered
by Standard Contractual Clauses. Under KVKK art. 9, transfers abroad are made on
the basis of your explicit consent, which is requested separately at sign-up and
can be withdrawn at any time in Settings.

---

## 5. How long we keep things

| Data | Retention |
| --- | --- |
| Notes, boards, connections | Until you delete them |
| Deleted items | 30 days in trash, then permanently erased |
| Account and profile | Until you delete the account |
| Deleted account | 30 days grace period, then permanently erased |
| Security logs | 90 days |
| Push tokens | Until you disable notifications or the device unregisters |
| Backups | Rolling 30 days, then overwritten |

The 30-day grace period exists so that an accidental deletion is recoverable. If
you want immediate erasure instead, write to us and we will do it by hand.

---

## 6. Your rights

Under GDPR (arts. 15–22) and KVKK (art. 11) you have the right to:

- **know** what we hold about you and **get a copy** of it;
- **correct** anything inaccurate;
- **delete** your data;
- **restrict** or **object to** our processing;
- **port** your data to another service in a machine-readable format;
- **withdraw consent** at any time, without affecting what was lawful before;
- **not be subject** to decisions made solely by automated processing — we do
  not make any.

Most of these are buttons rather than requests:

- **Export everything** — Settings → Your data → Export everything. Produces an
  open, documented `.voynote` bundle containing every board, note, connection
  and attachment.
- **Delete your account** — Settings → Your data → Delete account. Starts the
  30-day erasure.
- **Withdraw consent** — Settings → Privacy. Analytics and marketing are off by
  default and can be switched off again at any time.

For anything the app does not cover, write to **kopukfad@gmail.com**. We will
respond within **30 days** (GDPR art. 12(3)) and, for KVKK requests, within
**30 days** (KVKK art. 13(2)). There is no charge.

### Complaints

If you think we have got this wrong, you may complain to a supervisory
authority. In the EU, that is the authority in your country of residence. In
Türkiye, it is the **Kişisel Verileri Koruma Kurumu (KVKK)**,
[kvkk.gov.tr](https://www.kvkk.gov.tr). In the UK, the **ICO**,
[ico.org.uk](https://ico.org.uk). We would rather you told us first, but it is
your right either way.

---

## 7. Security

- All traffic uses TLS 1.3. HSTS is enabled with preload.
- Passwords are hashed with bcrypt by our authentication provider; we never
  receive or store plaintext passwords.
- Every database table enforces row-level security. A query that is not
  explicitly authorised returns nothing — access is denied by default, not
  filtered afterwards.
- Locked notes are end-to-end encrypted as described in section 3.
- File uploads are size- and MIME-restricted, and are stored in a private bucket
  reachable only through short-lived signed URLs.
- A strict Content Security Policy is served on every response.

No system is perfect. If you find a vulnerability, please see
[Security](/legal/security) for how to report it. We will not pursue you for
good-faith research.

### Breach notification

If a breach is likely to result in a risk to your rights and freedoms, we will
notify the relevant supervisory authority within **72 hours** (GDPR art. 33) and
the KVKK Board within **72 hours** (KVKK Board decision 2019/271), and we will
tell affected users directly and without undue delay.

---

## 8. Children

Voynote is not directed at children under 16. We do not knowingly collect data
from them. If you believe a child has created an account, write to us and we
will delete it.

---

## 9. Cookies

We set the minimum necessary. Details are in the [Cookie Policy](/legal/cookies).
The short version: a session cookie to keep you signed in, and a preference
cookie remembering your language. Nothing optional runs until you turn it on.

---

## 10. Changes to this policy

If we change something material, we will tell you in the app and by email before
it takes effect, and the version number at the top will change. Past versions
are kept in the public repository at
[github.com/GhostFelina/Voynote](https://github.com/GhostFelina/Voynote/tree/main/legal),
so you can see exactly what changed and when.

---

## 11. Contact

**Email:** kopukfad@gmail.com
**Repository:** https://github.com/GhostFelina/Voynote

A real person reads that address.
