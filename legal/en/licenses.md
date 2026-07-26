---
title: Open Source Licences
version: 1.0.0
effective: 2026-07-27
lastUpdated: 2026-07-27
locale: en
authoritative: true
---

# Open Source Licences

**Version 1.0.0 · 27 July 2026**

Voynote is built on open source software. This page lists what we depend on and
under what terms, because attribution is a licence obligation, not a courtesy.

An always-current machine-readable list can be regenerated at any time:

```bash
npm run licenses
```

---

## Runtime dependencies

| Package | Licence | Used for |
| --- | --- | --- |
| [Next.js](https://github.com/vercel/next.js) | MIT | The web framework and its App Router |
| [React](https://github.com/facebook/react) / React DOM | MIT | UI rendering |
| [Tailwind CSS](https://github.com/tailwindlabs/tailwindcss) | MIT | Styling system |
| [Zod](https://github.com/colinhacks/zod) | MIT | Runtime schema validation |
| [Zustand](https://github.com/pmndrs/zustand) | MIT | Client state |
| [supabase-js](https://github.com/supabase/supabase-js) | MIT | Database, auth and storage client |
| [@supabase/ssr](https://github.com/supabase/auth-helpers) | MIT | Server-side session handling |
| [Expo](https://github.com/expo/expo) | MIT | Mobile runtime and build tooling |
| [React Native](https://github.com/facebook/react-native) | MIT | Mobile UI |
| [React Native Skia](https://github.com/Shopify/react-native-skia) | MIT | Mobile canvas rendering |
| [React Native Reanimated](https://github.com/software-mansion/react-native-reanimated) | MIT | Mobile gesture and animation |

## Build and development dependencies

| Package | Licence |
| --- | --- |
| [TypeScript](https://github.com/microsoft/TypeScript) | Apache-2.0 |
| [Turborepo](https://github.com/vercel/turborepo) | MPL-2.0 |
| [Vitest](https://github.com/vitest-dev/vitest) | MIT |
| [Prettier](https://github.com/prettier/prettier) | MIT |
| [ESLint](https://github.com/eslint/eslint) | MIT |

## Services

Voynote runs on **Supabase** (Postgres, Auth, Storage) and **Vercel** (hosting
and CDN). These are services rather than bundled code, so they carry no
attribution obligation — they are listed for completeness and because you should
know whose infrastructure holds your data. See the
[Privacy Policy](/legal/privacy) for the data protection terms.

---

## Fonts and icons

- **Typefaces** — none are bundled. Voynote uses the system font stack
  (`system-ui`, San Francisco, Segoe UI, Roboto, and the Noto CJK families where
  the platform provides them). No webfont is downloaded, which is both faster
  and means no font CDN sees your visitors.
- **Icons** — all icons in the interface are hand-written inline SVG, authored
  for this project and covered by the project's own licence below.
- **Logo** — the Voynote mark is original work. It is *not* covered by the
  source licence; see below.

---

## Voynote's own licence

The Voynote source code is published at
[github.com/GhostFelina/Voynote](https://github.com/GhostFelina/Voynote) under
the terms in the repository's `LICENSE` file.

**The Voynote name, logo and brand assets are excluded** from that licence and
remain the property of GhostFelina. You may fork the code; please do not ship it
under our name, because then neither of us can tell users which one they are
running.

---

## Corrections

If we have attributed something incorrectly, or missed a dependency that
requires attribution, that is a bug — email **kopukfad@gmail.com** and it will
be fixed in the next release.
