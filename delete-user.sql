-- Adds "Delete user" for managers and admins.
-- The person's login is deleted for good (they can't sign in; their name can sign up again),
-- but their past updates, questions and replies are KEPT and shown as "(deleted user)".
-- Run AFTER approval-update.sql. Paste into Supabase > SQL Editor (New query) and click Run.
-- Safe to run more than once.

-- 1. new status 'deleted'
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('pending','employee','manager','admin','disabled','deleted'));

-- 2. keep the profile (name) when the login is deleted, so old updates keep their name
alter table public.profiles drop constraint if exists profiles_id_fkey;

-- 3. role guard: same rules as before, plus an exception used only by delete_user()
create or replace function public.guard_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('tracker.deleting_user', true), '') = 'on' then
    new.id := old.id; new.created_at := old.created_at;
    return new;
  end if;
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

-- 4. the delete itself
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
  delete from auth.users where id = target;   -- removes the login and its sessions
end $$;
revoke all on function public.delete_user(uuid) from public, anon;
grant execute on function public.delete_user(uuid) to authenticated;

-- make the website see the new function straight away
notify pgrst, 'reload schema';

-- Check: should say true
select exists(select 1 from pg_proc where proname = 'delete_user') as delete_user_ready;
