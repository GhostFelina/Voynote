# Versions

Every released version of Voynote, newest first.

Versions follow [Semantic Versioning](https://semver.org). Before `1.0.0` a
**minor** bump may change behaviour in a way that requires attention; a
**patch** never will.

Each row corresponds to a git tag (`v0.1.0`), so any version can be checked out
exactly as it was deployed:

```bash
git checkout v0.1.0
```

Releases are cut with `npm run release <patch|minor|major> --notes "…"`, which
bumps every manifest, the mobile build numbers, this file and the changelog in
one commit — see `scripts/release.mjs`.

| Version | Date | Summary |
| --- | --- | --- |
<!-- releases -->
| `0.3.0` | 2026-07-27 | The landing page is chapters, not a card grid; the notes panel has Apple Notes' row anatomy. |
| `0.2.3` | 2026-07-27 | Bloom, ported from BlackHolock; the hole matches its saved grade. |
| `0.2.2` | 2026-07-27 | The lensed sky is back: stars bend into arcs around Gargantua. |
| `0.2.1` | 2026-07-27 | Gargantua was drawn upside down; the hole now moves and tilts correctly. |
| `0.2.0` | 2026-07-27 | The freeze is gone: notes are stars, Gargantua is the wastebasket, and the board has a sky. |
| `0.1.0` | 2026-07-27 | First cut: monorepo, neural canvas engine, galaxies, 10 locales, Supabase schema with RLS, legal centre. |

---

## What each part means

| Bump | When | Example |
| --- | --- | --- |
| **major** | A stored board from the previous version needs migrating, or a documented API changes shape | `0.9.0` → `1.0.0` |
| **minor** | New capability, or a change in behaviour worth reading about | `0.1.0` → `0.2.0` |
| **patch** | Fixes and internal work, no behaviour change | `0.1.0` → `0.1.1` |

## Deployment mapping

| Surface | How the version reaches it |
| --- | --- |
| **Web** | Vercel deploys every push to `main`; the tag makes a deployment traceable to a tree |
| **iOS** | `expo.ios.buildNumber` increments on every release and never repeats — App Store Connect rejects a reused build number |
| **Android** | `expo.android.versionCode` increments on every release, same rule |
| **Database** | Migrations are numbered independently in `supabase/migrations/`; they roll forward only |

Database migrations are deliberately *not* tied to the app version. A schema
change usually ships one release ahead of the code that uses it, so that a
rollback of the app does not strand the database.
