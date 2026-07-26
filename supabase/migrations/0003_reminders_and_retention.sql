-- ============================================================================
-- Voynote — reminder scheduling, data export, retention
-- ============================================================================
-- Migration : 0003_reminders_and_retention
--
-- Three concerns that all need to run on a schedule:
--
--   1. Firing reminders — the "keep asking until you answer" behaviour.
--   2. Producing a full data export on request (GDPR art. 20, KVKK m.11).
--   3. Hard-deleting what was soft-deleted 30 days ago, and erasing accounts
--      that asked to be erased (GDPR art. 17, KVKK m.7).
--
-- The scheduling itself lives in `pg_cron` at the bottom. If your Supabase plan
-- does not include pg_cron, call `public.due_reminders()` and
-- `public.run_retention()` from a Vercel Cron job instead — see
-- `docs/MANUEL_ADIMLAR.md`.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Push tokens
-- ---------------------------------------------------------------------------

create table if not exists public.push_tokens (
  id          uuid primary key default extensions.gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  token       text not null,
  platform    text not null check (platform in ('ios','android','web')),
  locale      text not null default 'en',
  timezone    text not null default 'UTC',
  created_at  timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),

  -- One row per device token. Re-registering updates rather than duplicates,
  -- otherwise a user reinstalling the app collects tokens and gets every
  -- notification several times.
  unique (token)
);

create index if not exists push_tokens_user_idx on public.push_tokens (user_id);

alter table public.push_tokens enable row level security;

drop policy if exists push_tokens_own on public.push_tokens;
create policy push_tokens_own on public.push_tokens
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

grant select, insert, update, delete on public.push_tokens to authenticated;

-- ---------------------------------------------------------------------------
-- Reminder queue
-- ---------------------------------------------------------------------------
-- The scheduler writes here; the delivery worker reads, sends and marks. A
-- separate table (rather than sending straight from the query) means a crashed
-- worker retries instead of silently dropping a notification.

create table if not exists public.notification_queue (
  id          uuid primary key default extensions.gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  note_id     uuid not null references public.notes (id) on delete cascade,
  scheduled_for timestamptz not null,
  sent_at     timestamptz,
  failed_at   timestamptz,
  attempts    integer not null default 0,
  last_error  text,
  created_at  timestamptz not null default now()
);

create index if not exists notification_queue_pending_idx
  on public.notification_queue (scheduled_for)
  where sent_at is null and failed_at is null;

-- Guard against the scheduler enqueuing the same fire twice if it overlaps a
-- previous run.
create unique index if not exists notification_queue_dedupe_idx
  on public.notification_queue (note_id, scheduled_for);

alter table public.notification_queue enable row level security;

drop policy if exists notification_queue_own on public.notification_queue;
create policy notification_queue_own on public.notification_queue
  for select to authenticated using (user_id = auth.uid());

grant select on public.notification_queue to authenticated;

-- ---------------------------------------------------------------------------
-- Reminder scheduling
-- ---------------------------------------------------------------------------

/**
 * Notes whose reminder is due now.
 *
 * Quiet hours and escalation are *not* evaluated here — that logic lives in
 * `packages/core/src/reminders.ts` and runs in the worker, so the web app, the
 * phone and the server all agree on when the next fire is. SQL is only asked
 * "what has come due", which is the part it is good at.
 */
create or replace function public.due_reminders(batch_size integer default 200)
returns table (
  note_id uuid,
  user_id uuid,
  title text,
  reminder jsonb,
  reminder_state jsonb,
  locale text,
  timezone text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    n.id,
    n.owner_id,
    n.title,
    n.reminder,
    n.reminder_state,
    coalesce(p.locale, 'en'),
    coalesce(p.timezone, 'UTC')
  from public.notes n
  join public.profiles p on p.id = n.owner_id
  where n.reminder is not null
    and n.deleted_at is null
    and (n.reminder_state ->> 'completedAt') is null
    and (n.reminder_state ->> 'acknowledgedAt') is null
    and (n.reminder_state ->> 'nextFireAt') is not null
    and (n.reminder_state ->> 'nextFireAt')::timestamptz <= now()
  order by (n.reminder_state ->> 'nextFireAt')::timestamptz
  limit batch_size;
$$;

/**
 * Enqueue the due reminders.
 *
 * Returns how many were queued so the caller can log it. The unique index on
 * (note_id, scheduled_for) makes this idempotent — running it twice in the same
 * minute cannot double-notify anyone.
 */
create or replace function public.enqueue_due_reminders()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  queued integer;
begin
  with due as (
    select * from public.due_reminders(500)
  )
  insert into public.notification_queue (user_id, note_id, scheduled_for)
  select d.user_id, d.note_id, (d.reminder_state ->> 'nextFireAt')::timestamptz
  from due d
  on conflict (note_id, scheduled_for) do nothing;

  get diagnostics queued = row_count;
  return queued;
end;
$$;

-- ---------------------------------------------------------------------------
-- Data export (GDPR art. 20 / KVKK m.11)
-- ---------------------------------------------------------------------------

/**
 * Everything we hold about the calling user, as one JSON document.
 *
 * Encrypted notes are included as their envelopes: we cannot decrypt them, and
 * the user can, so shipping the ciphertext is both honest and useful.
 */
create or replace function public.export_my_data()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'format', 'voynote-export',
    'version', 1,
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

-- ---------------------------------------------------------------------------
-- Account deletion (GDPR art. 17 / KVKK m.7)
-- ---------------------------------------------------------------------------

/**
 * Mark the calling account for deletion.
 *
 * Sets a timestamp rather than deleting immediately, which gives the 30-day
 * grace period the UI promises and leaves an auditable record that the request
 * was made and honoured.
 */
create or replace function public.request_account_deletion()
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update public.profiles
     set deletion_requested_at = now()
   where id = auth.uid();
$$;

create or replace function public.cancel_account_deletion()
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update public.profiles
     set deletion_requested_at = null
   where id = auth.uid();
$$;

grant execute on function public.request_account_deletion() to authenticated;
grant execute on function public.cancel_account_deletion() to authenticated;

-- ---------------------------------------------------------------------------
-- Retention
-- ---------------------------------------------------------------------------

/**
 * Hard-delete what has been soft-deleted long enough, and erase accounts whose
 * grace period has run out.
 *
 * Not exposed to any client role — only the cron job (or the service role) may
 * run it. An endpoint that erases accounts is not something to leave reachable.
 */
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
  deleted_boards integer;
  deleted_users integer;
begin
  delete from public.edges where deleted_at is not null and deleted_at < cutoff;
  get diagnostics deleted_edges = row_count;

  delete from public.notes where deleted_at is not null and deleted_at < cutoff;
  get diagnostics deleted_notes = row_count;

  delete from public.boards where deleted_at is not null and deleted_at < cutoff;
  get diagnostics deleted_boards = row_count;

  -- Deleting the auth user cascades through every table via the FK chain, so
  -- this single statement is the whole erasure.
  delete from auth.users u
   using public.profiles p
   where p.id = u.id
     and p.deletion_requested_at is not null
     and p.deletion_requested_at < cutoff;
  get diagnostics deleted_users = row_count;

  -- Clear delivered notifications older than the grace window; they are
  -- operational data with no reason to persist.
  delete from public.notification_queue
   where sent_at is not null and sent_at < cutoff;

  return jsonb_build_object(
    'ranAt', now(),
    'deletedEdges', deleted_edges,
    'deletedNotes', deleted_notes,
    'deletedBoards', deleted_boards,
    'deletedUsers', deleted_users
  );
end;
$$;

revoke all on function public.run_retention(integer) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Scheduling
-- ---------------------------------------------------------------------------
-- Wrapped in a DO block so the migration still applies on plans where pg_cron
-- is unavailable — in that case wire the same two functions to Vercel Cron.

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;

    perform cron.unschedule('voynote-reminders')
      where exists (select 1 from cron.job where jobname = 'voynote-reminders');
    perform cron.schedule(
      'voynote-reminders',
      '* * * * *',
      $job$ select public.enqueue_due_reminders(); $job$
    );

    perform cron.unschedule('voynote-retention')
      where exists (select 1 from cron.job where jobname = 'voynote-retention');
    perform cron.schedule(
      'voynote-retention',
      '17 3 * * *', -- 03:17 UTC daily; off the hour to avoid the thundering herd
      $job$ select public.run_retention(30); $job$
    );
  else
    raise notice 'pg_cron unavailable — schedule enqueue_due_reminders() and run_retention() externally.';
  end if;
end;
$$;
