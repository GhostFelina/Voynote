<div align="center">

<img src="assets/logo.svg" alt="Voynote" width="88" height="88">

# Voynote

**A universe for your notes.**
Every note is a world. Every folder is a galaxy. Deleting is a place you fly to.

[![Version](https://img.shields.io/badge/version-0.3.0-7C5CFF?style=flat-square)](VERSIONS.md)
[![Next.js](https://img.shields.io/badge/Next.js-16-000000?style=flat-square&logo=nextdotjs)](https://nextjs.org)
[![Expo](https://img.shields.io/badge/Expo-SDK%2057-000020?style=flat-square&logo=expo)](https://expo.dev)
[![Supabase](https://img.shields.io/badge/Supabase-Postgres-3ECF8E?style=flat-square&logo=supabase)](https://supabase.com)
[![Languages](https://img.shields.io/badge/languages-10-22D3EE?style=flat-square)](packages/i18n)
[![License](https://img.shields.io/badge/license-MIT-A3E635?style=flat-square)](LICENSE)

**English** ·
[Türkçe](docs/readme/README.tr.md) ·
[Deutsch](docs/readme/README.de.md) ·
[Español](docs/readme/README.es.md) ·
[Italiano](docs/readme/README.it.md) ·
[日本語](docs/readme/README.ja.md) ·
[한국어](docs/readme/README.ko.md) ·
[Português](docs/readme/README.pt.md) ·
[Русский](docs/readme/README.ru.md) ·
[中文](docs/readme/README.zh.md)

</div>

---

## What this is

Voynote is a note-taking app whose canvas is a **simulated universe**, rendered
live at sixty frames a second in the browser.

A note is not a card. It is a body in space — an ocean world, a banded gas
giant, a ringed giant, an airless moon, a comet trailing two tails — generated
from the note's own id, so no two notes look alike and the same note looks the
same forever, on every device.

A folder is not a list. It is a **galaxy**: a spiral with dust lanes cutting
across its arms, a smooth elliptical, a resolved globular cluster, or an
emission nebula — with a black hole, a sun, a pulsar or a binary pair at its
centre.

And deleting is not a menu item. It is **Gargantua**, a ray-marched black hole
parked out past the last galaxy. You throw something away by dragging it
somewhere, and the place you drag it to looks like it means it.

> **Why bother?** Because zooming has to be worth doing. A field of identical
> dots is a diagram, and a diagram is finished the moment you have understood
> it. A field of *objects* rewards approach: what was a point of light becomes
> a world with weather, rings and a moon that was always there and that you
> were simply too far away to see.

---

## Table of contents

- [The idea](#the-idea)
- [Visual system](#visual-system)
- [Animation](#animation)
- [Performance](#performance)
- [Architecture](#architecture)
- [Data model](#data-model)
- [Internationalisation](#internationalisation)
- [Accessibility](#accessibility)
- [Getting started](#getting-started)
- [Project layout](#project-layout)
- [Known issues](#known-issues)
- [Licence](#licence)

---

## The idea

The product used to say a note was a *neuron*. That metaphor bought one thing —
a note is small and connects to others — and cost a great deal. A neuron has no
interior, nothing to approach, and nothing distinguishing one from another
except position.

Replacing it with a celestial body changes nothing about the data and
everything about what the canvas is for:

| Concept | Was | Is |
|---|---|---|
| Note | Neuron | A world, star, comet, meteor or asteroid |
| Folder | Cluster | A galaxy, with a chosen shape and core |
| Link | Synapse | A line of light between two bodies |
| Trash | Menu item | Gargantua, a supermassive black hole |
| Neglect | Nothing | The body cools and swells into a red giant |

**Nothing here is decorative.** A note you edited this morning burns white; one
you have not opened in a year has swollen and gone red. That is the only place
the interface reports neglect, and it does it without a badge, a number or a
sort order — the board simply looks colder where you stopped thinking.

---

## Visual system

Everything you see is **generated from a seed at runtime**. There is not one
image asset in the rendering pipeline, and that is a design decision rather
than a licensing convenience:

- A bitmap of a planet is *one* planet. Two hundred notes would be two hundred
  copies of eleven pictures, and the eye finds a repeat in a field of repeats
  immediately.
- A bitmap has a resolution. The canvas zooms from `0.02` to `8` — a
  four-hundred-fold range. Any texture large enough to survive the near end is
  far too large to hold two hundred of at the far end.
- A generated surface is seeded from the note's id, so *this* note has *that*
  storm band forever, identically on every device.

### How a rotating sphere is drawn in Canvas2D

There is no texture sampler and no shader on the 2D canvas, so the sphere
mapping is built out of blits. It is split into two halves, and splitting it
that way is what makes it affordable:

**1. Latitude, once.** An equirectangular texture has latitude linear in *y*,
but a sphere shows it as `sin(latitude)` — the poles compress. That warp never
changes, so it is baked into the cached texture row by row.

**2. Longitude, per frame.** The horizontal warp is the one that *has* to move,
because moving it is what rotation is. The disc is cut into 40 vertical slices
whose destination widths follow `sin(longitude)`, and the source column for
each is offset by the rotation phase.

```
        source strip (256×128, latitude already warped)
   ┌──────────────────────────────────────────────┐
   │  ▓▒░ bands, storm, ice caps, continents ░▒▓  │
   └──────────────────────────────────────────────┘
              │  40 slices, sin-spaced
              ▼
            ╭─────╮      features compress toward the limb,
           ╱ ░▒▓▒░ ╲     disappear round the edge, and return
          │ ░▒▓█▓▒░ │    one rotation later
           ╲ ░▒▓▒░ ╱
            ╰─────╯
```

The result is a genuine sphere, not a scrolling cylinder. On top of it:

- **A terminator** — a radial gradient *offset toward the light*, so the shadow
  is a crescent rather than a vignette. A centred darkening reads as a dirty
  lens, and it is the most common way a drawn planet fails.
- **An atmospheric limb**, drawn *outside* the clip so it spills a pixel or two
  past the silhouette. An atmosphere is not on a planet, it is around it.
- **Airless bodies get a hard terminator and no specular highlight.** That
  single difference is what makes a moon read as a moon rather than a marble.
- **A cloud sheet** on ocean worlds, rotating at a slightly different rate than
  the surface, because weather does not turn with the ground beneath it.

Lighting direction comes from **the body's own galaxy core**, so every body in
a region shows the same crescent and the eye reads a single light source at the
centre. That is the detail that turns a scattering of planets into a system.

### The eleven bodies

| Kind | Surface | Notes |
|---|---|---|
| `terran` | Thresholded value noise | Continents, ice caps, cloud layer, one moon |
| `gasGiant` | Latitudinal bands + domain warp | Persistent storm, fast rotation, two moons |
| `ringed` | Bands | Split ring system with a Cassini-style division |
| `iceGiant` | Faint bands | Pale methane blue |
| `lava` | Ridged noise | Glowing fracture network over a cooling crust |
| `desert` | Sine dune trains | No water, no clouds |
| `barren` | Stamped craters | Airless — hard terminator, no highlight |
| `star` | Granulation | Emits rather than reflects; corona under the disc |
| `comet` | Irregular | Nucleus, coma, and **two** tails at an angle |
| `meteor` | Irregular | Ablation trail |
| `asteroid` | Irregular | Tumbling, cratered, never a sphere |

Kinds are assigned by a **weighted** hash of the note's id, not uniformly. A
real system is mostly ordinary rock and gas with a few remarkable objects in
it, so a ringed giant is worth noticing precisely because there are three of
them and not thirty. Stars are rarest of all.

On top of the kind, every instance gets its **own** palette: the whole colour
ramp is rotated in hue, stretched in saturation and moved in lightness by
amounts drawn from the seed, uniformly across all stops so the surface still
reads as one material. Band count, storm presence and sea level vary too. Two
gas giants are never the same beige.

### The four galaxies

Each shape is a genuinely different drawing, not one drawing at four settings.

**Arms are accumulated from light, not stroked as lines.** The first attempt
stroked spiral paths at three widths to fake a soft ridge, and it looked
amateur for one unfixable reason: a stroke has a hard edge. Real arms are
diffuse emission with no boundary at all. So an arm is now several hundred soft
radial-gradient puffs stamped along a *logarithmic* spiral with jittered
position, size, brightness and colour, composited additively — overlapping soft
sprites sum into a continuous field with no edge anywhere.

- **Spiral** — exponential disc, puff-field arms, resolved blue stars with a
  cubic magnitude distribution, a minority of pink HII knots, and **dust
  lanes** stamped the same soft way with `destination-out` so they genuinely
  subtract. Dark filaments cutting across the arms are what makes a photograph
  of Andromeda unmistakable, and they are the first thing missing from every
  hand-made galaxy.
- **Elliptical** — no arms, no dust, no young stars. A steep profile of old
  yellow stars with globular clusters scattered through the halo.
- **Cluster** — resolved stars with real space between them, piled up hard
  toward the centre (`random()³`). The defining feature is that you can *count*
  them.
- **Nebula** — filaments as overlapping arcs, hydrogen pink and oxygen teal,
  with dark Bok globules eating into the cloud.

Centres come in four kinds — `blackhole`, `sun`, `pulsar`, `binary` — with
genuinely different physics. The core is clamped in **screen pixels**, never in
world units, so it reads as the same object at every zoom.

### Gargantua

A WebGL2 ray-marched black hole floating above the 2D canvas on its own
context. Forty geodesic integration steps per pixel, which is why the canvas
element is sized to the hole's influence box intersected with the viewport and
removed entirely when it is off screen.

The construction follows the film's, which follows the physics:

1. **The disc behind**, lensed up and over the shadow. That arc is the single
   detail that makes the image unmistakable — without it you have drawn a ring.
2. **The shadow**, pure black, `source-over`, so it genuinely subtracts.
3. **The photon ring**, a thin fierce line hugging the shadow.
4. **The disc in front**, crossing below and occluding it.

Drag a note into it and the note is swallowed. Nothing is actually destroyed —
it waits in *Swallowed* until you empty it.

### The living background

Three parallax sheets rather than two. Two give depth but the eye resolves them
as foreground and background; the third turns a pair of planes into a volume.

- Star brightness follows a cubic distribution — many faint, very few bright —
  which is roughly a real magnitude distribution and most of why an evenly-lit
  field reads as fake.
- The furthest sheet carries **distant galaxies**: faint elliptical smudges
  that change what the background *is* from "stars near us" to "everything
  else".
- Each sheet scintillates on its own incommensurate period.
- **Shooting stars** cross every few seconds — and they are *stateless*. Time
  is divided into slots, each slot's meteor derived from the slot number. There
  is no pool to maintain and nothing to reset when the canvas is disposed.

---

## Animation

Everything moves, and nothing moves fast enough to be noticed as movement.

| Thing | Rate | Why |
|---|---|---|
| Body rotation | `0.012 × spin` | Differentiated per kind: giants spin fast, rocks slowly |
| Cloud layer | `1.14 ×` surface | Weather does not turn with the ground |
| Moon orbits | `0.24 /(1+i)` | Flattened, so the orbit is a plane seen at an angle |
| Galaxy rotation | `0.012–0.025 rad/s` | Direction from the id, so neighbours differ |
| Galaxy breathing | `0.16–0.30 Hz` | A field of steady discs reads as a diagram |
| Accretion disc | `3.1` (grade) | Far faster than physical; at the real rate it looks like a photograph |
| Star scintillation | Two beating sines | One sine is a visible pulse; two never quite repeat |

### Formation animations

Creating something plays a **2.2-second** cinematic, and the two run in
opposite directions on purpose — the gesture carries the meaning, so you can
tell which happened without reading anything.

**A world condenses inward.** A protoplanetary disc, inclined in the same plane
its rings will occupy, spirals in with each particle on its own schedule
(angular speed rising as it falls — conservation of angular momentum, and why
the inner disc visibly races the outer one), then ignites, then throws a
shockwave.

**A galaxy unwinds outward.** A halo collapses, the core lights, and two arms
sweep out to the rim *trailing behind their own rotation* — that lag is what
gives a spiral its handedness. An arm drawn as a growing radial spoke reads as
a searchlight.

---

## Performance

The design constraint is that a note must be legible as a point at zoom `0.02`
and as an object at zoom `8`. Those are two different drawings, and the
expensive one is only affordable because the two never happen at once: at
galaxy zoom there are two hundred bodies each three pixels across; at reading
zoom there are a dozen each a hundred pixels across.

**Level of detail** — three tiers, cross-faded so nothing pops:

| Screen radius | Drawing | Cost |
|---|---|---|
| `< 9 px` | Point star | 2 blits |
| `9–26 px` | Cached pre-lit sprite | 1 blit |
| `> 26 px` | Live sphere, clouds, rings, moons | ~40 blits |

**Other measures, in order of impact:**

- **The render loop idles.** A frame is drawn when state changed *or* something
  is animating on the clock. When neither holds, no frame is scheduled and CPU
  use goes to zero. Ambient frames are clamped to 30 fps; user-driven
  interaction stays at full rate.
- **Generation is budgeted.** At most 3 body textures are built per frame. A
  pan that brings forty unseen notes into view generates them over the next
  fourteen frames — invisible — instead of all forty in one, which is not.
- **Everything is a cached sprite.** Glows, stars, galaxy discs, galactic
  cores, nebula blobs, sky tiles, and the soft puff the galaxy arms are stamped
  from. The nebula composition is re-composed eight times a second into a
  half-resolution buffer.
- **Gargantua has a hard pixel budget** (240k). Cost is linear in area, and
  once you are close the area is the whole screen. The buffer is capped by
  total pixels and CSS scales the result up; it is a soft out-of-focus object
  and the upscale is invisible.
- **Halos yield to galaxies at far zoom.** A hundred additive halos inside one
  disc sum to a white blob that erases the arms and dust lanes underneath. The
  cores still mark where each note is; only the bloom stands down.
- **Text is drawn in screen space.** `shadowBlur` is *not* transformed by
  Canvas2D — it is in output pixels. Drawing labels inside the world transform
  with `shadowBlur = 8 / zoom` asked for an 83-pixel blur per character at
  galaxy zoom and pushed frame times past five seconds.

Measured on the 109-note demo board, tab visible: **median 16.7 ms, p99
17.6 ms, zero frames over 33 ms** across 180 frames.

> ⚠️ **Measuring trap.** Chrome does not run `requestAnimationFrame` at all in
> a background tab, so a promise awaiting rAF never resolves and looks exactly
> like a frozen page. Always check `document.visibilityState === 'visible'`
> before trusting a number.

---

## Architecture

A Turborepo monorepo. The split exists so that web and mobile share *behaviour*
rather than merely resembling each other.

```
@voynote/core     ── platform-agnostic: no DOM, no React Native, no Node
   │                 schemas, types, graph, search, crypto, palette,
   │                 galaxies, celestial bodies
   ├──> @voynote/canvas ── viewport, quadtree, force layout, LOD renderer,
   │                       procedural bodies, WebGL Gargantua
   │        ├──> apps/web     Next.js 16, Canvas2D + WebGL2
   │        └──> apps/mobile  Expo, Skia renderer over the same engine
   └──> @voynote/i18n   10 locales, typed against the English catalogue
```

`Viewport`, `SpatialIndex`, `ForceLayout` and `BarnesHutTree` contain **no
drawing code at all**, which is what lets the mobile app reuse them behind a
Skia renderer.

### Where state lives

In React, and *only* in React. The engine holds its own copy for rendering and
mutates it directly while you drag, then reports back. That duplication is
deliberate: routing sixty pointer events a second through `useState` would
re-render the tree sixty times a second and no amount of memoisation would save
it.

`setData` diffs. Almost every edit changes only what a note *says* — titles,
body text, colours, the chosen body — and those are per-node fields the
renderer reads directly, so they are patched in one linear pass with no
allocation. The expensive rebuild runs only when *structure* changed. Measured
on a 109-note board, the old unconditional rebuild cost ~7 ms **per keystroke**.

---

## Data model

Postgres with row-level security on every table. Soft deletes everywhere, so
the 30-day restore window the product promises is real — and the client deletes
the same way the server does.

```
workspaces ──< boards ──< notes ──< edges
                  │         └──< reminders
                  └──< galaxies
```

A note's appearance lives in a `jsonb` `style` column. The chosen body is
`style.body`, and it is **optional on purpose**: unset means "whatever the id
hashes to", which is what gives an untouched board its variety without asking
anyone to make two hundred decisions.

Locked notes are encrypted with **AES-256-GCM on the device** before they reach
the server. We cannot read them. Neither can anyone who takes the database.

---

## Internationalisation

Ten languages, complete: English, Türkçe, Deutsch, Español, Italiano, 日本語,
한국어, Português, Русский, 中文.

Every locale is typed as `Messages`, so a missing key is a compile error.
`scripts/i18n-check.mjs` catches what the type system cannot:

- **Placeholder drift** — a translation saying `{name}` where the English says
  `{count}` type-checks perfectly and renders a literal `{name}` to the user.
- **Untranslated strings** copied verbatim from English.
- **Missing plural categories** for languages that need `_few` or `_many`.

---

## Accessibility

- `prefers-reduced-motion` is honoured everywhere: no drifting nebula, no
  scintillation, no shooting stars, no rotation, no formation animations. Not
  slower — *still*.
- Every dialog traps focus, returns it where it came from, closes on Escape and
  locks body scroll.
- The split divider is a real `separator` with `aria-valuenow`, reachable and
  driveable by keyboard (arrows nudge, Home/End go to the extremes).
- Focus rings are visible and branded; `outline: none` is never used without a
  replacement.
- A light theme exists and is **not an inversion**. The dark themes build the
  image out of additive light, which does nothing on white — adding light to a
  white pixel leaves it white. The light theme uses a different model entirely:
  solid ink, soft shadows, subtractive rather than additive.

---

## Getting started

```bash
git clone https://github.com/GhostFelina/Voynote.git
cd Voynote
npm install
npm run dev          # → http://localhost:3000/tr/demo
```

Node ≥ 20.11, npm ≥ 10. The demo board runs entirely locally — no account, no
network, no persistence — so you can feel how the canvas behaves before
deciding anything.

```bash
npm run dev          # web only
npm run dev:mobile   # Expo
npm run build        # everything
npm run verify       # i18n + typecheck + lint + build
```

To run against your own Supabase, copy `.env.example` to `.env.local` and apply
`supabase/migrations/` in order.

---

## Project layout

```
apps/
  web/                 Next.js 16 — App Router, 10 static locales
    src/components/
      workspace.tsx        canvas + panel, resizable 0–100%
      neural-canvas.tsx    engine lifecycle and DOM events
      body-picker.tsx      choose what a new note will be
      galaxy-creator.tsx   choose shape, core and colour
      gargantua-layer.tsx  the WebGL layer
  mobile/              Expo — Skia renderer over the same engine
packages/
  core/                schemas, graph, bodies, galaxies, crypto, search
  canvas/              viewport, quadtree, layout, renderer, bodies, Gargantua
  i18n/                10 locales
supabase/migrations/   schema, RLS, storage, retention
scripts/               i18n check, secret scan, release
```

---

## Known issues

- **Bloom hides Gargantua.** With `bloom > 0` the black hole renders as nothing
  at all; with `bloom = 0` it renders perfectly. Default is `0` and the slider
  is still there. Two real defects in that path were found and fixed along the
  way (the default framebuffer was never cleared on the offscreen path, and the
  post chain drew with no VAO bound) and neither was the cause. Tracked in
  `DEVAM.md §4`.
- **`apps/mobile` typecheck fails** because its dependencies are not installed,
  which makes the workspace-wide `npm run typecheck` red. Web, core and canvas
  are clean.

---

## Licence

[MIT](LICENSE) © 2026 GhostFelina
