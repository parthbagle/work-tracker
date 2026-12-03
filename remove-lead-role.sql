-- Removes the "Team lead" role completely.
-- Anyone who is currently a team lead becomes an Employee.
-- Paste into Supabase > SQL Editor (New query) and click Run. Safe to run more than once.

-- 1. move current team leads to employee
update public.profiles set role = 'employee' where role = 'lead';

-- 2. the database no longer accepts 'lead'
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('pending','employee','manager','admin','disabled'));

-- 3. only managers and admins can review everyone's updates
create or replace function public.is_active() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('employee','manager','admin'), false)
$$;
create or replace function public.is_reviewer() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('manager','admin'), false)
$$;

-- Check: nobody should still be listed as lead
select full_name, role from public.profiles order by role, full_name;
