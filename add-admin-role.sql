-- Adds an "admin" role with exactly the same powers as "manager".
-- Paste into Supabase > SQL Editor and click Run. Safe to run more than once.

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('pending','employee','lead','manager','admin','disabled'));

create or replace function public.is_active() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('employee','lead','manager','admin'), false)
$$;
create or replace function public.is_reviewer() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('lead','manager','admin'), false)
$$;
create or replace function public.is_manager() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('manager','admin'), false)
$$;

-- Check: should show the new rule including 'admin'
select pg_get_constraintdef(oid) from pg_constraint where conname = 'profiles_role_check';
