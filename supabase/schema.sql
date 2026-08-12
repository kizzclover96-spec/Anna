-- supabase/schema.sql
--
-- The Anna Device Network: every Anna installation (a browser tab, the
-- extension, eventually a phone/desktop app) is a "device" that can
-- pair with the others belonging to the same account.
--
-- Run this once in your Supabase project's SQL editor. Requires
-- Supabase Auth to already be set up — every table here hangs off
-- auth.uid(), so devices are only ever visible to the account that
-- registered them.

-- ── devices ──────────────────────────────────────────────────────
-- One row per Anna installation. device_id is the short, human-typed
-- code ("A7K92M") — NOT the same as the UUID primary key, and NOT an
-- IP address. IPs change (Wi-Fi → cellular → different Wi-Fi); the
-- device shouldn't.

create table if not exists devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id text not null unique,           -- e.g. "A7K92M" — what the user types/scans
  device_name text not null default 'Anna device',
  device_type text not null default 'browser', -- 'browser' | 'desktop' | 'phone' | 'extension'
  pin_hash text,                             -- SHA-256 of the pairing PIN — never store it plain
  last_seen_at timestamptz not null default now(),
  is_online boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists devices_user_id_idx on devices (user_id);

alter table devices enable row level security;

create policy "devices are only visible to their owner"
  on devices for select
  using (auth.uid() = user_id);

create policy "devices are only editable by their owner"
  on devices for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);


-- ── pairing_sessions ─────────────────────────────────────────────
-- A short-lived, one-time token created when a device wants to be
-- paired (typed in, or encoded into a QR code). Expires after a few
-- minutes and is marked `used` the moment it succeeds — it should
-- never work twice.

create table if not exists pairing_sessions (
  id uuid primary key default gen_random_uuid(),
  source_device_id uuid not null references devices(id) on delete cascade,
  token_hash text not null,                  -- SHA-256 of the one-time pairing token
  expires_at timestamptz not null,
  used boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists pairing_sessions_source_idx on pairing_sessions (source_device_id);

alter table pairing_sessions enable row level security;

create policy "pairing sessions are only visible to the owning account"
  on pairing_sessions for select
  using (
    exists (
      select 1 from devices
      where devices.id = pairing_sessions.source_device_id
        and devices.user_id = auth.uid()
    )
  );

create policy "pairing sessions are only created by the owning account"
  on pairing_sessions for insert
  with check (
    exists (
      select 1 from devices
      where devices.id = pairing_sessions.source_device_id
        and devices.user_id = auth.uid()
    )
  );

create policy "pairing sessions are only updated by the owning account"
  on pairing_sessions for update
  using (
    exists (
      select 1 from devices
      where devices.id = pairing_sessions.source_device_id
        and devices.user_id = auth.uid()
    )
  );


-- ── device_connections ───────────────────────────────────────────
-- An accepted pairing between two devices. Symmetric — device_a and
-- device_b don't imply direction, just "these two are linked."

create table if not exists device_connections (
  id uuid primary key default gen_random_uuid(),
  device_a uuid not null references devices(id) on delete cascade,
  device_b uuid not null references devices(id) on delete cascade,
  status text not null default 'connected', -- 'connected' | 'revoked'
  created_at timestamptz not null default now(),
  last_activity_at timestamptz not null default now(),
  constraint device_connections_distinct check (device_a <> device_b),
  -- The app always normalizes (device_a, device_b) so the smaller UUID
  -- is device_a before writing, which is what lets this plain unique
  -- constraint (rather than an expression index) double as the pair's
  -- identity — and as a valid ON CONFLICT target for upserts.
  constraint device_connections_pair_unique unique (device_a, device_b)
);

alter table device_connections enable row level security;

create policy "connections are only visible to devices' owner"
  on device_connections for select
  using (
    exists (
      select 1 from devices
      where devices.id in (device_connections.device_a, device_connections.device_b)
        and devices.user_id = auth.uid()
    )
  );

create policy "connections are only created by devices' owner"
  on device_connections for insert
  with check (
    exists (
      select 1 from devices
      where devices.id in (device_connections.device_a, device_connections.device_b)
        and devices.user_id = auth.uid()
    )
  );

create policy "connections are only updated by devices' owner"
  on device_connections for update
  using (
    exists (
      select 1 from devices
      where devices.id in (device_connections.device_a, device_connections.device_b)
        and devices.user_id = auth.uid()
    )
  );


-- ── files (device-to-device transfer handoff) ───────────────────
-- File bytes themselves belong in Supabase Storage (a bucket named
-- "anna-files" is assumed below) — this table is just the transfer's
-- metadata and status, so the destination device knows something is
-- waiting for it.

create table if not exists device_files (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  source_device uuid not null references devices(id) on delete cascade,
  destination_device uuid not null references devices(id) on delete cascade,
  file_name text not null,
  mime_type text,
  storage_path text not null,                -- path within the "anna-files" bucket
  status text not null default 'pending',    -- 'pending' | 'delivered' | 'failed'
  created_at timestamptz not null default now()
);

create index if not exists device_files_destination_idx on device_files (destination_device);

alter table device_files enable row level security;

create policy "device files are only visible to their owner"
  on device_files for select
  using (auth.uid() = owner_id);

create policy "device files are only writable by their owner"
  on device_files for all
  using (auth.uid() = owner_id)
  with check (auth.uid() = owner_id);


-- ── realtime ─────────────────────────────────────────────────────
-- Lets the client subscribe to connection/online-status changes
-- instead of polling. Run once; safe to re-run.

alter publication supabase_realtime add table devices;
alter publication supabase_realtime add table device_connections;
alter publication supabase_realtime add table device_files;


-- ── storage: anna-files bucket ──────────────────────────────────
-- Run this after everything above. A private bucket for device-to-
-- device file transfers. Every object lives under
-- {user_id}/{device_row_id}/{filename} — RLS below is scoped by that
-- path prefix, so a user can only ever read or write inside their
-- own folder, regardless of which of their devices does it.

insert into storage.buckets (id, name, public)
values ('anna-files', 'anna-files', false)
on conflict (id) do nothing;

create policy "anna-files: owner can upload"
  on storage.objects for insert
  with check (
    bucket_id = 'anna-files'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

create policy "anna-files: owner can read"
  on storage.objects for select
  using (
    bucket_id = 'anna-files'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

create policy "anna-files: owner can delete"
  on storage.objects for delete
  using (
    bucket_id = 'anna-files'
    and auth.uid()::text = (storage.foldername(name))[1]
  );


-- ── library_folders / library_files ─────────────────────────────
-- This is the actual persistent store behind Templates and Anna's
-- project memory — separate from device_files above, which is a
-- one-shot transfer queue that empties out once delivered. A folder
-- here is a Template/project; a file here is a durable save, not a
-- session-only working copy.
--
-- File bytes reuse the same "anna-files" bucket and the same RLS
-- (scoped by the first path segment = auth.uid()), just under a
-- "library" prefix instead of a device_row_id — so no new bucket or
-- storage policies are needed, only these two metadata tables.

create table if not exists library_folders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  constraint library_folders_name_unique unique (user_id, name)
);

alter table library_folders enable row level security;

create policy "library folders are only visible to their owner"
  on library_folders for select
  using (auth.uid() = user_id);

create policy "library folders are only writable by their owner"
  on library_folders for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);


create table if not exists library_files (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  folder_id uuid references library_folders(id) on delete cascade, -- null = not in a project
  name text not null,
  mime_type text not null default 'text/plain',
  storage_path text not null,
  size_bytes integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Saving a file with the same name into the same folder again is an
  -- overwrite, not a duplicate — this is what makes upsert-by-name
  -- work as "save" rather than "save a new copy every time."
  constraint library_files_name_unique unique (user_id, folder_id, name)
);

create index if not exists library_files_folder_idx on library_files (folder_id);

alter table library_files enable row level security;

create policy "library files are only visible to their owner"
  on library_files for select
  using (auth.uid() = user_id);

create policy "library files are only writable by their owner"
  on library_files for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);


-- ── admin_users ──────────────────────────────────────────────────
-- If you already ran an earlier version of this file, it created a
-- single public `anna_knowledge` table — the model below replaces
-- that with three tables (personal / pending / global). Safe to drop
-- the old one once you've migrated anything worth keeping out of it:
--
--   drop table if exists anna_knowledge;
--
-- Deliberately has NO policies at all — RLS is enabled with zero
-- grants, which defaults to deny-all for anon/authenticated. That's
-- intentional: nobody becomes an admin through the app, ever. You add
-- someone by running, in the SQL editor, as yourself (or via the
-- Table Editor):
--
--   insert into admin_users (user_id)
--   values ('<their auth.users.id>');
--
-- is_admin() below is what everything else checks against this.

create table if not exists admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade
);

alter table admin_users enable row level security;

create or replace function is_admin()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (select 1 from admin_users where user_id = auth.uid());
$$;

-- Safe to let any signed-in user call this directly (e.g. to decide
-- whether to show an admin review screen) — it only ever answers for
-- auth.uid(), never leaks anyone else's admin status.
grant execute on function is_admin() to authenticated;


-- ── anna_knowledge_user ──────────────────────────────────────────
-- Personal knowledge — what one account has taught Anna. Instant,
-- private, exactly like everything else scoped to auth.uid() in this
-- file. Teaching Anna "my favorite language is X" only ever lands
-- here, never in what every other user's Anna knows.

create table if not exists anna_knowledge_user (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  keyword text not null,
  response text not null,
  created_at timestamptz not null default now()
);

alter table anna_knowledge_user enable row level security;

create policy "personal knowledge is only visible to its owner"
  on anna_knowledge_user for select
  using (auth.uid() = user_id);

create policy "personal knowledge is only writable by its owner"
  on anna_knowledge_user for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);


-- ── anna_knowledge_pending ───────────────────────────────────────
-- A submission for GLOBAL knowledge — "this feels like something
-- every Anna should know" — sits here until an admin reviews it.
-- Submitters can see their own submissions (so the UI can show
-- "pending review"); only admins can see the full queue or change
-- status. Nothing here is live knowledge yet.

create table if not exists anna_knowledge_pending (
  id uuid primary key default gen_random_uuid(),
  submitted_by uuid references auth.users(id) on delete set null,
  keyword text not null,
  response text not null,
  status text not null default 'pending', -- 'pending' | 'approved' | 'rejected'
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

alter table anna_knowledge_pending enable row level security;

create policy "users can submit knowledge for global review"
  on anna_knowledge_pending for insert
  with check (auth.uid() = submitted_by);

create policy "submitters see their own; admins see everything"
  on anna_knowledge_pending for select
  using (auth.uid() = submitted_by or is_admin());

create policy "only admins can change review status directly"
  on anna_knowledge_pending for update
  using (is_admin())
  with check (is_admin());


-- ── anna_knowledge_global ────────────────────────────────────────
-- The actual "everyone should know this" store — public to read
-- (every Anna, everywhere, signed in or not), but the ONLY way in is
-- through approve_knowledge() below. There is no insert policy here
-- for regular users at all — global knowledge is never one insert
-- away from an anon key, on purpose.

create table if not exists anna_knowledge_global (
  id uuid primary key default gen_random_uuid(),
  keyword text not null,
  response text not null,
  approved_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

alter table anna_knowledge_global enable row level security;

create policy "anyone can read Anna's global knowledge"
  on anna_knowledge_global for select
  using (true);

create policy "only admins can remove global knowledge"
  on anna_knowledge_global for delete
  using (is_admin());


-- ── review workflow ──────────────────────────────────────────────
-- User teaches → pending → admin approves/rejects → (if approved)
-- global. Both steps happen atomically in one call so a pending row
-- can never be marked "approved" without the matching global row
-- actually existing, or vice versa.

create or replace function approve_knowledge(pending_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  entry anna_knowledge_pending%rowtype;
begin
  if not is_admin() then
    raise exception 'Only an admin can approve global knowledge.';
  end if;

  select * into entry from anna_knowledge_pending where id = pending_id and status = 'pending';

  if not found then
    raise exception 'No pending entry with that id.';
  end if;

  insert into anna_knowledge_global (keyword, response, approved_by)
  values (entry.keyword, entry.response, auth.uid());

  update anna_knowledge_pending
  set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now()
  where id = pending_id;
end;
$$;

create or replace function reject_knowledge(pending_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not is_admin() then
    raise exception 'Only an admin can reject a submission.';
  end if;

  update anna_knowledge_pending
  set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now()
  where id = pending_id and status = 'pending';
end;
$$;

grant execute on function approve_knowledge(uuid) to authenticated;
grant execute on function reject_knowledge(uuid) to authenticated;
