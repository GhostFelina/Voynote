# Voynote AI worklog

Append-only technical history shared by Claude and Codex. This file records
assistant-made repository work in enough detail that the other assistant can
continue without relying on chat history.

For current high-level priorities and run instructions, also read
[`DEVAM.md`](DEVAM.md). Rules for maintaining this log are in
[`AGENTS.md`](AGENTS.md).

---

## 2026-07-28 — Codex — shared handoff system created

**Time:** 2026-07-28 (Asia/Seoul)

**User request:** Keep an A-to-Z record of everything Codex changes while
working on Voynote and make that information available to Claude when work
moves back to Claude.

**Outcome:** Added a repository-local, assistant-neutral handoff protocol.
Claude and Codex now have explicit entry-point instructions and share this
append-only chronological log. No product/runtime code was changed.

**Added:**

- `AGENTS.md` — mandatory start-of-task, logging, safety, verification, and Git
  handoff rules for Codex and other compatible agents.
- `CLAUDE.md` — tells Claude to load the common rules and shared worklog.
- `AI_WORKLOG.md` — this durable chronological communication log.

**Modified:** None.

**Deleted:** None.

**Pre-existing files intentionally left untouched:**

- `docs/readme/README.ru.md` — untracked before this task.
- `docs/readme/README.zh.md` — untracked before this task.
- `DEVAM.md` — contains some stale Git-state wording, but its technical history
  and open-issue notes were preserved pending a dedicated reconciliation.

**Repository state observed before these additions:**

- Branch `main` matched `origin/main` at commit `5846008`.
- The only untracked files were the Russian and Chinese README files above.
- The large neuron-to-celestial-body change described in `DEVAM.md` was already
  committed in `5846008`, despite older wording in `DEVAM.md` saying otherwise.

**Checks run:**

- `git status --short --branch` — confirmed `main...origin/main` plus the two
  pre-existing untracked translation files.
- `node --version` — `v24.15.0`.
- `npm --version` — `11.12.1`.
- `npm run i18n:check` — passed completeness/consistency for 10 locales and 498
  English keys; warnings remained for 13 German and 10 Italian strings matching
  English. Russian contains 526 keys but the checker reported it as complete.

**Decisions:**

- Used tracked Markdown files rather than chat-only memory so handoff survives
  model limits, application restarts, and assistant changes.
- Kept the detailed chronological record separate from `DEVAM.md`; `DEVAM.md`
  remains the concise current-state/runbook document.
- Made history append-only so one assistant cannot silently erase the other's
  context.

**Unresolved / next step:**

- Reconcile stale Git-state statements in `DEVAM.md` with commit `5846008`.
- Decide whether the untracked Russian and Chinese README files should be
  reviewed and committed.
- Product priorities currently documented in `DEVAM.md` begin with the
  Gargantua bloom rendering bug.

---

## 2026-07-28 — Codex — full repository orientation and health check

**Time:** 2026-07-28 (Asia/Seoul)

**User request:** Build deep project-wide context before receiving the next
implementation task. Inspect all code areas and be ready to work without a new
orientation pass.

**Outcome:** Mapped the monorepo, followed the principal state/render/data
flows, reviewed the domain schemas and all five Supabase migrations, inspected
the web and mobile entry points, and measured the current verification state.
No product or runtime behavior was changed.

**Architecture observed:**

- npm/Turborepo monorepo with `apps/web`, `apps/mobile`, and shared `core`,
  `canvas`, and `i18n` packages.
- Web is Next.js 16 App Router with 10 statically generated locale trees. The
  interactive demo is client-side and currently uses generated demo records in
  React state; no Supabase client is instantiated anywhere in `apps` or
  `packages` yet.
- `Workspace` owns canonical UI data state. `CanvasEngine` receives a mutable
  render/interaction copy to avoid React updates at pointer-frame frequency,
  then reports completed mutations back through callbacks.
- Canvas rendering combines Canvas2D procedural celestial bodies/galaxies with
  a separate WebGL2 Gargantua layer. Core spatial primitives include viewport,
  spatial hashing/quadtree, Barnes-Hut layout, graph projection, LOD, and
  bounded sprite/texture caches.
- Supabase migrations define the intended production model, triggers, RLS,
  storage policies, reminders/retention, galaxies, and galaxy appearance, but
  the current UI is not connected to that persistence layer.
- Mobile is an early Skia renderer/i18n/crypto scaffold rather than a complete
  Expo Router application. Required Expo/native dependencies are declared but
  absent from the installed root lockfile/node_modules state.

**Added / modified / deleted:** None besides appending this audit entry.

**Checks run and exact results:**

- Targeted TypeScript for `packages/core`, `packages/canvas`, and `apps/web`:
  all passed.
- `npm run build:web`: first failed only because the managed sandbox prohibited
  Turbopack from binding a local port; rerun outside the sandbox passed. Next.js
  compiled, typechecked, and generated all 82 static pages.
- `npm run i18n:check`: passed 10 locales against 498 English keys. Warnings:
  13 German and 10 Italian values identical to English. Russian currently has
  526 keys; the checker still reports it complete.
- `node scripts/check-secrets.mjs`: passed, 134 files scanned.
- `npm run test`: failed because both core and canvas invoke Vitest but contain
  no test files. This is missing test coverage/configuration, not a failing
  assertion.
- `npm run typecheck`: core, canvas, and i18n passed; the overall command failed
  on mobile because Expo, Skia, React Native, gesture, reanimated, localization,
  and AsyncStorage modules/types are not installed. Web also passed separately.
- `npm run lint`: failed. Mobile cannot find the `expo` executable. The web
  script also uses `next lint`, which is obsolete in current Next.js, but Turbo
  stopped after the mobile failure before producing a separate useful web lint
  result.
- Turbo warns that workspace `apps/mobile` is absent from `package-lock.json`.
- Source inventory: 83 TS/TSX/SQL/MJS/CSS files totaling approximately 31,261
  lines, excluding generated `.next` and dependency content.

**Important current risks / inconsistencies:**

- `DEVAM.md` has stale Git claims: the celestial rewrite is already committed
  at `5846008`, and `main` matches `origin/main`.
- The root `verify` chain cannot currently pass because overall typecheck/lint
  include the incomplete mobile installation; tests also fail on zero tests.
- Product/domain comments describe an offline queue, HTTP boundaries, realtime
  sync, encryption, rich-text editing, and Supabase-backed auth/persistence
  that are designed in types/schema but not wired into the current web demo.
- Mobile `app.json` still contains placeholder EAS/App Store identifiers and
  references asset paths that need to be confirmed before mobile release work.
- The documented Gargantua bloom bug remains the principal known renderer bug;
  default bloom is deliberately zero as a mitigation.

**Pre-existing untracked work preserved:**

- `docs/readme/README.ru.md`
- `docs/readme/README.zh.md`

**Next step:** Await the user's concrete implementation task. Start from the
relevant subsystem above and re-run checks proportional to the changed scope.

---

## 2026-07-28 — Codex — v0.4 product overhaul intake and design gate

**Time:** 2026-07-28 (Asia/Seoul)

**User request:** Plan and implement a comprehensive Voynote overhaul covering
realistic living galaxies, persistent customization, right-click actions,
seven-day black-hole trash, a richer note editor, search/pinning, Supabase auth,
cosmic reminder events, landing-page storytelling, lifetime paywall, Lemon
Squeezy billing, local Chrome QA, GitHub push, and Vercel production deploy.

**Outcome so far:** Parsed the request into nine ordered implementation stages
and started the existing web app locally. Product Design workflow requires a
current screenshot audit and three independent visual directions before UI
implementation. That audit is currently blocked because this Codex session has
the in-app Browser capability but does not expose the Chrome capability/skill,
while the user explicitly required Chrome. No product/runtime code was changed.

**Plan created:**

1. Audit landing, demo, light theme, and interactions on localhost.
2. Generate exactly three independent visual directions and obtain selection.
3. Build persistence, Supabase client/auth, pinning, and seven-day trash.
4. Upgrade galaxies, bodies, cooling, motion, and cosmic-event rendering.
5. Build note search/list/context menus and the richer editor/create flow.
6. Redesign navigation, footer, light theme, brand/logo, and landing story.
7. Add free/trial/lifetime entitlements and Lemon Squeezy checkout/webhooks.
8. Reconcile SQL, Supabase, Vercel, GitHub, docs, tests, build, i18n, security.
9. Run browser QA, push GitHub, and deploy/verify Vercel production.

**Commands/checks:**

- `npm run dev` — running successfully at local port 3000 (Next.js ready in
  281 ms); Turbo still warns that `apps/mobile` is absent from the lockfile.
- Product Design user-context preflight — no saved Product Design context.
- `gh --version` — 2.92.0.
- `gh auth status` — not authenticated; GitHub publication will require login.
- `git status --short --branch` — `main` still matches `origin/main`; only the
  three handoff files and two pre-existing translated READMEs are untracked.

**Added / modified / deleted:** No product files. This worklog entry is the only
repository edit in this stage.

**Blockers / next step:** Enable the Chrome capability/extension for this
session, or explicitly permit the in-app Browser as the visual-audit fallback.
After browser capture, generate three visual directions and stop for selection
before implementation, as required by the Product Design workflow.

### Chrome setup follow-up

- Google Chrome 150 is installed and running.
- The official ChatGPT Chrome Extension `1.2.27221.15725_0` was installed and
  is enabled in the selected `Default` Chrome profile.
- Connection still fails because the native messaging host manifest
  `com.openai.codexextension.json` is absent and this session does not expose
  the Chrome browser capability (`Browser is not available: extension`).
- Per the browser security runbook, Codex did not create or repair the native
  host manually. The Chrome plugin must be reinstalled/activated from the
  Codex/ChatGPT Plugins UI, or the user must approve the in-app Browser fallback.

---

## 2026-07-28 — Codex — Chrome audit, visual direction selection, and v0.4 first slice

**Time:** 2026-07-28 14:58 KST (Asia/Seoul)

**User request:** Continue the comprehensive Voynote overhaul without omitting
any requirement; run and inspect localhost in Chrome, choose the most logical
of three visual directions, then proceed toward the full product, GitHub push,
and Vercel deployment.

**Outcome:** Repaired the supported Chrome plugin connection through the user-
performed reinstall, audited the current landing page, OLED demo, light theme,
search, and note-creation entry point, generated exactly three grounded visual
directions, and selected the second displayed direction (Cosmic Atlas) as the
implementation target. Implemented and browser-verified the first coherent
v0.4 slice. GitHub push and Vercel deployment were intentionally not performed:
the requested overhaul remains in progress and publishing this partial state
would misrepresent completion.

**Audit evidence:**

- Landing loaded at `/tr` with meaningful content, no framework overlay, and no
  application console errors. It has strong typography and atmosphere, but the
  hero copy competes with the live universe and later sections become too dark
  and static.
- Demo loaded at `/tr/demo` with 109 bodies and two canvases. The permanent top
  navigation consumes workspace space; 109 bodies plus link/beam layers obscure
  galaxy silhouettes.
- The old light theme erased most celestial texture against white and reduced
  Gargantua to a flat dark disc. This was confirmed visually in Chrome.
- The search input is functional and the note picker opens, but the current
  creation flow begins only with body selection rather than the requested
  galaxy → body → title → rich editor sequence.
- Chrome screenshots were saved under
  `/private/tmp/voynote-audit-2026-07-28/01-landing-oled.png` through
  `07-light-no-links.png` for this local audit session.

**Modified:**

- `apps/web/src/lib/appearance.ts` — appearance storage prefix advanced to v3
  so old non-zero link grades cannot override the new dormant connection state.
- `apps/web/src/components/canvas-controls.tsx` — note links and inter-galaxy
  beams now default to zero.
- `apps/web/src/components/neural-canvas.tsx` — light UI theme renders the
  universe on a dark astronomical atlas surface instead of white paper.
- `packages/canvas/src/renderer.ts` — fixed the real zero-strength edge bug:
  glow, arrowheads, labels, and particles now stop together when links are off.
- `apps/web/src/components/workspace.tsx` — demo notes, edges, galaxies,
  positions, style, pins, and deletion state persist locally; notes deleted for
  more than seven days are purged with their edges; link and beam painting is
  forced off for this design phase; note and galaxy right-click menus gained
  working pin/unpin actions.
- `apps/web/src/components/note-panel.tsx` — pinned galaxies/notes sort first;
  Kara Delik is always visible with a locale-formatted seven-day label; the
  note editor gained a working pin control.
- `apps/web/src/app/[locale]/demo/page.tsx` — passes localized pin/unpin labels.
- `DEVAM.md` — current v0.4 direction and first-slice status added.

**Added / deleted:** No product files added or deleted. Generated ideation images
remain preview artifacts under Codex generated-image storage and are not yet
project assets. Pre-existing untracked translation and handoff files were not
overwritten or staged.

**Checks run and exact results:**

- Chrome connection diagnostics: Chrome 150 running; official extension
  installed/enabled; native host manifest present and correct after reinstall.
- Chrome audit: landing/demo/light pages loaded; no Next.js error overlay.
- Browser verification after implementation: light theme remained `light` for
  DOM chrome while the canvas retained a dark, readable universe; screenshot
  `07-light-no-links.png` confirmed link/beam lines were absent; Kara Delik
  displayed `7 gün` and count `0`.
- `npx tsc --noEmit -p packages/canvas/tsconfig.json` — passed.
- `npx tsc --noEmit -p apps/web/tsconfig.json` — passed.
- `git diff --check` — passed.
- Prettier ran on all seven modified product files.
- Chrome reported three identical message-channel errors from the installed
  Funlingo translation extension, whose injected UI was also visible in the DOM;
  these were not emitted by Voynote.

**Unresolved / precise next step:**

1. Build the requested galaxy → celestial body → title → rich editor creation
   flow and the professional note-list/editor hierarchy from the selected
   Cosmic Atlas visual target.
2. Continue real galaxy rendering, cosmic reminder events, Supabase/auth,
   paywall/Lemon Squeezy, landing/brand, SQL/docs/i18n, and full QA in the active
   plan before any publication.
3. Run design QA against the selected generated reference at 1440×1024; create
   `design-qa.md` only when the implemented surface can be compared honestly.
4. After the complete verification chain, authenticate GitHub/Vercel as needed,
   commit only owned changes, push, deploy, and verify production.

## 2026-07-28 15:12 KST — Rich note creation and reversible galaxy Black Hole

Continued the selected Cosmic Atlas direction with two complete interaction
slices. Replaced the body-only note picker with a galaxy → celestial body →
compose flow, and exposed the same practical authoring tools in the normal note
editor. Completed the Black Hole model so deleting a galaxy is reversible and
preserves its membership instead of orphaning its notes.

**Added:**

- `apps/web/src/components/note-creation-flow.tsx` — three-stage note creation
  with galaxy/body selection, title and body composition, tags, image input,
  bold/italic/list/to-do/link/drawing/voice/grid/table/pen/reminder controls.

**Modified:**

- `apps/web/src/components/workspace.tsx` — consumes the rich creation draft;
  persists created content; deletes a galaxy and its live member notes/edges as
  one soft-deleted unit; restores that exact unit; purges galaxies after the
  seven-day retention window; empties notes, edges and galaxies together.
- `apps/web/src/components/note-panel.tsx` — functional authoring toolbar in the
  regular editor; Black Hole list displays both galaxies and notes and can
  restore either; counts the complete swallowed set.

**Chrome verification:**

- Created `Kozmik hatırlatıcı denemesi` through Method → Okyanus dünyası →
  composer, inserted a to-do item and tag, reloaded, and confirmed the title and
  Method count persisted (17). No application overlay appeared.
- Deleted Inbox: it disappeared with its six member notes, the live count fell
  from 110 to 104, and `Yutulanlar` reported 7 (one galaxy + six notes).
- Restored the Inbox galaxy from `Yutulanlar`: Inbox returned with six notes,
  the Black Hole count returned to zero, and no application overlay appeared.
- Editor screenshot: `/private/tmp/voynote-audit-2026-07-28/10-rich-editor.png`.

**Checks:** `npx tsc --noEmit -p apps/web/tsconfig.json` passed;
`git diff --check` passed; Prettier passed; `npm run build:web` passed (82 static
pages generated). GitHub/Vercel publication remains
deferred until the requested overhaul has a verified, coherent release state.

## 2026-07-28 15:18 KST — Real reminder scheduling and cosmic event

Converted the reminder control from inserted placeholder text into a working
schedule. Note creation now accepts a local date/time and one of three reusable
event directions: neutron-star collision, galaxy collision, or supernova. The
record uses the existing core `Reminder` and `ReminderState` model; the chosen
visual event is carried by a reserved `cosmic:*` tag so it persists without a
schema fork.

**Added:**

- `apps/web/src/components/cosmic-reminder-event.tsx` — accessible full-screen
  event presentation with collision bodies, shockwave, star field, event copy,
  focusable dismissal, and reduced-motion support.

**Modified:**

- `apps/web/src/components/note-creation-flow.tsx` — real datetime-local and
  cosmic-event controls; the datetime uses the input event for reliable native
  picker and browser-automation interoperability.
- `apps/web/src/components/workspace.tsx` — stores reminders, checks due notes
  once per second, records the first fire, and opens the persisted event kind.
- `apps/web/src/components/note-panel.tsx` — scheduled/fired reminder status is
  visible in the regular editor.
- `apps/web/src/app/globals.css` — collision, shockwave, starfield and event
  variants, with a reduced-motion fallback.

**Chrome verification:** Created a past-due note named `Bulanık tarih testi`;
the neutron-star collision alertdialog appeared, the screenshot was saved as
`/private/tmp/voynote-audit-2026-07-28/11-cosmic-reminder.png`, dismissal
returned to the editor, and the note displayed `Event fired`. No application
error overlay appeared.

## 2026-07-28 15:24 KST — Interactive cosmic reminder landing showcase

Reused the production reminder event rather than building a disconnected
marketing animation. The landing page now has a full-screen chapter for the
product's distinctive reminder behavior: visitors choose neutron collision,
galaxy merger, or supernova and launch the same accessible event surface used
by a due note.

**Added:**

- `apps/web/src/components/cosmic-reminder-showcase.tsx` — dark astronomical
  showcase card, event selector and explicit preview action. It remains dark in
  the light site theme so the space content retains contrast and texture.

**Modified:**

- `apps/web/src/app/[locale]/page.tsx` — inserted the reminder chapter between
  note cooling and Gargantua, preserving the one-idea-per-screen sequence.
- `apps/web/src/components/cosmic-reminder-event.tsx` — Turkish event titles,
  status copy and dismissal; English remains the fallback for other locales.
- `apps/web/src/components/workspace.tsx` — passes the active locale to due-note
  events.

**Chrome verification:** Turkish landing showed all three choices; selecting
Supernova opened an alertdialog with `Bir yıldız süpernovaya dönüştü` and
`Evrene dön`; dismissal returned to the same chapter. The showcase was then
verified visually in Light theme after its contrast pass. No application error
overlay appeared. Chrome evidence was captured during the live browser session.

**Checks:** production `npm run build:web` passed and generated all 82 static
pages; `git diff --check` passed; the standalone web TypeScript check passed
after the build. An earlier parallel TypeScript invocation briefly observed two
`.next/types` files while Next was regenerating that directory; rerunning it
sequentially passed with no code changes.

## 2026-07-28 15:38 KST — Light theme removed; OLED is the product theme

Following a fresh four-screen Chrome audit, removed the light/system/plain-dark
theme states rather than continuing to patch a visual mode that conflicts with
Voynote's information architecture. Old theme cookies are migrated on the
blocking first-paint script, so returning light-theme users cannot flash white
or restore the removed mode.

**Modified:**

- `apps/web/src/components/site-header.tsx` — removed the theme selector from
  the top-right controls; language and profile/auth actions retain their places.
- `apps/web/src/components/theme-provider.tsx` — reduced the theme contract to
  OLED only; first paint forces `data-theme="oled"`, dark browser controls and
  an updated cookie regardless of old `light`, `dark`, or `system` values.
- `apps/web/src/components/neural-canvas.tsx` — canvas receives the single OLED
  theme directly; the former light-theme exception is gone.
- `apps/web/src/app/globals.css` — removed plain-dark and light token override
  blocks. The root OLED token set is now the only visual environment.

**Deleted:** `apps/web/src/components/theme-toggle.tsx`; no theme selection UI
remains.

**Chrome verification:** landing and demo both reported `data-theme="oled"`
and `color-scheme: dark`; no System/OLED/Dark/Light radio controls remained;
both screens rendered correctly with no application error overlay.

## 2026-07-28 15:48 KST — Landing motion reset and cinematic astronomy pass

Rebuilt the landing's weakest demonstrations after the user identified the
Galaxy View, Infinite Canvas, Deleting Is a Place and cosmic formation events
as artificial, erratic or blank. The landing no longer runs several competing
continuous animation loops.

**Added project assets (built-in Image Gen, then WebP optimized):**

- `apps/web/public/images/cosmic/galaxy-merger.webp` — telescope-style interacting
  spiral galaxies for Galaxy View and galaxy reminder events.
- `apps/web/public/images/cosmic/black-hole-deletion.webp` — gravitationally
  lensed black hole with an approaching fragment for the deletion chapter.
- `apps/web/public/images/cosmic/supernova-remnant.webp` — restrained supernova /
  kilonova remnant for reminder and stellar-event presentation.
- `apps/web/src/components/landing-cinematic-figure.tsx` — stable responsive
  `next/image` presentation with a restrained vignette and caption.

**Modified:**

- `apps/web/src/components/hero-board.tsx` — removed perpetual camera drift and
  breathing zoom; disabled neural activity and all connection/axon painting;
  frames the authored galaxies more closely and remains stable after framing.
- `apps/web/src/app/[locale]/page.tsx` — replaced the synthetic three-card
  Galaxy View diagram with the cinematic galaxy merger; replaced the rotating
  planet catalogue with a stable real Voynote board; replaced the fallible
  below-fold WebGL black-hole figure with the deterministic cinematic asset.
- `apps/web/src/components/cosmic-reminder-event.tsx` and `globals.css` — removed
  CSS sphere collisions and shockwave loops; events now use the cinematic
  images with one short 700 ms arrival and no perpetual motion.

**Chrome verification:** inspected all changed landing chapters. The stable
canvas showed no connection spaghetti, the black-hole chapter could no longer
be blank, and the triggered Turkish kilonova event rendered the new full-screen
image with working dismissal. No application error overlay appeared.

**Checks:** Prettier, standalone web TypeScript, `git diff --check`, and the
production web build all passed; Next generated 82 static pages.

## 2026-07-28 15:56 KST — Hero Cosmic Atlas v2 and reminder showcase redesign

Replaced the remaining dated hero canvas and amateur reminder glyphs. The hero
now uses one art-directed cinematic scene with three spiral galaxies, a modern
gravitationally lensed black hole, and a deliberately empty true-black reading
field behind the headline. Mobile uses a separate focal position so celestial
detail remains visible instead of cropping to empty black.

**Added asset:**

- `apps/web/public/images/cosmic/hero-cosmic-atlas-v2.webp` — generated with the
  built-in Image Gen tool as a premium telescope-style 16:9 hero, then converted
  to a 118 KB WebP. The prompt required multiple realistic spiral galaxies, a
  physically plausible black hole, deep black central copy space, controlled
  highlights, no text/UI/spacecraft and no fantasy/neon treatment.

**Modified:**

- `apps/web/src/app/[locale]/page.tsx` — static art-directed hero background,
  layered true-black copy field, tighter display typography and mobile focal
  position; the former live demo engine is no longer used behind the headline.
- `apps/web/src/components/cosmic-reminder-showcase.tsx` — removed all text
  glyphs and faux icons; added a large cinematic event preview, image-backed
  selectable event cards, stronger hierarchy and one high-contrast action.

**Chrome verification:** desktop hero clearly displayed the current galaxies
and black hole around a legible headline; the reminder showcase displayed all
three photographic selectors and correctly changed its pressed state; mobile
390 × 844 retained celestial detail and readable copy. No application error
overlay appeared.

**Checks:** Prettier, standalone web TypeScript, `git diff --check`, and the
production build passed; 82 static pages generated.

## 2026-07-28 16:18 KST — Note → World → Galaxy hero story

Strengthened the top section's product meaning without replacing the Cosmic
Atlas composition the user approved. The hero now explicitly identifies
Voynote as a universe-themed note-taking app and demonstrates its core model:
a written note becomes a living world and joins a galaxy.

**Added:**

- `apps/web/src/components/hero-note-journey.tsx` — a restrained 12-second
  desktop hero sequence using Voynote's real `BodyOrb` celestial renderer: a
  glass note card resolves into a terran world, then arrives in its galaxy.
  The sequence is decorative, cannot intercept input, and collapses to a static
  explanatory capsule when reduced motion is requested.

**Modified:**

- `apps/web/src/app/[locale]/page.tsx` — mounted the journey inside the existing
  hero artwork while preserving the headline, CTAs and cinematic focal points.
- `apps/web/src/app/globals.css` — added three low-frequency, opacity/transform
  keyframes with no camera drift or perpetual erratic celestial movement.
- `packages/i18n/src/locales/en.ts` and `tr.ts` — made the badge and subtitle
  unambiguously communicate note → world and folder → galaxy.
- Eight other locale files — repaired an existing joined-line formatting issue
  discovered by the translation completeness check.

**Chrome verification:** the note and world phases were inspected in the user's
Chrome at the live localhost route. The badge, headline and CTA hierarchy stay
present, the first phase does not cover the core copy, no horizontal overflow
was introduced, and Chrome reported no application console errors.

## 2026-07-28 16:31 KST — Interactive landing note-creation journey

Expanded the hero metaphor into a dedicated, controllable product demonstration
immediately after the hero. It presents Voynote's real creation model as one
coherent sequence instead of another generic feature card.

**Added:**

- `apps/web/src/components/landing-note-creation-showcase.tsx` — three working
  tabs for writing a rich note, selecting its living world, and placing that
  world inside a spiral Product galaxy. The showcase auto-advances every 4.2
  seconds, remains directly controllable, stops automatic motion for reduced
  motion users, and uses the real `BodyOrb` / `GalaxyOrb` renderers.

**Modified:**

- `apps/web/src/app/[locale]/page.tsx` — added a full-height product-story
  chapter after the hero, with Turkish/English-first explanatory copy and an
  English fallback for other locales.
- `apps/web/src/app/globals.css` — added a short 560 ms stage transition using
  opacity, position, scale and light blur; reduced-motion removes it.

**Chrome verification:** all three tabs were clicked in sequence. The rich note,
living-world message and galaxy-arrival state each became visible; the final
state retained a readable reminder status and used the real spiral/body output.

**Checks:** Prettier, web TypeScript, locale completeness, `git diff --check`,
and the production web build passed; Next generated all 82 static pages. A fresh
Chrome tab loaded the new chapter with zero console errors.

## 2026-07-28 16:52 KST — Photoreal creation story, mobile repair and brand v2

Replaced the remaining synthetic landing-showcase astronomy and the legacy
neuron logo after the user requested a more professional, real presentation and
a completely new brand mark.

**Generated with built-in ImageGen:**

- `apps/web/public/images/cosmic/note-world-arrival-v2.webp` — 145 KB cinematic
  observatory-style spiral galaxy and atmospheric terran world, art-directed to
  avoid orbital lines, dotted diagrams, neon fantasy and plastic 3D rendering.
- `apps/web/public/images/brand/voynote-mark-v2.webp` — 127 KB transparent brand
  emblem: a folded note surface becoming a world inside a spiral orbit. The
  built-in output was generated on chroma green, locally keyed to alpha,
  validated, then WebP optimized.

**Modified:**

- `landing-note-creation-showcase.tsx` — real imagery now carries both world and
  galaxy states; the write state uses a denser product-editor hierarchy with
  draft, celestial-body and reminder metadata. Mobile gets compact horizontal
  tabs, responsive type, reduced padding and a single focused visual stage.
- `brand-mark.tsx` — deleted the old handcrafted neuron SVG implementation and
  now presents the generated Voynote v2 mark.
- `site-header.tsx` and `language-switcher.tsx` — tightened phone gutters,
  control spacing, language width, CTA typography and hid the nonessential Beta
  chip on phones to remove header overflow.

**Checks:** web TypeScript, Prettier, locale completeness, diff integrity and a
fresh production build passed; all 82 static pages generated. Chrome loaded the
new mark and real imagery without application console errors.
