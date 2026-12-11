-- =====================================================================
--  Change Tracker — Supabase schema
--  Run this whole file once in Supabase → SQL Editor → New query → Run.
--  Safe to re-run: it only creates things that don't exist yet.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Team members (the allowed list). Only emails here can see any data.
-- The first person to sign in becomes admin automatically.
-- ---------------------------------------------------------------------
create table if not exists public.members (
  email        text primary key check (email = lower(email)),
  display_name text not null default '',
  role         text not null default 'member' check (role in ('admin','member')),
  added_at     timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Helper functions (security definer so they can read members under RLS)
-- ---------------------------------------------------------------------
create or replace function public.current_email()
returns text language sql stable as $$
  select lower(coalesce(auth.jwt() ->> 'email', ''))
$$;

create or replace function public.is_member()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where email = public.current_email())
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where email = public.current_email() and role = 'admin')
$$;

-- First signed-in user becomes admin when the members table is empty.
create or replace function public.bootstrap_admin()
returns boolean language plpgsql security definer set search_path = public as $$
declare me text := public.current_email();
begin
  if me = '' then return false; end if;
  perform pg_advisory_xact_lock(424242);
  if exists (select 1 from public.members) then return false; end if;
  insert into public.members (email, display_name, role)
  values (me, split_part(me, '@', 1), 'admin');
  return true;
end $$;

-- ---------------------------------------------------------------------
-- Configuration: projects, environments, solutions, categories
-- ---------------------------------------------------------------------
create table if not exists public.projects (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  description text not null default '',
  stale_days  int  not null default 3 check (stale_days between 1 and 60),
  created_at  timestamptz not null default now()
);

create table if not exists public.environments (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  name       text not null,
  sort_order int  not null default 0,
  created_at timestamptz not null default now(),
  unique (project_id, name)
);

create table if not exists public.solutions (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  name       text not null,
  sort_order int  not null default 0,
  created_at timestamptz not null default now(),
  unique (project_id, name)
);

create table if not exists public.categories (
  id          uuid primary key default gen_random_uuid(),
  solution_id uuid not null references public.solutions(id) on delete cascade,
  name        text not null,
  sort_order  int  not null default 0,
  created_at  timestamptz not null default now(),
  unique (solution_id, name)
);

-- ---------------------------------------------------------------------
-- Work: commits, changes, deployments
-- ---------------------------------------------------------------------
create table if not exists public.commits (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid not null references public.projects(id) on delete cascade,
  seq          int  not null,
  message      text not null default '',
  git_hash     text not null default '',
  author_email text not null default public.current_email(),
  committed_at timestamptz not null default now(),
  unique (project_id, seq)
);

create table if not exists public.changes (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid not null references public.projects(id) on delete cascade,
  solution_id  uuid not null references public.solutions(id) on delete cascade,
  category_id  uuid references public.categories(id) on delete set null,
  component    text not null,
  change_type  text not null default 'Modified' check (change_type in ('Added','Modified','Deleted')),
  details      text not null default '',
  author_email text not null default public.current_email(),
  created_at   timestamptz not null default now(),
  commit_id    uuid references public.commits(id) on delete set null
);
create index if not exists changes_project_idx on public.changes (project_id, created_at desc);
create index if not exists changes_commit_idx  on public.changes (commit_id);

create table if not exists public.deployments (
  id             uuid primary key default gen_random_uuid(),
  project_id     uuid not null references public.projects(id) on delete cascade,
  environment_id uuid not null references public.environments(id) on delete cascade,
  commit_id      uuid not null references public.commits(id) on delete cascade,
  status         text not null default 'Succeeded' check (status in ('Succeeded','Failed')),
  notes          text not null default '',
  deployed_by    text not null default public.current_email(),
  deployed_at    timestamptz not null default now()
);
create index if not exists deployments_env_idx on public.deployments (environment_id, deployed_at desc);

-- ---------------------------------------------------------------------
-- Record a commit: numbers it and attaches the chosen uncommitted changes
-- in one step, so two people committing at once can't clash.
-- ---------------------------------------------------------------------
create or replace function public.create_commit(
  p_project uuid, p_message text, p_git_hash text, p_change_ids uuid[]
) returns public.commits
language plpgsql security definer set search_path = public as $$
declare
  c public.commits;
  n int;
begin
  if not public.is_member() then raise exception 'Not a team member'; end if;
  if coalesce(array_length(p_change_ids, 1), 0) = 0 then
    raise exception 'Pick at least one change to commit';
  end if;
  perform pg_advisory_xact_lock(hashtext(p_project::text));

  insert into public.commits (project_id, seq, message, git_hash, author_email)
  values (
    p_project,
    coalesce((select max(seq) from public.commits where project_id = p_project), 0) + 1,
    coalesce(p_message, ''), coalesce(p_git_hash, ''), public.current_email()
  ) returning * into c;

  update public.changes set commit_id = c.id
   where id = any(p_change_ids) and project_id = p_project and commit_id is null;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Those changes were already committed by someone else. Refresh and try again.'; end if;

  return c;
end $$;

-- Undo a commit (admin or its author): its changes go back to "uncommitted".
create or replace function public.undo_commit(p_commit uuid)
returns void language plpgsql security definer set search_path = public as $$
declare c public.commits;
begin
  select * into c from public.commits where id = p_commit;
  if not found then raise exception 'Commit not found'; end if;
  if not (public.is_admin() or (public.is_member() and c.author_email = public.current_email())) then
    raise exception 'Only the author or an admin can undo this commit';
  end if;
  if exists (select 1 from public.deployments where commit_id = p_commit) then
    raise exception 'This commit has deployments recorded. Delete those first.';
  end if;
  update public.changes set commit_id = null where commit_id = p_commit;
  delete from public.commits where id = p_commit;
end $$;

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
alter table public.members      enable row level security;
alter table public.projects     enable row level security;
alter table public.environments enable row level security;
alter table public.solutions    enable row level security;
alter table public.categories   enable row level security;
alter table public.commits      enable row level security;
alter table public.changes      enable row level security;
alter table public.deployments  enable row level security;

do $$
declare t text;
begin
  -- drop old versions of our policies so re-running the file is clean
  for t in select unnest(array['members','projects','environments','solutions','categories','commits','changes','deployments']) loop
    execute format('drop policy if exists "read" on public.%I', t);
    execute format('drop policy if exists "admin write" on public.%I', t);
    execute format('drop policy if exists "member insert" on public.%I', t);
    execute format('drop policy if exists "owner update" on public.%I', t);
    execute format('drop policy if exists "owner delete" on public.%I', t);
  end loop;
end $$;

-- Everyone on the team can read everything
create policy "read" on public.members      for select to authenticated using (public.is_member());
create policy "read" on public.projects     for select to authenticated using (public.is_member());
create policy "read" on public.environments for select to authenticated using (public.is_member());
create policy "read" on public.solutions    for select to authenticated using (public.is_member());
create policy "read" on public.categories   for select to authenticated using (public.is_member());
create policy "read" on public.commits      for select to authenticated using (public.is_member());
create policy "read" on public.changes      for select to authenticated using (public.is_member());
create policy "read" on public.deployments  for select to authenticated using (public.is_member());

-- Admins manage setup (members, projects, environments, solutions, categories)
create policy "admin write" on public.members      for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admin write" on public.projects     for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admin write" on public.environments for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admin write" on public.solutions    for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admin write" on public.categories   for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Any member can add a new category while logging a change (the "just type it" option)
create policy "member insert" on public.categories for insert to authenticated with check (public.is_member());

-- Changes: members add their own; edit/delete own (admins any) while still uncommitted
create policy "member insert" on public.changes for insert to authenticated
  with check (public.is_member() and author_email = public.current_email() and commit_id is null);
create policy "owner update" on public.changes for update to authenticated
  using (commit_id is null and ((author_email = public.current_email() and public.is_member()) or public.is_admin()))
  with check (commit_id is null);
create policy "owner delete" on public.changes for delete to authenticated
  using (commit_id is null and ((author_email = public.current_email() and public.is_member()) or public.is_admin()));

-- Commits are created through create_commit(); author/admin can edit message or hash
create policy "owner update" on public.commits for update to authenticated
  using ((author_email = public.current_email() and public.is_member()) or public.is_admin());

-- Deployments: members record them; the recorder or an admin can delete
create policy "member insert" on public.deployments for insert to authenticated
  with check (public.is_member() and deployed_by = public.current_email());
create policy "owner delete" on public.deployments for delete to authenticated
  using ((deployed_by = public.current_email() and public.is_member()) or public.is_admin());

-- Stop admins from deleting or demoting themselves (avoids locking everyone out)
create or replace function public.protect_self()
returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and old.email = public.current_email() then
    raise exception 'You cannot remove yourself';
  end if;
  if tg_op = 'UPDATE' and old.email = public.current_email() and new.role <> 'admin' and old.role = 'admin' then
    raise exception 'You cannot remove your own admin role';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
drop trigger if exists members_protect_self on public.members;
create trigger members_protect_self before update or delete on public.members
  for each row execute function public.protect_self();

grant execute on function public.bootstrap_admin()                       to authenticated;
grant execute on function public.create_commit(uuid, text, text, uuid[]) to authenticated;
grant execute on function public.undo_commit(uuid)                       to authenticated;
grant execute on function public.is_member()                             to authenticated;
grant execute on function public.is_admin()                              to authenticated;
