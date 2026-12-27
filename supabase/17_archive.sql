-- TYAD: documents archive + optional Massar ID. Run after 16_programs.sql. Safe to re-run.
alter table students alter column massar_id drop not null;   -- still unique when filled in

create table if not exists archive_docs (
  id uuid primary key default gen_random_uuid(),
  category text not null check (category in ('general','letters','donations','expenses','activities','members','programs')),
  title text not null,
  path text not null unique,
  source_key text,
  doc_date date not null default current_date,
  created_by uuid default auth.uid(),
  created_by_name text,
  created_at timestamptz default now());

create or replace function can_archive(cat text) returns boolean
language sql stable security definer set search_path = public as $$
  select case cat
    when 'general'    then has_perm('members.view')
    when 'members'    then has_perm('members.view')
    when 'donations'  then has_perm('donations.manage')
    when 'expenses'   then has_perm('expenses.manage')
    when 'activities' then has_perm('community.manage')
    when 'programs'   then has_perm('operations.manage')
    when 'letters'    then has_perm('members.edit') or has_perm('community.manage') or has_perm('settings.edit')
    else false end $$;
grant execute on function can_archive(text) to authenticated;

-- only the president and the site admin can delete from the archive
create or replace function can_delete_archive() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select active and role in ('president','site_admin') from profiles where id = auth.uid()), false) $$;
grant execute on function can_delete_archive() to authenticated;

alter table archive_docs enable row level security;
drop policy if exists archive_read on archive_docs;
create policy archive_read on archive_docs for select to authenticated using (can_archive(category));
drop policy if exists archive_add on archive_docs;
create policy archive_add on archive_docs for insert to authenticated with check (can_archive(category));
drop policy if exists archive_del on archive_docs;
create policy archive_del on archive_docs for delete to authenticated using (can_delete_archive());
revoke all on archive_docs from anon, authenticated;
grant select, insert, delete on archive_docs to authenticated;
grant all on archive_docs to service_role;

-- private bucket: files open only through short-lived links, for people with the right permission
insert into storage.buckets (id, name, public) values ('archive','archive',false) on conflict (id) do update set public = false;
drop policy if exists archive_files_read on storage.objects;
create policy archive_files_read on storage.objects for select to authenticated
  using (bucket_id = 'archive' and can_archive((storage.foldername(name))[1]));
drop policy if exists archive_files_add on storage.objects;
create policy archive_files_add on storage.objects for insert to authenticated
  with check (bucket_id = 'archive' and can_archive((storage.foldername(name))[1]));
drop policy if exists archive_files_del on storage.objects;
create policy archive_files_del on storage.objects for delete to authenticated
  using (bucket_id = 'archive' and can_delete_archive());

-- history log (program receipts are left out so student names never appear there)
drop trigger if exists audit_archive_add on archive_docs;
create trigger audit_archive_add after insert on archive_docs for each row when (new.category <> 'programs') execute function log_change();
drop trigger if exists audit_archive_del on archive_docs;
create trigger audit_archive_del after delete on archive_docs for each row when (old.category <> 'programs') execute function log_change();
