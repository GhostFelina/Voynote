<div align="center">

<img src="assets/logo.svg" alt="Voynote" width="88" height="88">

# Voynote

**A neural canvas for your notes.**
Obsidian's depth. Miro's freedom. A night sky you can think in.

[![Version](https://img.shields.io/badge/version-0.1.0-7C5CFF?style=flat-square)](VERSIONS.md)
[![Next.js](https://img.shields.io/badge/Next.js-16-000000?style=flat-square&logo=nextdotjs)](https://nextjs.org)
[![Expo](https://img.shields.io/badge/Expo-SDK%2057-000020?style=flat-square&logo=expo)](https://expo.dev)
[![Supabase](https://img.shields.io/badge/Supabase-Postgres-3ECF8E?style=flat-square&logo=supabase)](https://supabase.com)
[![Languages](https://img.shields.io/badge/languages-10-22D3EE?style=flat-square)](packages/i18n)

</div>

---

<div align="center">
<img src="assets/hero.svg" alt="The galaxy view: notes collapsed into labelled galaxies with axons firing between them" width="100%">
</div>

## What it is

Most note apps make you decide where a thought goes before you have finished
having it. Voynote does not. You drop a note anywhere, connect it to whatever it
relates to, and the structure appears on its own.

Then you zoom out — and your notes are a night sky. Dense regions are where you
have been thinking. Orphans are where a new cluster is about to start. Signals
fire along the connections you drew, because a set of linked ideas is closer to
a brain than to a folder.

**Three ideas, and everything else follows from them:**

| | |
| --- | --- |
| **A note is a neuron** | One idea, small enough to link and specific enough to find |
| **A link is a synapse** | Named, weighted, directional — the relationship carries meaning |
| **A galaxy is a region** | Zoom out and thousands of notes collapse into a handful of labelled galaxies |

---

## The galaxy view

Zoom is not a convenience here, it is the interface.

<div align="center">
<img src="assets/zoom-levels.svg" alt="The same board at three zoom levels: galaxies, neurons, and a single note" width="100%">
</div>

| Zoom | What you see | Why |
| --- | --- | --- |
| **Below 12%** | Labelled galaxies with cores, arms, and firing axons between them | A thousand notes is not a view. Nine galaxies is |
| **12% – 42%** | Individual neurons as points of light, synapses between them | The shape of your thinking, still legible |
| **Above 42%** | Full notes with titles, bodies and labelled connections | Where you actually write |

Notes belong to a galaxy. Drag one from one galaxy to another and it re-files
itself — the galaxy re-measures, the axons between galaxies update, and the
note lands in a free spot instead of on top of something else.

---

## Features

<table>
<tr>
<td width="50%" valign="top">

### Canvas

- Infinite board, momentum panning, cursor-anchored zoom
- Six note shapes, per-note colour, glow, fonts
- Arrows, two-way links, tentative dashes, animated flows
- Labelled and weighted connections
- Galaxies with drag-between re-filing
- Optional force-directed live layout
- Frames, pinning, snap to grid

</td>
<td width="50%" valign="top">

### Substance

- End-to-end encrypted notes (AES-256-GCM)
- Offline-first, with a sync queue
- Search with real query syntax, offline, CJK-aware
- Reminders that keep asking until you answer
- Export to Markdown, PDF, or an open bundle
- Ten languages, complete
- True-black OLED theme

</td>
</tr>
</table>

### Reminders that actually follow up

Give a note a deadline and Voynote will keep asking. Intervals shorten each time
you ignore it, down to a floor — and then it stops, because persistence without
a limit is just spam. Quiet hours are respected, and there is a hard cap on how
many times it will ever fire.

### Locked means locked

Locking a note derives a key on your device (PBKDF2-SHA256, 600,000 iterations)
and encrypts it with AES-256-GCM before anything is transmitted. The server
stores ciphertext.

We cannot read it. We also cannot recover it — those are the same property, and
anyone offering you the first without the second is not doing it properly.

---

## Performance

The visual claim is "it never stutters". That is testable, so the playground at
`/demo` ships with a live frame counter and a slider that goes to 6,000 notes.

| Technique | What it buys |
| --- | --- |
| Uniform spatial hash | Off-screen notes cost nothing |
| Level of detail | No text layout below 42% zoom; galaxies below 12% |
| Cached glow sprites | Bloom without `shadowBlur`, which is the usual bottleneck |
| Batched draw calls | Edges grouped by colour — state changes cost more than the fills |
| Barnes-Hut n-body | Layout at O(n log n) instead of O(n²) |
| Typed arrays throughout | No per-frame allocation, so no GC pauses |
| **An idle render loop** | Nothing animating and no input → **zero** frames scheduled |
| DPR capped at 2 | Where the visible difference stops and thermal cost climbs |

That last one matters most. A canvas app that redraws unconditionally burns a
core while you sit and read.

---

## Getting started

```bash
git clone git@github.com:GhostFelina/Voynote.git
cd Voynote
npm install
npm run dev
```

Open **http://localhost:3000** — it redirects to your language. The playground
is at `/demo` and needs no account.

```bash
npm run dev          # web app on :3000
npm run dev:mobile   # Expo, for iOS and Android
npm run verify       # i18n check + typecheck + lint + build
npm run backup       # timestamped snapshot to the Desktop
npm run release minor --notes "…"
```

### Environment

Copy `.env.example` to `.env.local` and fill it in. The app runs without any of
it — auth and sync are simply unavailable until the keys are present.

Full setup, including the SQL to run and the OAuth callback URLs, is in
**[docs/MANUEL_ADIMLAR.md](docs/MANUEL_ADIMLAR.md)** (Turkish) and
**[docs/SETUP.md](docs/SETUP.md)** (English).

---

## Architecture

```
Voynote/
├── apps/
│   ├── web/                Next.js 16 · App Router · Vercel
│   └── mobile/             Expo SDK 57 · iOS + Android
├── packages/
│   ├── core/               Domain model, schemas, crypto, search, galaxies
│   ├── canvas/             Viewport, spatial index, force layout, renderer
│   ├── i18n/               10 locales, 435 keys each, type-enforced
│   └── ui/                 Shared design tokens
├── supabase/migrations/    Schema, RLS, storage, retention
├── legal/                  Policies as versioned Markdown
├── docs/                   Setup, architecture, manual steps
└── scripts/                release · backup · i18n-check
```

**The shared packages contain no platform code.** No DOM in `core`, no React in
`canvas` below the renderer. That is what lets web and mobile behave
identically rather than merely similarly — and it is why the canvas engine can
be driven by Canvas2D on the web and Skia on the phone without forking the
logic.

Read **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** for why each piece is
shaped the way it is.

---

## Privacy

- No advertising trackers. No third-party analytics scripts.
- Your notes are never read, profiled, or used to train anything.
- Analytics are opt-in and off by default.
- Row-level security on every table, denied by default.
- Export everything, any time, in a documented open format.

[Privacy Policy](legal/en/privacy.md) · [Terms](legal/en/terms.md) ·
[Cookies](legal/en/cookies.md) · [KVKK](legal/tr/kvkk.md) ·
[Security](legal/en/security.md)

Found a vulnerability? See [Security](legal/en/security.md). Good-faith research
has a stated safe harbour.

---

## Status

**Open beta.** Honest about what that means:

- ✅ Canvas engine, galaxies, neural activity, search, i18n, legal, schema
- 🚧 Authentication is scaffolded; provider keys pending
- 🚧 Mobile app is scaffolded; Skia renderer in progress
- ⬜ Voice notes, image capture, AI assistance — designed, not built
- ⬜ No independent security audit yet

There is no uptime guarantee during beta. Keep your own exports.

---

<div align="center">

Built by [GhostFelina](https://github.com/GhostFelina)

[Report a bug](https://github.com/GhostFelina/Voynote/issues) ·
[Changelog](CHANGELOG.md) · [Versions](VERSIONS.md)

</div>
