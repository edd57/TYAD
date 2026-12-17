-- TYAD v3.1: richer donations, expenses, member paid date. Safe to re-run.

-- ===== service_role access (needed by the manage-users edge function) =====
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;

-- ===== donations: money or in-kind, donor name, source, date/time, attachment, note =====
alter table donations alter column amount drop not null;
alter table donations drop constraint if exists donations_amount_check;
alter table donations add column if not exists kind text not null default 'money';
alter table donations add column if not exists item text;          -- what was given when in-kind
alter table donations add column if not exists donor_name text;    -- real name (private)
alter table donations add column if not exists note text;          -- private admin note
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='donations' and column_name='donated_at') then
    alter table donations add column donated_at timestamptz not null default now();
    update donations set donated_at = created_at;
  end if;
end $$;
alter table donations drop constraint if exists donations_kind_check;
alter table donations add constraint donations_kind_check check (kind in ('money','in_kind'));
alter table donations drop constraint if exists donations_value_check;
alter table donations add constraint donations_value_check check (
  (kind = 'money' and amount > 0 and amount <= 10000000) or
  (kind = 'in_kind' and item is not null and length(trim(item)) > 0));
-- `method` (source) now accepts: cash | bank | wire | cheque | other ; `receipt_url` = attachment (image or PDF)

drop view if exists public_donations;
create view public_donations as
  select id, amount, display_name, message, created_at, donated_at, kind, item from donations
  where status = 'confirmed' and coalesce((select show_donations from settings where id = 1), false);
grant select on public_donations to anon, authenticated;

-- ===== expenses =====
create table if not exists expenses (
  id uuid primary key default gen_random_uuid(),
  amount numeric not null check (amount > 0),
  spent_at timestamptz not null default now(),
  purpose text not null,
  receipt_url text,
  note text,
  created_by uuid default auth.uid(),
  created_at timestamptz default now());
alter table expenses enable row level security;
drop policy if exists exp_all on expenses;
create policy exp_all on expenses for all to authenticated
  using (has_perm('expenses.manage')) with check (has_perm('expenses.manage'));
grant select, insert, update, delete on expenses to authenticated;
grant all on expenses to service_role;

-- ===== members: date of payment =====
alter table members add column if not exists paid_at timestamptz;
update members m set paid_at = coalesce(
  (select max(a.created_at) from audit_log a where a.entity='members' and a.entity_id = m.id::text
     and a.action='UPDATE' and a.changes->'paid'->>1 = 'true'), m.created_at)
where m.paid and m.paid_at is null;          -- best guess for rows paid before this column existed

create or replace function set_paid_at() returns trigger language plpgsql as $$
begin
  if new.paid then
    if tg_op = 'INSERT' or not coalesce(old.paid, false) then new.paid_at := now(); end if;
  else new.paid_at := null; end if;
  return new;
end $$;
drop trigger if exists set_paid_at_trg on members;
create trigger set_paid_at_trg before insert or update on members for each row execute function set_paid_at();

create or replace function guard_member_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or has_perm('members.edit') then return new; end if;
  if (to_jsonb(new) - 'status' - 'paid' - 'paid_at') is distinct from (to_jsonb(old) - 'status' - 'paid' - 'paid_at') then
    raise exception 'ليست لديك صلاحية تعديل بيانات المنخرط'; end if;
  if new.status is distinct from old.status and not has_perm('requests.approve') then
    raise exception 'ليست لديك صلاحية قبول/رفض الطلبات'; end if;
  if new.paid is distinct from old.paid and not (has_perm('payments.mark') or has_perm('requests.approve')) then
    raise exception 'ليست لديك صلاحية تسجيل الأداء'; end if;
  return new;
end $$;

-- ===== audit: better summaries + expenses =====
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
  nm := coalesce(r->>'full_name', r->>'donor_name', r->>'title', r->>'display_name', r->>'purpose', r->>'item',
                 r->>'email', r->>'text', r->>'amount', tg_table_name);
  select coalesce(nullif(full_name,''), email) into uname from profiles where id = auth.uid();
  insert into audit_log (user_id, user_name, action, entity, entity_id, summary, changes)
  values (auth.uid(), coalesce(uname, case when auth.uid() is null then 'زائر (عام)' else 'مجهول' end),
          tg_op, tg_table_name, r->>'id', left(nm,120), ch);
  if tg_op = 'DELETE' then return old; else return new; end if;
end $$;
drop trigger if exists audit_expenses on expenses;
create trigger audit_expenses after insert or update or delete on expenses for each row execute function log_change();
