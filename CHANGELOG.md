# Changelog

All notable changes to Voynote. Written for people who use it, not for people
who wrote it — entries say what changed for you, not which file moved.

Format loosely follows [Keep a Changelog](https://keepachangelog.com).

<!-- next -->

## 0.3.0 — 2026-07-27

The landing page is chapters, not a card grid; the notes panel has Apple Notes' row anatomy.


## 0.2.3 — 2026-07-27

Bloom, ported from BlackHolock; the hole matches its saved grade.


## 0.2.2 — 2026-07-27

The lensed sky is back: stars bend into arcs around Gargantua.


## 0.2.1 — 2026-07-27

Gargantua was drawn upside down; the hole now moves and tilts correctly.


## 0.2.0 — 2026-07-27

The freeze is gone: notes are stars, Gargantua is the wastebasket, and the board has a sky.


## 0.1.0 — 2026-07-27

The first cut. Everything below is new, so this entry is a description of the
project rather than a list of changes.

### The canvas

- **Infinite board** with pan, zoom, momentum and cursor-anchored zooming.
- **Notes as neurons** — six shapes, per-note colour, glow intensity, fonts.
- **Connections as synapses** — arrows, two-way links, tentative dashes,
  animated flows. Each can be labelled, weighted and coloured.
- **Galaxies.** A named region of the board that notes belong to. Zoom out far
  enough and the board collapses into labelled galaxies with their own cores,
  spiral arms and axons between them; zoom in and it dissolves back into
  individual notes. Drag a note from one galaxy to another to re-file it.
- **Neural activity.** Signals travel along synapses, and a minority of them
  arc with a visible bolt. At galaxy zoom the same behaviour moves up a level
  and fires along the axons between galaxies.
- **Live layout** — an optional force-directed simulation with Barnes-Hut
  n-body repulsion, springs weighted by connection strength, and collision
  resolution. It converges and then stops, so it costs nothing once settled.

### Performance

- Viewport culling through a uniform spatial hash, so off-screen notes cost
  nothing.
- Level of detail: labels are skipped below 42% zoom, and below 12% notes
  collapse into their galaxies.
- Glow is drawn from cached sprites rather than `shadowBlur`.
- The render loop **idles**: with nothing animating and no input, zero frames
  are scheduled and CPU use returns to zero.
- Device pixel ratio is capped at 2, which is where the visible difference
  stops and the thermal cost keeps climbing.

Verified at **6,000 notes** in the public playground at `/demo`, which includes
a live frame counter so the claim can be checked rather than believed.

### Languages

Ten, complete from day one: English, Spanish, Turkish, German, Simplified
Chinese, Korean, Japanese, Italian, Russian, Portuguese. 435 strings each,
enforced by the type system and by `npm run i18n:check`, which also catches
placeholder drift and missing plural categories.

Search tokenises CJK as character bigrams, so Chinese, Japanese and Korean
search properly rather than matching whole sentences.

### Privacy and security

- **End-to-end encryption** for locked notes: PBKDF2-SHA256 at 600,000
  iterations, then AES-256-GCM, entirely on device. The server stores only
  ciphertext.
- **Row-level security on every table**, with no exceptions.
- Strict Content Security Policy, HSTS preload, and the usual hardening
  headers.
- Data export in an open documented format, and account deletion with a 30-day
  grace period — both as buttons, not as support requests.

### Legal

Privacy Policy, Terms of Service, Cookie Policy, KVKK disclosure, a Security
page with a stated safe harbour, and open source attributions. Published in
English and Turkish, versioned in the repository so any past wording can be
diffed.

### Known limitations

- Authentication is scaffolded but not yet wired — provider keys are pending.
- The mobile app is scaffolded; the Skia renderer is not finished.
- No independent security audit has been performed.
- Beta means beta: there is no uptime guarantee. Keep your own exports.
