-- TYAD v3 upgrade. Run AFTER 01_base.sql. Safe to re-run.

-- ===== profiles: granular permissions =====
alter table profiles add column if not exists permissions text[] not null default '{}';
alter table profiles add column if not exists active boolean not null default true;
alter table profiles drop constraint if exists profiles_role_check;
alter table profiles add constraint profiles_role_check check (role in
  ('president','vice_president','treasurer','vice_treasurer','secretary','vice_secretary','advisor','viewer'));

-- ===== members: board positions =====
alter table members add column if not exists board_position text;
alter table members add column if not exists board_order int default 99;
alter table members alter column cin drop not null;
alter table members alter column phone drop not null;

-- ===== settings =====
alter table settings add column if not exists show_donations boolean default true;
alter table settings add column if not exists donations_enabled boolean default true;
alter table settings add column if not exists donations_note text;

-- ===== permission helper (president = everything) =====
create or replace function has_perm(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select active and (role = 'president' or p = any(permissions))
                   from profiles where id = auth.uid()), false) $$;
create or replace function is_president() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select active and role = 'president' from profiles where id = auth.uid()), false) $$;

-- ===== donations =====
create table if not exists donations (
  id uuid primary key default gen_random_uuid(),
  amount numeric not null check (amount > 0 and amount <= 1000000),
  display_name text,                -- null = anonymous
  message text, donor_phone text,   -- private
  method text default 'bank', receipt_url text,
  status text not null default 'pending' check (status in ('pending','confirmed','rejected')),
  created_at timestamptz default now());

-- ===== audit log =====
create table if not exists audit_log (
  id bigint generated always as identity primary key,
  user_id uuid, user_name text, action text, entity text, entity_id text,
  summary text, changes jsonb, created_at timestamptz default now());

create or replace function log_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare r jsonb; o jsonb; ch jsonb := '{}'::jsonb; nm text; uname text;
begin
  if tg_op = 'DELETE' then r := to_jsonb(old); else r := to_jsonb(new); end if;
  if tg_op = 'UPDATE' then
    o := to_jsonb(old);
    select coalesce(jsonb_object_agg(k, jsonb_build_array(o->k, r->k)), '{}'::jsonb) into ch
      from jsonb_object_keys(r) as t(k) where o->k is distinct from r->k;
    if ch = '{}'::jsonb then return new; end if;
  end if;
  if tg_table_name = 'profiles' and auth.uid() is null then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;
  nm := coalesce(r->>'full_name', r->>'title', r->>'display_name', r->>'email', r->>'text', r->>'amount', tg_table_name);
  select coalesce(nullif(full_name,''), email) into uname from profiles where id = auth.uid();
  insert into audit_log (user_id, user_name, action, entity, entity_id, summary, changes)
  values (auth.uid(), coalesce(uname, case when auth.uid() is null then 'زائر (عام)' else 'مجهول' end),
          tg_op, tg_table_name, r->>'id', left(nm,120), ch);
  if tg_op = 'DELETE' then return old; else return new; end if;
end $$;

drop trigger if exists audit_members on members;     create trigger audit_members     after insert or update or delete on members     for each row execute function log_change();
drop trigger if exists audit_donations on donations; create trigger audit_donations   after insert or update or delete on donations   for each row execute function log_change();
drop trigger if exists audit_ideas on ideas;         create trigger audit_ideas       after insert or delete on ideas                 for each row execute function log_change();
drop trigger if exists audit_activities on activities; create trigger audit_activities after insert or update or delete on activities for each row execute function log_change();
drop trigger if exists audit_settings on settings;   create trigger audit_settings   after update on settings                         for each row execute function log_change();
drop trigger if exists audit_profiles on profiles;   create trigger audit_profiles   after update or delete on profiles               for each row execute function log_change();

-- ===== guard: restricted staff can only change what their permission allows =====
create or replace function guard_member_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or has_perm('members.edit') then return new; end if;
  if (to_jsonb(new) - 'status' - 'paid') is distinct from (to_jsonb(old) - 'status' - 'paid') then
    raise exception 'ليست لديك صلاحية تعديل بيانات المنخرط'; end if;
  if new.status is distinct from old.status and not has_perm('requests.approve') then
    raise exception 'ليست لديك صلاحية قبول/رفض الطلبات'; end if;
  if new.paid is distinct from old.paid and not (has_perm('payments.mark') or has_perm('requests.approve')) then
    raise exception 'ليست لديك صلاحية تسجيل الأداء'; end if;
  return new;
end $$;
drop trigger if exists guard_members on members;
create trigger guard_members before update on members for each row execute function guard_member_update();

-- ===== public views (safe columns only) =====
create or replace view board_members as
  select id, full_name, board_position, board_order, photo_url from members
  where board_position is not null and status = 'approved';
create or replace view public_donations as
  select id, amount, display_name, message, created_at from donations
  where status = 'confirmed' and coalesce((select show_donations from settings where id = 1), false);

-- ===== seed the board =====
insert into members (full_name, board_position, board_order, title, status, paid, fee)
select v.n, v.p, v.o, 'عضو المكتب المسير', 'approved', true, 0
from (values ('اوشفيل عبدالاله','الرئيس',1),('الحسين اوشفيل','نائب الرئيس',2),('محمد القاضي','أمين المال',3),
  ('عبدالجليل الحيان','نائب أمين المال',4),('رضوان طيب الحياة','الكاتب العام',5),
  ('عبدالرحيم الطالب','نائب الكاتب العام',6),('عبدالرحمان القاضي','المستشار',7)) as v(n,p,o)
where not exists (select 1 from members m where m.board_position = v.p);

-- ===== RLS: drop old policies, create permission-based ones =====
alter table donations enable row level security; alter table audit_log enable row level security;
do $$ declare r record; begin
  for r in select policyname, tablename from pg_policies where schemaname='public'
           and tablename in ('settings','members','profiles','activities','ideas','donations','audit_log')
  loop execute format('drop policy %I on public.%I', r.policyname, r.tablename); end loop; end $$;

create policy settings_read   on settings for select using (true);
create policy settings_update on settings for update to authenticated using (has_perm('settings.edit'));

create policy members_apply  on members for insert to anon, authenticated with check (status='pending' and paid=false);
create policy members_add    on members for insert to authenticated with check (has_perm('members.edit'));
create policy members_read   on members for select to authenticated
  using (has_perm('members.view') or has_perm('members.edit') or has_perm('requests.approve'));
create policy members_update on members for update to authenticated
  using (has_perm('members.edit') or has_perm('requests.approve') or has_perm('payments.mark'));
create policy members_delete on members for delete to authenticated using (has_perm('members.delete'));

create policy profiles_read   on profiles for select to authenticated using (id = auth.uid() or is_president());
create policy profiles_update on profiles for update to authenticated using (is_president());
create policy profiles_delete on profiles for delete to authenticated using (is_president() and id <> auth.uid());

create policy act_read  on activities for select using (true);
create policy act_write on activities for all to authenticated using (has_perm('community.manage')) with check (has_perm('community.manage'));
create policy ideas_send   on ideas for insert to anon, authenticated with check (true);
create policy ideas_read   on ideas for select to authenticated using (has_perm('community.manage'));
create policy ideas_delete on ideas for delete to authenticated using (has_perm('community.manage'));

create policy don_give   on donations for insert to anon, authenticated with check (status='pending');
create policy don_manage on donations for all to authenticated using (has_perm('donations.manage')) with check (has_perm('donations.manage'));
create policy audit_read on audit_log for select to authenticated using (has_perm('audit.view'));

-- ===== grants =====
grant usage on schema public to anon, authenticated;
grant select on settings, activities, board_members, public_donations to anon, authenticated;
grant insert on members, ideas, donations to anon, authenticated;
grant select, insert, update, delete on members, activities, ideas, donations to authenticated;
grant update on settings to authenticated;
grant select, update, delete on profiles to authenticated;
grant select on audit_log to authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;
grant execute on function has_perm(text), is_president(), my_role() to anon, authenticated;
