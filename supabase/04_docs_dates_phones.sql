-- TYAD v3.2: stored card/invoice files, payment date (date only), phone normalisation. Safe to re-run.

-- ===== stored documents =====
alter table members add column if not exists card_url text;
alter table members add column if not exists invoice_img_url text;
alter table members add column if not exists invoice_pdf_url text;

-- ===== payment date: plain DATE (no time), editable =====
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema='public' and table_name='members'
             and column_name='paid_at' and data_type='timestamp with time zone') then
    alter table members alter column paid_at type date using (paid_at at time zone 'Africa/Casablanca')::date;
  end if;
end $$;

create or replace function set_paid_at() returns trigger language plpgsql as $$
begin
  if new.paid then
    new.paid_at := coalesce(new.paid_at, (now() at time zone 'Africa/Casablanca')::date);
  else
    new.paid_at := null; new.card_url := null; new.invoice_img_url := null; new.invoice_pdf_url := null;
  end if;
  return new;
end $$;
drop trigger if exists set_paid_at_trg on members;
create trigger set_paid_at_trg before insert or update on members for each row execute function set_paid_at();

create or replace function guard_member_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or has_perm('members.edit') then return new; end if;
  if (to_jsonb(new) - 'status' - 'paid' - 'paid_at' - 'card_url' - 'invoice_img_url' - 'invoice_pdf_url')
     is distinct from (to_jsonb(old) - 'status' - 'paid' - 'paid_at' - 'card_url' - 'invoice_img_url' - 'invoice_pdf_url') then
    raise exception 'ليست لديك صلاحية تعديل بيانات المنخرط'; end if;
  if new.status is distinct from old.status and not has_perm('requests.approve') then
    raise exception 'ليست لديك صلاحية قبول/رفض الطلبات'; end if;
  if new.paid is distinct from old.paid and not (has_perm('payments.mark') or has_perm('requests.approve')) then
    raise exception 'ليست لديك صلاحية تسجيل الأداء'; end if;
  return new;
end $$;

-- audit: don't log pure file-URL changes
create or replace function log_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare r jsonb; o jsonb; ch jsonb := '{}'::jsonb; nm text; uname text;
begin
  if tg_op = 'DELETE' then r := to_jsonb(old); else r := to_jsonb(new); end if;
  if tg_op = 'UPDATE' then
    o := to_jsonb(old);
    select coalesce(jsonb_object_agg(k, jsonb_build_array(o->k, r->k)), '{}'::jsonb) into ch
      from jsonb_object_keys(r) as t(k) where o->k is distinct from r->k;
    if tg_table_name = 'members' then ch := ch - 'card_url' - 'invoice_img_url' - 'invoice_pdf_url'; end if;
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

-- ===== phones: "+212 6-12 34 56 78" -> "0612345678" (enforced in the database for every entry point) =====
create or replace function normalize_phone(p text) returns text language plpgsql immutable as $$
declare v text;
begin
  if p is null then return null; end if;
  v := regexp_replace(p, '[\s\-\.\(\)]', '', 'g');
  if v ~ '^(\+|00)212' then v := '0' || regexp_replace(regexp_replace(v, '^(\+|00)212', ''), '^0', '');
  elsif v ~ '^212[0-9]{9}$' then v := '0' || substr(v, 4); end if;
  return nullif(v, '');
end $$;

create or replace function trg_norm_phone() returns trigger language plpgsql as $$
begin
  if tg_table_name = 'donations' then new.donor_phone := normalize_phone(new.donor_phone);
  else new.phone := normalize_phone(new.phone); end if;
  return new;
end $$;
drop trigger if exists norm_phone_members on members;   create trigger norm_phone_members   before insert or update on members   for each row execute function trg_norm_phone();
drop trigger if exists norm_phone_ideas on ideas;       create trigger norm_phone_ideas     before insert or update on ideas     for each row execute function trg_norm_phone();
drop trigger if exists norm_phone_donations on donations; create trigger norm_phone_donations before insert or update on donations for each row execute function trg_norm_phone();

update members   set phone       = normalize_phone(phone)       where phone       is distinct from normalize_phone(phone);
update ideas     set phone       = normalize_phone(phone)       where phone       is distinct from normalize_phone(phone);
update donations set donor_phone = normalize_phone(donor_phone) where donor_phone is distinct from normalize_phone(donor_phone);

-- ===== storage: staff may overwrite generated files under docs/ =====
drop policy if exists "staff overwrite docs" on storage.objects;
create policy "staff overwrite docs" on storage.objects for update to authenticated
  using (bucket_id = 'uploads' and name like 'docs/%') with check (bucket_id = 'uploads' and name like 'docs/%');
