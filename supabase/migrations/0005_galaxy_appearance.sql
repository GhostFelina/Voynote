-- ============================================================================
-- Voynote — galaxy appearance and placement
-- ============================================================================
-- Migration : 0005_galaxy_appearance
--
-- Three columns, each of which exists because the client grew a control the
-- schema could not remember.
--
--  * **`is_pinned`** — a galaxy's centre is normally *derived*: it follows the
--    centre of mass of its member notes, which is right until somebody drags
--    the galaxy somewhere deliberately, at which point the next measurement
--    snaps it straight back. Pinning is how a position stops being a derivation
--    and becomes a decision. Note that `x`/`y` remain a cache for every
--    unpinned galaxy, exactly as 0004 describes; this flag is what says "not
--    for this one".
--
--  * **`core`** — what is drawn at the centre: a black hole, a star, a pulsar,
--    or a binary pair. Deliberately **nullable**, and null is the normal state.
--    The client derives a stable core by hashing the galaxy id, which is what
--    gives a new board its variety without asking anyone to make nine cosmetic
--    choices before they have written anything. A non-null value means a human
--    overrode that, and only overrides are worth storing.
--
--  * **`glow`** — how brightly this region's notes burn. Per galaxy rather than
--    per board because the reason to turn one down is almost always local: an
--    archive you keep but do not want shouting, or a dense cluster whose bloom
--    is drowning its neighbour.
--
-- All three are additive and nullable-or-defaulted, so an older client that has
-- never heard of them keeps working unchanged.
-- ============================================================================

alter table public.galaxies
  add column if not exists is_pinned boolean not null default false;

alter table public.galaxies
  add column if not exists core text
    check (core is null or core in ('blackhole', 'sun', 'pulsar', 'binary'));

-- Bounded rather than free: the renderer multiplies a halo by this, and an
-- unbounded value is a way to make a board unreadable (or to blow out the
-- compositor) with one bad write.
alter table public.galaxies
  add column if not exists glow double precision not null default 1
    check (glow between 0 and 4);

comment on column public.galaxies.is_pinned is
  'The user placed this galaxy by hand; x/y are authoritative rather than a cache of the member centroid.';

comment on column public.galaxies.core is
  'Overrides the core body drawn at the centre. Null means derive it from the id, which is the normal state.';

comment on column public.galaxies.glow is
  'Brightness multiplier for this region''s notes. 1 is normal.';
