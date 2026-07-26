-- ============================================================================
-- Voynote — storage buckets and their policies
-- ============================================================================
-- Migration : 0002_storage
--
-- Two buckets, with deliberately different postures:
--
--   `attachments` — private. Images, video, audio and files inside notes. Read
--   access is granted only to members of the owning workspace, checked against
--   the *path*, because Storage policies cannot join to `notes`.
--
--   `avatars` — public read. Profile pictures are shown next to a name in
--   shared boards, so gating them behind a signed URL buys nothing and costs a
--   round trip per avatar.
--
-- Path convention (load-bearing — the policies parse it):
--
--   attachments/{workspace_id}/{note_id}/{uuid}.{ext}
--   avatars/{user_id}/{uuid}.{ext}
--
-- `storage.foldername(name)` returns the path segments as an array, 1-indexed,
-- which is how the first segment becomes the authorisation key.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Buckets
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'attachments',
  'attachments',
  false,
  52428800, -- 50 MB, mirrors LIMITS.MAX_ATTACHMENT_BYTES
  array[
    'image/png','image/jpeg','image/webp','image/avif','image/gif','image/svg+xml',
    'video/mp4','video/webm','video/quicktime',
    'audio/mpeg','audio/mp4','audio/wav','audio/webm','audio/ogg',
    'application/pdf','text/plain','text/markdown','application/json','application/zip'
  ]
)
on conflict (id) do update
  set file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'avatars',
  'avatars',
  true,
  2097152, -- 2 MB is plenty for a profile picture
  array['image/png','image/jpeg','image/webp','image/avif']
)
on conflict (id) do update
  set file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ---------------------------------------------------------------------------
-- attachments — private, workspace-scoped
-- ---------------------------------------------------------------------------

drop policy if exists "attachments read for workspace members" on storage.objects;
create policy "attachments read for workspace members" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'attachments'
    and public.is_workspace_member(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists "attachments insert for editors" on storage.objects;
create policy "attachments insert for editors" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'attachments'
    and public.can_edit_workspace(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists "attachments update for editors" on storage.objects;
create policy "attachments update for editors" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'attachments'
    and public.can_edit_workspace(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists "attachments delete for editors" on storage.objects;
create policy "attachments delete for editors" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'attachments'
    and public.can_edit_workspace(((storage.foldername(name))[1])::uuid)
  );

-- ---------------------------------------------------------------------------
-- avatars — public read, owner write
-- ---------------------------------------------------------------------------

drop policy if exists "avatars are publicly readable" on storage.objects;
create policy "avatars are publicly readable" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'avatars');

drop policy if exists "avatars insert own" on storage.objects;
create policy "avatars insert own" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "avatars update own" on storage.objects;
create policy "avatars update own" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "avatars delete own" on storage.objects;
create policy "avatars delete own" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
