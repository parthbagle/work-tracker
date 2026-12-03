-- When someone links and verifies their email, copy it into their profile
-- (so Team & access shows it). Paste into Supabase > SQL Editor (New query),
-- press Ctrl+A then Run. Safe to run more than once.

-- 1. role guard: same rules as before, plus exceptions used only by the database itself
create or replace function public.guard_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('tracker.deleting_user', true), '') = 'on'
     or coalesce(current_setting('tracker.syncing_email', true), '') = 'on' then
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

-- 2. when a login's email changes (after the person clicks the link), update the profile
create or replace function public.sync_profile_email() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('tracker.syncing_email', 'on', true);
  update public.profiles set email = new.email where id = new.id;
  perform set_config('tracker.syncing_email', 'off', true);
  return new;
end $$;
drop trigger if exists on_auth_user_email_changed on auth.users;
create trigger on_auth_user_email_changed after update of email on auth.users
  for each row when (old.email is distinct from new.email)
  execute function public.sync_profile_email();

-- 3. fix any profile that is already out of step
select set_config('tracker.syncing_email', 'on', false);
update public.profiles p set email = u.email from auth.users u
  where u.id = p.id and p.email is distinct from u.email;
select set_config('tracker.syncing_email', 'off', false);

-- Check: lists who still has to link an email
select full_name, email from public.profiles
where email like '%@worklog.internal' and role not in ('deleted') order by full_name;
