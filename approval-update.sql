-- Tracker update: approval buttons, no deleting, no password resets by others.
-- Paste into Supabase > SQL Editor (New query) and click Run. Safe to run more than once.

-- 1. Nobody can delete updates or questions from the website any more
drop policy if exists "updates delete"   on public.updates;
drop policy if exists "questions delete" on public.questions;
revoke delete on public.updates, public.questions from authenticated;

-- 2. Managers/admins can no longer reset other people's passwords
--    (everyone changes only their own, with "Change password")
drop function if exists public.reset_password(uuid, text);

-- 3. From the website, managers/admins can only approve, reject, remove or restore EMPLOYEES.
--    Making someone a manager or admin is done here in the SQL Editor (see bottom).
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

-- Check: should return two rows saying false
select 'can delete updates' as check_name, has_table_privilege('authenticated','public.updates','DELETE') as allowed
union all
select 'reset function exists', exists(select 1 from pg_proc where proname = 'reset_password');

-- To make someone a manager or admin later, run ONE line like this (use their exact name):
-- update public.profiles set role = 'manager' where lower(full_name) = lower('Their Name');
-- update public.profiles set role = 'admin'   where lower(full_name) = lower('Their Name');
