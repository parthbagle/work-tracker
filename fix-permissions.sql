-- Fix: give signed-in users permission to use the tracker tables
-- (row level security still decides WHICH rows each person sees).
grant usage on schema public to authenticated;
grant select, insert, update on public.profiles, public.updates, public.questions to authenticated;
grant select on public.update_revisions to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on function public.my_role(), public.is_active(), public.is_reviewer(),
  public.is_manager(), public.reset_password(uuid, text) to authenticated;

-- Make sure every existing account has a profile row
insert into public.profiles (id, full_name, email)
select u.id, coalesce(u.raw_user_meta_data->>'full_name', ''), u.email
from auth.users u
on conflict (id) do nothing;

-- Make Parth Bagle the manager
update public.profiles set role = 'manager' where email = 'parth.bagle@worklog.internal';

-- Check: this should list your account with role = manager
select full_name, email, role from public.profiles;
