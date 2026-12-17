-- Member accounts (read-only portal). Run AFTER 06. Safe to re-run.
alter table profiles add column if not exists member_id uuid unique references members(id) on delete set null;
alter table profiles drop constraint if exists profiles_role_check;
alter table profiles add constraint profiles_role_check check (role in
  ('president','vice_president','treasurer','vice_treasurer','secretary','vice_secretary','advisor','viewer','site_admin','member'));
-- member accounts can never hold staff permissions, so every table policy refuses them
alter table profiles drop constraint if exists member_no_perms;
alter table profiles add constraint member_no_perms check (role <> 'member' or permissions = '{}');

alter table settings add column if not exists member_access jsonb not null default
  '{"members":true,"activities":true,"donations":true,"expenses":true,"reports":true,"history":false}';

drop policy if exists "staff overwrite docs" on storage.objects;
create policy "staff overwrite docs" on storage.objects for update to authenticated
  using (bucket_id='uploads' and name like 'docs/%' and coalesce(my_role(),'member') <> 'member')
  with check (bucket_id='uploads' and name like 'docs/%' and coalesce(my_role(),'member') <> 'member');

-- The only door for members: returns safe columns of the sections switched on.
create or replace function member_portal() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a jsonb; rep boolean; r jsonb := '{}';
begin
  if not exists (select 1 from profiles p join members m on m.id = p.member_id
                 where p.id = auth.uid() and p.active and p.role = 'member' and m.status = 'approved') then
    raise exception 'غير مصرح'; end if;
  select member_access into a from settings where id = 1;
  rep := coalesce((a->>'reports')::boolean, false);
  if (a->>'members')::boolean then r := r || jsonb_build_object('members', (select coalesce(jsonb_agg(x),'[]') from
    (select member_no, full_name, coalesce(board_position, title) as role, photo_url from members
     where status='approved' order by member_no nulls last) x)); end if;
  if (a->>'activities')::boolean then r := r || jsonb_build_object('activities', (select coalesce(jsonb_agg(x),'[]') from
    (select title, activity_date as date, location, description, case when rep then report_url end as report
     from activities order by activity_date desc nulls last) x)); end if;
  if (a->>'donations')::boolean then r := r || jsonb_build_object('donations', (select coalesce(jsonb_agg(x),'[]') from
    (select coalesce(display_name,'فاعل خير') as name, amount, item, donated_at as date from donations
     where status='confirmed' order by donated_at desc) x)); end if;
  if (a->>'expenses')::boolean then r := r || jsonb_build_object('expenses', (select coalesce(jsonb_agg(x),'[]') from
    (select purpose, amount, spent_at as date, case when rep then report_url end as report
     from expenses order by spent_at desc) x)); end if;
  if (a->>'history')::boolean then r := r || jsonb_build_object('history', (select coalesce(jsonb_agg(x),'[]') from
    (select created_at as date, user_name, action, entity,
       case when entity in ('members','activities','expenses') then summary end as summary
     from audit_log where entity in ('members','activities','expenses','donations')
     order by created_at desc limit 100) x)); end if;
  return r;
end $$;
revoke all on function member_portal() from public, anon;
grant execute on function member_portal() to authenticated;
