-- Lets ADMINS (only) delete updates and questions from the tracker.
-- Deleting an update also deletes its questions and its earlier versions.
-- Paste into Supabase > SQL Editor (New query) and click Run. Safe to run more than once.

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() = 'admin', false)
$$;
grant execute on function public.is_admin() to authenticated;

-- when an update is deleted, remove its questions and saved versions with it
alter table public.questions drop constraint if exists questions_update_id_fkey;
alter table public.questions add constraint questions_update_id_fkey
  foreign key (update_id) references public.updates(id) on delete cascade;
alter table public.update_revisions drop constraint if exists update_revisions_update_id_fkey;
alter table public.update_revisions add constraint update_revisions_update_id_fkey
  foreign key (update_id) references public.updates(id) on delete cascade;

grant delete on public.updates, public.questions to authenticated;

drop policy if exists "updates delete" on public.updates;
create policy "updates delete" on public.updates for delete to authenticated
  using (public.is_admin());

drop policy if exists "questions delete" on public.questions;
create policy "questions delete" on public.questions for delete to authenticated
  using (public.is_admin());

-- Check: should list the two delete rules
select tablename, policyname from pg_policies where policyname like '%delete';
