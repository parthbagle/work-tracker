-- Daily Work Tracker: database setup for Supabase
-- Paste this whole file into Supabase > SQL Editor > New query, then click Run.
-- Safe to run once on a new project.

-- ---------- tables ----------
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  full_name   text not null default '',
  email       text,
  role        text not null default 'pending'
              check (role in ('pending','employee','manager','admin','disabled','deleted')),
  created_at  timestamptz not null default now()
);

create table if not exists public.updates (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references public.profiles(id),
  work_date   date not null,
  tasks       jsonb not null default '[]'::jsonb,
  blockers    text not null default '',
  plan        text not null default '',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (user_id, work_date)
);

-- every earlier version of an update is kept here automatically
create table if not exists public.update_revisions (
  id          bigint generated always as identity primary key,
  update_id   bigint not null references public.updates(id),
  user_id     uuid not null,
  work_date   date not null,
  tasks       jsonb,
  blockers    text,
  plan        text,
  saved_at    timestamptz,
  replaced_at timestamptz not null default now()
);

create table if not exists public.questions (
  id          bigint generated always as identity primary key,
  update_id   bigint not null references public.updates(id),
  employee_id uuid not null references public.profiles(id),
  work_date   date not null,
  asked_by    uuid not null references public.profiles(id),
  question    text not null check (length(trim(question)) > 0),
  answer      text,
  asked_at    timestamptz not null default now(),
  answered_at timestamptz
);

create index if not exists updates_date_idx    on public.updates(work_date);
create index if not exists questions_emp_idx   on public.questions(employee_id);
create index if not exists revisions_upd_idx   on public.update_revisions(update_id);

-- ---------- role helpers ----------
create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid()
$$;
create or replace function public.is_active() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('employee','manager','admin'), false)
$$;
create or replace function public.is_reviewer() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('manager','admin'), false)
$$;
create or replace function public.is_manager() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('manager','admin'), false)
$$;

-- ---------- triggers ----------
-- new sign-up -> profile row (role 'pending' until a manager approves)
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, email)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', ''), new.email)
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- from the website, managers/admins can only approve, reject, remove or restore employees;
-- making someone a manager or admin is done in the SQL Editor
create or replace function public.guard_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- auth.uid() is null only for the SQL Editor / service key, which may set any role
  if new.role is distinct from old.role and auth.uid() is not null then
    if not public.is_manager() then raise exception 'Only a manager or admin can approve people'; end if;
    if old.id = auth.uid() then raise exception 'You cannot change your own access'; end if;
    if old.role not in ('pending','employee','disabled') then
      raise exception 'Managers and admins can only be changed in Supabase';
    end if;
    if new.role not in ('employee','disabled') then
      raise exception 'From the tracker you can only approve or remove access';
    end if;
  end if;
  new.id := old.id; new.email := old.email; new.created_at := old.created_at;
  return new;
end $$;
drop trigger if exists guard_profile on public.profiles;
create trigger guard_profile before update on public.profiles
  for each row execute function public.guard_profile();

-- editing an update archives the previous version
create or replace function public.archive_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.user_id := old.user_id; new.work_date := old.work_date; new.created_at := old.created_at;
  if (new.tasks, new.blockers, new.plan) is distinct from (old.tasks, old.blockers, old.plan) then
    insert into public.update_revisions (update_id, user_id, work_date, tasks, blockers, plan, saved_at)
    values (old.id, old.user_id, old.work_date, old.tasks, old.blockers, old.plan, old.updated_at);
    new.updated_at := now();
  end if;
  return new;
end $$;
drop trigger if exists archive_update on public.updates;
create trigger archive_update before update on public.updates
  for each row execute function public.archive_update();

-- employees may only fill in the answer; the time is stamped by the server
create or replace function public.guard_question() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_reviewer() then
    new.update_id := old.update_id; new.employee_id := old.employee_id; new.work_date := old.work_date;
    new.asked_by := old.asked_by; new.question := old.question; new.asked_at := old.asked_at;
  end if;
  if new.answer is distinct from old.answer then new.answered_at := now(); end if;
  return new;
end $$;
drop trigger if exists guard_question on public.questions;
create trigger guard_question before update on public.questions
  for each row execute function public.guard_question();

-- ---------- access rules (row level security) ----------
alter table public.profiles         enable row level security;
alter table public.updates          enable row level security;
alter table public.update_revisions enable row level security;
alter table public.questions        enable row level security;

drop policy if exists "profiles read"   on public.profiles;
drop policy if exists "profiles update" on public.profiles;
create policy "profiles read" on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_active());
create policy "profiles update" on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_manager());

drop policy if exists "updates read"   on public.updates;
drop policy if exists "updates insert" on public.updates;
drop policy if exists "updates update" on public.updates;
create policy "updates read" on public.updates for select to authenticated
  using (user_id = auth.uid() or public.is_reviewer());
create policy "updates insert" on public.updates for insert to authenticated
  with check (user_id = auth.uid() and public.is_active() and work_date <= current_date + 1);
create policy "updates update" on public.updates for update to authenticated
  using (user_id = auth.uid() and public.is_active());
-- no delete policy: nobody can delete a log from the website

drop policy if exists "revisions read" on public.update_revisions;
create policy "revisions read" on public.update_revisions for select to authenticated
  using (user_id = auth.uid() or public.is_reviewer());

drop policy if exists "questions read"   on public.questions;
drop policy if exists "questions insert" on public.questions;
drop policy if exists "questions update" on public.questions;
create policy "questions read" on public.questions for select to authenticated
  using (employee_id = auth.uid() or public.is_reviewer());
create policy "questions insert" on public.questions for insert to authenticated
  with check (public.is_reviewer() and asked_by = auth.uid());
create policy "questions update" on public.questions for update to authenticated
  using (employee_id = auth.uid() or public.is_reviewer());

-- passwords: everyone changes only their own (Change password); nobody resets someone else's
drop function if exists public.reset_password(uuid, text);

-- ---------- table permissions (new Supabase projects don't grant these automatically) ----------
grant usage on schema public to authenticated;
grant select, insert, update on public.profiles, public.updates, public.questions to authenticated;
grant select on public.update_revisions to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on function public.my_role(), public.is_active(), public.is_reviewer(),
  public.is_manager() to authenticated;

-- ---------- nobody deletes from the website ----------
-- (cascades below only matter if you delete an update yourself in the Supabase dashboard)
alter table public.questions drop constraint if exists questions_update_id_fkey;
alter table public.questions add constraint questions_update_id_fkey
  foreign key (update_id) references public.updates(id) on delete cascade;
alter table public.update_revisions drop constraint if exists update_revisions_update_id_fkey;
alter table public.update_revisions add constraint update_revisions_update_id_fkey
  foreign key (update_id) references public.updates(id) on delete cascade;
drop policy if exists "updates delete" on public.updates;
drop policy if exists "questions delete" on public.questions;
revoke delete on public.updates, public.questions from authenticated;

-- ---------- delete user (login removed, past updates kept as "deleted user") ----------
alter table public.profiles drop constraint if exists profiles_id_fkey;
create or replace function public.guard_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('tracker.deleting_user', true), '') = 'on' then
    new.id := old.id; new.created_at := old.created_at;
    return new;
  end if;
  if new.role is distinct from old.role and auth.uid() is not null then
    if not public.is_manager() then raise exception 'Only a manager or admin can approve people'; end if;
    if old.id = auth.uid() then raise exception 'You cannot change your own access'; end if;
    if old.role not in ('pending','employee','disabled') then
      raise exception 'Managers and admins can only be changed in Supabase';
    end if;
    if new.role not in ('employee','disabled') then
      raise exception 'From the tracker you can only approve or remove access';
    end if;
  end if;
  new.id := old.id; new.email := old.email; new.created_at := old.created_at;
  return new;
end $$;
create or replace function public.delete_user(target uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r text;
begin
  if not public.is_manager() then raise exception 'Only a manager or admin can delete users'; end if;
  if target = auth.uid() then raise exception 'You cannot delete your own account'; end if;
  select role into r from public.profiles where id = target;
  if r is null then raise exception 'No such user'; end if;
  if r not in ('pending','employee','disabled') then
    raise exception 'Managers and admins can only be deleted in Supabase';
  end if;
  perform set_config('tracker.deleting_user', 'on', true);
  update public.profiles set role = 'deleted', email = null where id = target;
  perform set_config('tracker.deleting_user', 'off', true);
  delete from auth.users where id = target;
end $$;
revoke all on function public.delete_user(uuid) from public, anon;
grant execute on function public.delete_user(uuid) to authenticated;

-- ---------- live updates ----------
do $$ begin
  begin alter publication supabase_realtime add table public.updates;   exception when others then null; end;
  begin alter publication supabase_realtime add table public.questions; exception when others then null; end;
  begin alter publication supabase_realtime add table public.profiles;  exception when others then null; end;
end $$;

-- ---------- after YOU have signed up on the website, make yourself manager ----------
-- Replace the name below with the name you signed up with and run just this line:
-- update public.profiles set role = 'manager' where lower(full_name) = lower('Your Name');
