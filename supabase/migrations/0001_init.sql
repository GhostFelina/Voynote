-- ============================================================================
-- Voynote — initial schema
-- ============================================================================
-- Migration : 0001_init
-- Created   : 2026-07-26
--
-- Design notes
-- ------------
-- * Row Level Security is enabled on every table with no exceptions. Supabase
--   exposes PostgREST directly to the browser, so a table without RLS is a
--   public table. There is no "we'll add policies later" here.
--
-- * Access is decided by `workspace_members`, not by ownership alone, so
--   sharing a workspace later requires no schema change. A private user is just
--   a workspace with one member.
--
-- * `rev` on mutable rows is a monotonic counter maintained by a trigger. The
--   sync layer resolves conflicts with last-writer-wins on (rev, updated_at);
--   without a server-assigned counter, two offline devices with skewed clocks
--   can silently lose an edit.
--
-- * Deletes are soft (`deleted_at`) so the 30-day restore window in the UI is
--   real. `0003_retention.sql` holds the job that hard-deletes afterwards.
--
-- * The CHECK constraint value lists mirror the TypeScript unions in
--   `packages/core/src/constants.ts`. Change both together.
-- ============================================================================

set check_function_bodies = off;

-- ---------------------------------------------------------------------------
-- Extensions
-- ---------------------------------------------------------------------------

create extension if not exists "pgcrypto" with schema extensions;
-- Trigram index support for fuzzy title search.
create extension if not exists "pg_trgm" with schema extensions;

-- ---------------------------------------------------------------------------
-- Profiles
-- ---------------------------------------------------------------------------
-- One row per auth user. Holds preferences and, importantly, the record of
-- consent required by GDPR art. 7(1) and KVKK m.10 — an explicit, timestamped,
-- versioned record, not a boolean.

create table if not exists public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  display_name  text check (char_length(display_name) <= 120),
  avatar_url    text check (char_length(avatar_url) <= 1024),
  locale        text not null default 'en'
                check (locale in ('en','es','tr','de','zh','ko','ja','it','ru','pt')),
  timezone      text not null default 'UTC' check (char_length(timezone) <= 64),
  theme         text not null default 'oled'
                check (theme in ('system','oled','dark','light')),

  -- { terms: {version, acceptedAt}, privacy: {...}, analytics: bool, ... }
  consents      jsonb not null default '{}'::jsonb,

  -- Set when the user asks for deletion; the retention job does the rest.
  -- Keeping the request as data (rather than deleting immediately) is what lets
  -- us honour the "restore within 30 days" promise and still prove compliance.
  deletion_requested_at timestamptz,

  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

comment on table public.profiles is
  'User profile and consent record. One row per auth.users entry.';
comment on column public.profiles.consents is
  'Versioned, timestamped consent record (GDPR art. 7(1), KVKK m.10).';

-- ---------------------------------------------------------------------------
-- Workspaces & membership
-- ---------------------------------------------------------------------------

create table if not exists public.workspaces (
  id          uuid primary key default extensions.gen_random_uuid(),
  owner_id    uuid not null references auth.users (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 120),
  slug        text not null unique check (slug ~ '^[a-z0-9-]{2,64}$'),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists workspaces_owner_idx on public.workspaces (owner_id);

create table if not exists public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  role         text not null default 'viewer'
               check (role in ('owner','admin','editor','commenter','viewer')),
  created_at   timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create index if not exists workspace_members_user_idx on public.workspace_members (user_id);

-- ---------------------------------------------------------------------------
-- Access helpers
-- ---------------------------------------------------------------------------
-- These are SECURITY DEFINER so a policy can read `workspace_members` without
-- that read being subject to its own RLS — the classic infinite-recursion trap
-- when a membership table's policy queries the membership table.
--
-- `search_path` is pinned on every one of them. A SECURITY DEFINER function
-- with a mutable search_path is a privilege-escalation hole.

create or replace function public.is_workspace_member(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.workspace_members m
    where m.workspace_id = target
      and m.user_id = auth.uid()
  );
$$;

create or replace function public.can_edit_workspace(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.workspace_members m
    where m.workspace_id = target
      and m.user_id = auth.uid()
      and m.role in ('owner','admin','editor')
  );
$$;

create or replace function public.is_workspace_admin(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.workspace_members m
    where m.workspace_id = target
      and m.user_id = auth.uid()
      and m.role in ('owner','admin')
  );
$$;

-- Board-level shortcuts, so note/edge policies do not repeat the join.
create or replace function public.can_read_board(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.boards b
    where b.id = target
      and b.deleted_at is null
      and (
        public.is_workspace_member(b.workspace_id)
        -- Anonymous read of a link-shared or public board.
        or b.share_scope in ('link','public')
      )
  );
$$;

create or replace function public.can_edit_board(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.boards b
    where b.id = target
      and b.deleted_at is null
      and public.can_edit_workspace(b.workspace_id)
  );
$$;

-- ---------------------------------------------------------------------------
-- Boards
-- ---------------------------------------------------------------------------

create table if not exists public.boards (
  id            uuid primary key default extensions.gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces (id) on delete cascade,
  owner_id      uuid not null references auth.users (id) on delete cascade,

  title         text not null check (char_length(title) between 1 and 160),
  description   text not null default '' check (char_length(description) <= 2000),
  icon          text not null default '🧠' check (char_length(icon) <= 8),

  background    text not null default 'void'
                check (background in ('void','grid','dots','nebula')),
  accent_color  text not null default '#7C5CFF'
                check (accent_color ~ '^#[0-9a-fA-F]{6}$'),
  viewport      jsonb not null default '{"x":0,"y":0,"zoom":1}'::jsonb,

  physics_enabled boolean not null default false,
  snap_to_grid    boolean not null default false,

  share_scope   text not null default 'private'
                check (share_scope in ('private','link','public')),
  -- Unguessable by construction: 22 chars from a 33-symbol alphabet ≈ 110 bits.
  share_slug    text unique check (share_slug ~ '^[a-z0-9]{8,64}$'),

  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  rev           bigint not null default 0
);

create index if not exists boards_workspace_idx
  on public.boards (workspace_id) where deleted_at is null;
create index if not exists boards_owner_idx
  on public.boards (owner_id) where deleted_at is null;
create index if not exists boards_share_slug_idx
  on public.boards (share_slug) where share_slug is not null;

-- A shared board must actually have a slug, and a private one must not keep a
-- stale slug lying around — revoking sharing has to really revoke it.
alter table public.boards drop constraint if exists boards_share_slug_consistency;
alter table public.boards add constraint boards_share_slug_consistency check (
  (share_scope = 'private' and share_slug is null)
  or (share_scope in ('link','public') and share_slug is not null)
);

-- ---------------------------------------------------------------------------
-- Notes (neurons)
-- ---------------------------------------------------------------------------

create table if not exists public.notes (
  id            uuid primary key default extensions.gen_random_uuid(),
  board_id      uuid not null references public.boards (id) on delete cascade,
  workspace_id  uuid not null references public.workspaces (id) on delete cascade,
  owner_id      uuid not null references auth.users (id) on delete cascade,

  kind          text not null default 'note'
                check (kind in ('note','image','video','audio','file','link','frame')),
  title         text not null default '' check (char_length(title) <= 200),

  -- Plaintext body. NULL when the note is end-to-end encrypted; the server
  -- genuinely does not have it in that case.
  content       jsonb,
  content_text  text check (char_length(content_text) <= 1000000),

  -- The E2EE envelope: {v, alg, kdf, iterations, salt, iv, ciphertext, hint}.
  -- Opaque to the database by design.
  encrypted     jsonb,
  is_encrypted  boolean not null default false,
  is_hidden     boolean not null default false,

  x             double precision not null check (x between -500000 and 500000),
  y             double precision not null check (y between -500000 and 500000),
  width         double precision not null default 260 check (width between 80 and 8000),
  height        double precision not null default 150 check (height between 48 and 8000),
  z             integer not null default 0,
  rotation      double precision not null default 0 check (rotation between -180 and 180),

  style         jsonb not null default '{}'::jsonb,
  tags          text[] not null default '{}',

  frame_id      uuid references public.notes (id) on delete set null,

  is_pinned     boolean not null default false,
  is_locked     boolean not null default false,
  is_collapsed  boolean not null default false,

  reminder        jsonb,
  reminder_state  jsonb,

  asset_path    text check (char_length(asset_path) <= 512),
  asset_mime    text check (char_length(asset_mime) <= 128),
  asset_bytes   bigint check (asset_bytes between 0 and 52428800),

  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  rev           bigint not null default 0
);

-- An encrypted note must carry an envelope and must not carry plaintext.
-- Enforced here rather than only in the client, because the client is not a
-- trust boundary.
alter table public.notes drop constraint if exists notes_encryption_consistency;
alter table public.notes add constraint notes_encryption_consistency check (
  (is_encrypted = false and encrypted is null)
  or (is_encrypted = true and encrypted is not null and content is null and content_text is null)
);

alter table public.notes drop constraint if exists notes_tag_limit;
alter table public.notes add constraint notes_tag_limit check (array_length(tags, 1) is null or array_length(tags, 1) <= 32);

create index if not exists notes_board_idx
  on public.notes (board_id) where deleted_at is null;
create index if not exists notes_workspace_idx
  on public.notes (workspace_id) where deleted_at is null;
create index if not exists notes_owner_updated_idx
  on public.notes (owner_id, updated_at desc) where deleted_at is null;
create index if not exists notes_tags_idx
  on public.notes using gin (tags);
-- Trigram index on the title: powers server-side fuzzy search for boards too
-- large to keep entirely on the client.
create index if not exists notes_title_trgm_idx
  on public.notes using gin (title extensions.gin_trgm_ops);

-- Partial index for the reminder scheduler. It only ever asks for rows that
-- have a reminder and are not done, so indexing the rest would be waste.
create index if not exists notes_reminder_due_idx
  on public.notes (((reminder_state ->> 'nextFireAt')::timestamptz))
  where reminder is not null
    and deleted_at is null
    and (reminder_state ->> 'completedAt') is null;

-- ---------------------------------------------------------------------------
-- Edges (synapses)
-- ---------------------------------------------------------------------------

create table if not exists public.edges (
  id            uuid primary key default extensions.gen_random_uuid(),
  board_id      uuid not null references public.boards (id) on delete cascade,
  source_id     uuid not null references public.notes (id) on delete cascade,
  target_id     uuid not null references public.notes (id) on delete cascade,

  kind          text not null default 'arrow'
                check (kind in ('arrow','bidirectional','line','dashed','flow')),
  source_anchor text not null default 'auto' check (source_anchor in ('auto','n','e','s','w')),
  target_anchor text not null default 'auto' check (target_anchor in ('auto','n','e','s','w')),

  label         text not null default '' check (char_length(label) <= 160),
  color         text not null default '#5B7CFA' check (color ~ '^#[0-9a-fA-F]{6}$'),
  width         double precision not null default 1.5 check (width between 0.5 and 24),
  curvature     double precision not null default 0.35 check (curvature between 0 and 1),
  weight        double precision not null default 1 check (weight between 0 and 10),
  animated      boolean not null default false,

  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  rev           bigint not null default 0,

  constraint edges_no_self_loop check (source_id <> target_id)
);

create index if not exists edges_board_idx
  on public.edges (board_id) where deleted_at is null;
create index if not exists edges_source_idx on public.edges (source_id);
create index if not exists edges_target_idx on public.edges (target_id);

-- One edge per ordered pair per board. Partial so a soft-deleted edge does not
-- block re-creating the same connection later.
create unique index if not exists edges_unique_pair_idx
  on public.edges (board_id, source_id, target_id) where deleted_at is null;

-- ---------------------------------------------------------------------------
-- Attachments
-- ---------------------------------------------------------------------------

create table if not exists public.attachments (
  id            uuid primary key default extensions.gen_random_uuid(),
  note_id       uuid not null references public.notes (id) on delete cascade,
  workspace_id  uuid not null references public.workspaces (id) on delete cascade,
  owner_id      uuid not null references auth.users (id) on delete cascade,

  storage_path  text not null unique check (char_length(storage_path) <= 512),
  mime          text not null check (char_length(mime) <= 128),
  bytes         bigint not null check (bytes between 0 and 52428800),
  width         integer,
  height        integer,
  -- SHA-256 of the content, so re-uploading the same file de-duplicates.
  checksum      text check (checksum ~ '^[0-9a-f]{64}$'),

  created_at    timestamptz not null default now(),
  deleted_at    timestamptz
);

create index if not exists attachments_note_idx on public.attachments (note_id);
create index if not exists attachments_workspace_idx on public.attachments (workspace_id);

-- ---------------------------------------------------------------------------
-- Triggers: updated_at and rev
-- ---------------------------------------------------------------------------

create or replace function public.touch_row()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  -- Server-assigned so two offline clients cannot both claim the same revision.
  new.rev := coalesce(old.rev, 0) + 1;
  return new;
end;
$$;

drop trigger if exists boards_touch on public.boards;
create trigger boards_touch before update on public.boards
  for each row execute function public.touch_row();

drop trigger if exists notes_touch on public.notes;
create trigger notes_touch before update on public.notes
  for each row execute function public.touch_row();

drop trigger if exists edges_touch on public.edges;
create trigger edges_touch before update on public.edges
  for each row execute function public.touch_row();

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();

drop trigger if exists workspaces_touch on public.workspaces;
create trigger workspaces_touch before update on public.workspaces
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Trigger: bootstrap a new user
-- ---------------------------------------------------------------------------
-- Runs on signup and creates the profile, a personal workspace, the owner
-- membership row and a starter board in one transaction. Doing this in the
-- database rather than the client means a user can never end up half-created
-- because the browser closed mid-flow.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  new_workspace_id uuid;
  workspace_slug   text;
begin
  insert into public.profiles (id, display_name, avatar_url, locale)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'),
    new.raw_user_meta_data ->> 'avatar_url',
    coalesce(new.raw_user_meta_data ->> 'locale', 'en')
  )
  on conflict (id) do nothing;

  -- Slug from the uuid: unique without leaking the email address, which a
  -- name-derived slug would.
  workspace_slug := 'w-' || replace(new.id::text, '-', '');

  insert into public.workspaces (owner_id, name, slug)
  values (new.id, 'Personal', workspace_slug)
  returning id into new_workspace_id;

  insert into public.workspace_members (workspace_id, user_id, role)
  values (new_workspace_id, new.id, 'owner');

  insert into public.boards (workspace_id, owner_id, title, description)
  values (new_workspace_id, new.id, 'First board', '');

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.profiles          enable row level security;
alter table public.workspaces        enable row level security;
alter table public.workspace_members enable row level security;
alter table public.boards            enable row level security;
alter table public.notes             enable row level security;
alter table public.edges             enable row level security;
alter table public.attachments       enable row level security;

-- --- profiles --------------------------------------------------------------

drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
  for select using (id = auth.uid());

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update using (id = auth.uid()) with check (id = auth.uid());

-- No INSERT policy: profiles are created only by `handle_new_user`, which runs
-- as SECURITY DEFINER and bypasses RLS. A client must never mint one.
-- No DELETE policy either: deleting the auth user cascades.

-- --- workspaces ------------------------------------------------------------

drop policy if exists workspaces_select_member on public.workspaces;
create policy workspaces_select_member on public.workspaces
  for select using (public.is_workspace_member(id));

drop policy if exists workspaces_insert_own on public.workspaces;
create policy workspaces_insert_own on public.workspaces
  for insert with check (owner_id = auth.uid());

drop policy if exists workspaces_update_admin on public.workspaces;
create policy workspaces_update_admin on public.workspaces
  for update using (public.is_workspace_admin(id)) with check (public.is_workspace_admin(id));

drop policy if exists workspaces_delete_owner on public.workspaces;
create policy workspaces_delete_owner on public.workspaces
  for delete using (owner_id = auth.uid());

-- --- workspace_members -----------------------------------------------------

drop policy if exists members_select_member on public.workspace_members;
create policy members_select_member on public.workspace_members
  for select using (public.is_workspace_member(workspace_id));

drop policy if exists members_insert_admin on public.workspace_members;
create policy members_insert_admin on public.workspace_members
  for insert with check (public.is_workspace_admin(workspace_id));

drop policy if exists members_update_admin on public.workspace_members;
create policy members_update_admin on public.workspace_members
  for update using (public.is_workspace_admin(workspace_id))
  with check (public.is_workspace_admin(workspace_id));

-- An admin can remove anyone; anyone can remove themselves (leave).
drop policy if exists members_delete on public.workspace_members;
create policy members_delete on public.workspace_members
  for delete using (public.is_workspace_admin(workspace_id) or user_id = auth.uid());

-- --- boards ----------------------------------------------------------------

drop policy if exists boards_select on public.boards;
create policy boards_select on public.boards
  for select using (
    (deleted_at is null and share_scope in ('link','public'))
    or public.is_workspace_member(workspace_id)
  );

drop policy if exists boards_insert on public.boards;
create policy boards_insert on public.boards
  for insert with check (
    owner_id = auth.uid() and public.can_edit_workspace(workspace_id)
  );

drop policy if exists boards_update on public.boards;
create policy boards_update on public.boards
  for update using (public.can_edit_workspace(workspace_id))
  with check (public.can_edit_workspace(workspace_id));

drop policy if exists boards_delete on public.boards;
create policy boards_delete on public.boards
  for delete using (public.is_workspace_admin(workspace_id));

-- --- notes -----------------------------------------------------------------
-- Read follows the board, so a shared link exposes its notes without exposing
-- anything else. Hidden notes are excluded from anonymous reads: "hidden"
-- would be a lie otherwise.

drop policy if exists notes_select on public.notes;
create policy notes_select on public.notes
  for select using (
    public.is_workspace_member(workspace_id)
    or (deleted_at is null and is_hidden = false and public.can_read_board(board_id))
  );

drop policy if exists notes_insert on public.notes;
create policy notes_insert on public.notes
  for insert with check (
    owner_id = auth.uid()
    and public.can_edit_workspace(workspace_id)
    and public.can_edit_board(board_id)
  );

drop policy if exists notes_update on public.notes;
create policy notes_update on public.notes
  for update using (public.can_edit_workspace(workspace_id))
  with check (public.can_edit_workspace(workspace_id));

drop policy if exists notes_delete on public.notes;
create policy notes_delete on public.notes
  for delete using (public.can_edit_workspace(workspace_id));

-- --- edges -----------------------------------------------------------------

drop policy if exists edges_select on public.edges;
create policy edges_select on public.edges
  for select using (public.can_read_board(board_id));

drop policy if exists edges_insert on public.edges;
create policy edges_insert on public.edges
  for insert with check (public.can_edit_board(board_id));

drop policy if exists edges_update on public.edges;
create policy edges_update on public.edges
  for update using (public.can_edit_board(board_id))
  with check (public.can_edit_board(board_id));

drop policy if exists edges_delete on public.edges;
create policy edges_delete on public.edges
  for delete using (public.can_edit_board(board_id));

-- --- attachments -----------------------------------------------------------

drop policy if exists attachments_select on public.attachments;
create policy attachments_select on public.attachments
  for select using (public.is_workspace_member(workspace_id));

drop policy if exists attachments_insert on public.attachments;
create policy attachments_insert on public.attachments
  for insert with check (
    owner_id = auth.uid() and public.can_edit_workspace(workspace_id)
  );

drop policy if exists attachments_delete on public.attachments;
create policy attachments_delete on public.attachments
  for delete using (public.can_edit_workspace(workspace_id));

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
-- RLS decides the rows; grants decide the verbs. Both are needed — RLS on a
-- table nobody was granted SELECT on is invisible, and a grant without RLS is
-- wide open.

grant usage on schema public to anon, authenticated;

grant select, insert, update, delete on
  public.profiles, public.workspaces, public.workspace_members,
  public.boards, public.notes, public.edges, public.attachments
  to authenticated;

-- Anonymous visitors may read only, and only what the share policies allow.
grant select on public.boards, public.notes, public.edges to anon;

grant execute on function
  public.is_workspace_member(uuid),
  public.can_edit_workspace(uuid),
  public.is_workspace_admin(uuid),
  public.can_read_board(uuid),
  public.can_edit_board(uuid)
  to anon, authenticated;
