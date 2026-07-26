-- ============================================================================
-- Voynote — galaxies
-- ============================================================================
-- Migration : 0004_galaxies
--
-- A galaxy is a named region of a board that notes belong to. It is what the
-- canvas collapses into when you zoom far enough out: instead of ten thousand
-- unreadable points you see a handful of labelled galaxies, and zooming into
-- one dissolves it back into individual notes.
--
-- Two decisions worth recording:
--
--  * **No nesting.** There is no `parent_id`. One level of grouping stays
--    legible; two becomes a folder tree, which is the thing this product
--    argues against.
--
--  * **`x`, `y` and `radius` are a cache.** The authoritative geometry is
--    wherever the member notes actually are — the client re-measures on load
--    and writes the result back. Storing them at all is an optimisation so a
--    board can render its galaxy view before all notes have streamed in.
-- ============================================================================

create table if not exists public.galaxies (
  id          uuid primary key default extensions.gen_random_uuid(),
  board_id    uuid not null references public.boards (id) on delete cascade,

  name        text not null check (char_length(name) between 1 and 80),
  color       text not null default '#7C5CFF' check (color ~ '^#[0-9a-fA-F]{6}$'),
  icon        text not null default '🌌' check (char_length(icon) <= 8),
  shape       text not null default 'spiral'
              check (shape in ('spiral','elliptical','cluster','nebula')),

  -- Cached geometry; see the note above.
  x           double precision not null default 0 check (x between -500000 and 500000),
  y           double precision not null default 0 check (y between -500000 and 500000),
  radius      double precision not null default 380 check (radius between 40 and 200000),
  rotation    double precision not null default 0,

  is_collapsed boolean not null default false,

  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  rev         bigint not null default 0
);

create index if not exists galaxies_board_idx
  on public.galaxies (board_id) where deleted_at is null;

-- Galaxy names are the labels you navigate by, so two identically named
-- galaxies on one board would be a usability bug rather than a data one.
-- Partial, so a deleted galaxy does not block reusing its name.
create unique index if not exists galaxies_unique_name_idx
  on public.galaxies (board_id, lower(name)) where deleted_at is null;

-- ---------------------------------------------------------------------------
-- Membership
-- ---------------------------------------------------------------------------
-- `on delete set null` rather than cascade: deleting a galaxy must never
-- delete the notes inside it. They fall back into the unassigned deep field,
-- which is recoverable; cascading would silently destroy content.

alter table public.notes
  add column if not exists galaxy_id uuid references public.galaxies (id) on delete set null;

create index if not exists notes_galaxy_idx
  on public.notes (galaxy_id) where deleted_at is null and galaxy_id is not null;

-- ---------------------------------------------------------------------------
-- Integrity
-- ---------------------------------------------------------------------------

/**
 * A note may only belong to a galaxy on its own board.
 *
 * Not expressible as a foreign key, because it spans two tables' columns. A
 * trigger is the standard way to enforce a cross-row invariant like this, and
 * it has to be enforced somewhere — otherwise a bug in one client could put a
 * note into a galaxy on a board it cannot even see.
 */
create or replace function public.enforce_galaxy_board()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  if new.galaxy_id is null then
    return new;
  end if;

  if not exists (
    select 1 from public.galaxies g
    where g.id = new.galaxy_id
      and g.board_id = new.board_id
      and g.deleted_at is null
  ) then
    raise exception 'galaxy % does not belong to board %', new.galaxy_id, new.board_id
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

drop trigger if exists notes_galaxy_board_check on public.notes;
create trigger notes_galaxy_board_check
  before insert or update of galaxy_id, board_id on public.notes
  for each row execute function public.enforce_galaxy_board();

drop trigger if exists galaxies_touch on public.galaxies;
create trigger galaxies_touch before update on public.galaxies
  for each row execute function public.touch_row();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
-- Access follows the board exactly, so a shared link exposes the galaxy
-- structure along with the notes it organises — showing notes without their
-- galaxies would render the shared board as an unreadable cloud.

alter table public.galaxies enable row level security;

drop policy if exists galaxies_select on public.galaxies;
create policy galaxies_select on public.galaxies
  for select using (public.can_read_board(board_id));

drop policy if exists galaxies_insert on public.galaxies;
create policy galaxies_insert on public.galaxies
  for insert with check (public.can_edit_board(board_id));

drop policy if exists galaxies_update on public.galaxies;
create policy galaxies_update on public.galaxies
  for update using (public.can_edit_board(board_id))
  with check (public.can_edit_board(board_id));

drop policy if exists galaxies_delete on public.galaxies;
create policy galaxies_delete on public.galaxies
  for delete using (public.can_edit_board(board_id));

grant select, insert, update, delete on public.galaxies to authenticated;
grant select on public.galaxies to anon;

-- ---------------------------------------------------------------------------
-- Export
-- ---------------------------------------------------------------------------
-- The data-portability export predates this table, so it has to learn about it
-- — an export that silently omitted the grouping would not be a complete copy
-- of the user's data (GDPR art. 20 / KVKK m.11).

create or replace function public.export_my_data()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'format', 'voynote-export',
    'version', 2,
    'exportedAt', now(),
    'profile', (
      select to_jsonb(p) - 'id' from public.profiles p where p.id = auth.uid()
    ),
    'workspaces', coalesce((
      select jsonb_agg(to_jsonb(w))
      from public.workspaces w
      where public.is_workspace_member(w.id)
    ), '[]'::jsonb),
    'boards', coalesce((
      select jsonb_agg(to_jsonb(b))
      from public.boards b
      where public.is_workspace_member(b.workspace_id)
    ), '[]'::jsonb),
    'galaxies', coalesce((
      select jsonb_agg(to_jsonb(g))
      from public.galaxies g
      join public.boards b on b.id = g.board_id
      where public.is_workspace_member(b.workspace_id)
    ), '[]'::jsonb),
    'notes', coalesce((
      select jsonb_agg(to_jsonb(n))
      from public.notes n
      where public.is_workspace_member(n.workspace_id)
    ), '[]'::jsonb),
    'edges', coalesce((
      select jsonb_agg(to_jsonb(e))
      from public.edges e
      join public.boards b on b.id = e.board_id
      where public.is_workspace_member(b.workspace_id)
    ), '[]'::jsonb),
    'attachments', coalesce((
      select jsonb_agg(to_jsonb(a))
      from public.attachments a
      where public.is_workspace_member(a.workspace_id)
    ), '[]'::jsonb)
  );
$$;

grant execute on function public.export_my_data() to authenticated;

-- Retention has to clean these up too, and must run *after* notes are erased
-- so the `set null` on membership never fires for a note that is going anyway.
create or replace function public.run_retention(grace_days integer default 30)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  cutoff timestamptz := now() - make_interval(days => grace_days);
  deleted_notes integer;
  deleted_edges integer;
  deleted_galaxies integer;
  deleted_boards integer;
  deleted_users integer;
begin
  delete from public.edges where deleted_at is not null and deleted_at < cutoff;
  get diagnostics deleted_edges = row_count;

  delete from public.notes where deleted_at is not null and deleted_at < cutoff;
  get diagnostics deleted_notes = row_count;

  delete from public.galaxies where deleted_at is not null and deleted_at < cutoff;
  get diagnostics deleted_galaxies = row_count;

  delete from public.boards where deleted_at is not null and deleted_at < cutoff;
  get diagnostics deleted_boards = row_count;

  delete from auth.users u
   using public.profiles p
   where p.id = u.id
     and p.deletion_requested_at is not null
     and p.deletion_requested_at < cutoff;
  get diagnostics deleted_users = row_count;

  delete from public.notification_queue
   where sent_at is not null and sent_at < cutoff;

  return jsonb_build_object(
    'ranAt', now(),
    'deletedEdges', deleted_edges,
    'deletedNotes', deleted_notes,
    'deletedGalaxies', deleted_galaxies,
    'deletedBoards', deleted_boards,
    'deletedUsers', deleted_users
  );
end;
$$;

revoke all on function public.run_retention(integer) from public, anon, authenticated;
