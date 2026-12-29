-- TYAD phase 0 — apply on a COPY of the database first, then on production.
-- Run AFTER 17_archive.sql. Safe to re-run.
--
-- This file does not drop or rename tables or columns.
-- It does not make the uploads bucket private, so links already stored in the
-- database (board photos, logo, cards, receipts) keep opening.
-- It does not add Cloudflare Turnstile: the current pages have no captcha
-- widget, so requiring one now would stop registration, donations and ideas.
-- Decision (phase 1): site_admin is a full administrator, same as the president.
-- has_perm() and is_president() both treat an active site_admin that way.
-- is_president() keeps its name because the account policies already call it;
-- after this file it means "president or site admin".
--
-- What it does:
--   1. Stop anonymous listing of the uploads bucket. Staff can still read
--      objects (needed to overwrite generated files).
--   2. Anonymous and member uploads may only land in photos/ or receipts/,
--      with an allowed extension. Active staff may still upload anywhere
--      in this bucket (docs/, activities/, branding/, books/, expenses/, broadcast/).
--   4. A public insert can no longer set board role, member number, paid,
--      document links, or a confirmed donation. The current forms keep working.
--   5. Simple rate limits on the three public forms (not a captcha).
--   6. member_portal() no longer returns MD5(national id). It returns a keyed
--      hash. The key stays in the database and is not readable by the website.
--   8. A deactivated account no longer counts as staff in my_role().

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- 7. One rule: an active president or site_admin has every permission.
--    Account policies call is_president(); that function now includes site_admin.
-- 8. Deactivated accounts lose the role used by storage and push helpers.
-- ---------------------------------------------------------------------------
create or replace function has_perm(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select active and (role in ('president', 'site_admin') or p = any(permissions))
                   from profiles where id = auth.uid()), false) $$;

create or replace function is_president() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select active and role in ('president', 'site_admin')
                   from profiles where id = auth.uid()), false) $$;

create or replace function my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from profiles where id = auth.uid() and active
$$;

create or replace function is_active_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select active and role <> 'member' from profiles where id = auth.uid()),
    false)
$$;
revoke all on function is_active_staff() from public, anon;
grant execute on function is_active_staff() to authenticated;

-- ---------------------------------------------------------------------------
-- 1 and 2. Uploads bucket: no public listing; narrow anonymous uploads.
-- ---------------------------------------------------------------------------
create or replace function public_upload_ok(object_name text, meta jsonb) returns boolean
language sql stable
set search_path = public, storage as $$
  select object_name is not null
    and object_name !~ '\.\.'
    and coalesce((meta->>'size')::bigint, 0) >= 0
    and (
      (
        (storage.foldername(object_name))[1] = 'photos'
        and coalesce(array_length(storage.foldername(object_name), 1), 0) = 1
        and lower(storage.extension(object_name)) = any (
          array['jpg','jpeg','png','webp','gif','heic','heif','bmp','jfif'])
        and coalesce((meta->>'size')::bigint, 0) <= 8388608   -- 8 MB; current site does not compress
      )
      or (
        (storage.foldername(object_name))[1] = 'receipts'
        and coalesce(array_length(storage.foldername(object_name), 1), 0) = 1
        and lower(storage.extension(object_name)) = any (
          array['jpg','jpeg','png','webp','gif','heic','heif','bmp','jfif','pdf'])
        and coalesce((meta->>'size')::bigint, 0) <= 10485760  -- 10 MB
      )
    )
$$;
revoke all on function public_upload_ok(text, jsonb) from public;
grant execute on function public_upload_ok(text, jsonb) to anon, authenticated;

drop policy if exists "anyone uploads" on storage.objects;
drop policy if exists "public read uploads" on storage.objects;
drop policy if exists "public form uploads" on storage.objects;
drop policy if exists "staff read uploads" on storage.objects;
drop policy if exists "staff uploads" on storage.objects;

-- Listing and the storage API. Public https://.../object/public/uploads/... links
-- still work because the bucket itself stays public.
create policy "staff read uploads" on storage.objects
  for select to authenticated
  using (bucket_id = 'uploads' and is_active_staff());

create policy "public form uploads" on storage.objects
  for insert to anon, authenticated
  with check (bucket_id = 'uploads' and public_upload_ok(name, metadata));

create policy "staff uploads" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'uploads'
    and is_active_staff()
    and name !~ '\.\.'
    and coalesce((metadata->>'size')::bigint, 0) <= 20971520  -- 20 MB
  );

drop policy if exists "staff overwrite docs" on storage.objects;
create policy "staff overwrite docs" on storage.objects
  for update to authenticated
  using (bucket_id = 'uploads' and name like 'docs/%' and is_active_staff())
  with check (bucket_id = 'uploads' and name like 'docs/%' and is_active_staff());

-- ---------------------------------------------------------------------------
-- 4 and 5. Public forms: keep only the fields the current pages send,
-- and refuse a burst of repeats. Staff inserts are unchanged.
-- ---------------------------------------------------------------------------
create or replace function public_file_url_ok(u text, folder text) returns boolean
language plpgsql immutable as $$
declare path text;
begin
  if u is null or btrim(u) = '' then return true; end if;
  if u !~* '^https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/uploads/' then
    return false;
  end if;
  path := split_part(regexp_replace(u, '^https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/uploads/', ''), '?', 1);
  return path ~* ('^' || folder || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp|gif|heic|heif|bmp|jfif|pdf)$');
end $$;
revoke all on function public_file_url_ok(text, text) from public, anon, authenticated;

create or replace function guard_public_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare cin_key text; phone_key text;
begin
  if tg_table_name = 'members' then
    if has_perm('members.edit') then return new; end if;
    new.phone := normalize_phone(new.phone);
    new.cin := nullif(upper(regexp_replace(coalesce(new.cin, ''), '\s', '', 'g')), '');
    if coalesce(btrim(new.full_name), '') = '' or new.cin is null or coalesce(new.phone, '') = '' then
      raise exception 'الاسم والبطاقة الوطنية والهاتف مطلوبة';
    end if;
    if (select count(*) from members where upper(regexp_replace(coalesce(cin, ''), '\s', '', 'g')) = new.cin
          and created_at > now() - interval '1 day') >= 3 then
      raise exception 'تم إرسال عدة طلبات بهذه البطاقة الوطنية. حاول غداً';
    end if;
    if (select count(*) from members where phone = new.phone and created_at > now() - interval '1 day') >= 5 then
      raise exception 'تم إرسال عدة طلبات بهذا الهاتف. حاول غداً';
    end if;
    new.status := 'pending';
    new.paid := false;
    new.paid_at := null;
    new.expires_at := null;
    new.member_no := null;
    new.board_position := null;
    new.board_order := 99;
    new.title := 'منخرط';
    new.job := null;
    new.card_url := null;
    new.invoice_img_url := null;
    new.invoice_pdf_url := null;
    new.fees_total := 0;
    new.fee := coalesce((select fee from settings where id = 1), 50);
    if new.pay_method is null or new.pay_method not in ('cash', 'bank', 'member') then
      new.pay_method := 'cash';
    end if;
    if new.pay_method <> 'member' then
      new.transfer_to := null;
      new.transfer_how := null;
      new.transfer_date := null;
      new.transfer_details := null;
    end if;
    if not public_file_url_ok(new.photo_url, 'photos') or coalesce(new.photo_url, '') ~* '\.pdf(\?|$)' then
      raise exception 'رابط الصورة غير مقبول';
    end if;
    if not public_file_url_ok(new.receipt_url, 'receipts') then
      raise exception 'رابط الإثبات غير مقبول';
    end if;
    return new;
  end if;

  if tg_table_name = 'donations' then
    if has_perm('donations.manage') then return new; end if;
    new.donor_phone := normalize_phone(new.donor_phone);
    phone_key := new.donor_phone;
    if phone_key is not null and (select count(*) from donations
          where donor_phone = phone_key and created_at > now() - interval '1 day') >= 10 then
      raise exception 'تم إرسال عدة تبرعات بهذا الهاتف. حاول غداً';
    end if;
    if (select count(*) from donations where created_at > now() - interval '1 hour') >= 40 then
      raise exception 'وصلت طلبات كثيرة. حاول بعد ساعة';
    end if;
    new.status := 'pending';
    new.kind := 'money';
    new.item := null;
    new.donor_name := null;
    new.details := null;
    new.statement_url := null;
    new.statement_img_url := null;
    new.donated_at := (now() at time zone 'Africa/Casablanca')::date;
    if new.method is null or new.method not in ('cash', 'bank') then
      new.method := 'cash';
    end if;
    if new.method <> 'bank' then new.receipt_url := null; end if;
    if not public_file_url_ok(new.receipt_url, 'receipts') then
      raise exception 'رابط الإثبات غير مقبول';
    end if;
    return new;
  end if;

  if tg_table_name = 'ideas' then
    if has_perm('community.manage') then return new; end if;
    new.phone := normalize_phone(new.phone);
    if coalesce(btrim(new.text), '') = '' then
      raise exception 'نص الفكرة مطلوب';
    end if;
    if new.phone is not null and (select count(*) from ideas
          where phone = new.phone and created_at > now() - interval '1 day') >= 5 then
      raise exception 'تم إرسال عدة أفكار بهذا الهاتف. حاول غداً';
    end if;
    if (select count(*) from ideas where created_at > now() - interval '1 hour') >= 20 then
      raise exception 'وصلت أفكار كثيرة. حاول بعد ساعة';
    end if;
    new.is_read := false;
    return new;
  end if;

  return new;
end $$;
revoke all on function guard_public_insert() from public, anon, authenticated;

drop trigger if exists yy_public_form_guard on members;
create trigger yy_public_form_guard before insert on members
  for each row execute function guard_public_insert();
drop trigger if exists yy_public_form_guard on donations;
create trigger yy_public_form_guard before insert on donations
  for each row execute function guard_public_insert();
drop trigger if exists yy_public_form_guard on ideas;
create trigger yy_public_form_guard before insert on ideas
  for each row execute function guard_public_insert();

-- ---------------------------------------------------------------------------
-- 6. Keyed hash for the national id shown to member accounts.
--    The raw id is still not returned. The key is not granted to the website.
-- ---------------------------------------------------------------------------
create table if not exists app_secrets (
  id int primary key default 1 check (id = 1),
  cin_hmac_key text not null
);
alter table app_secrets enable row level security;   -- no policies: only security-definer functions read it
revoke all on app_secrets from public, anon, authenticated;

insert into app_secrets (id, cin_hmac_key)
values (1, encode(extensions.gen_random_bytes(32), 'hex'))
on conflict (id) do nothing;

create or replace function cin_fingerprint(c text) returns text
language plpgsql stable security definer set search_path = public, extensions as $$
declare k text;
begin
  if coalesce(btrim(c), '') = '' then return null; end if;
  select cin_hmac_key into k from app_secrets where id = 1;
  if k is null or k = '' then raise exception 'cin key missing'; end if;
  return encode(hmac(upper(regexp_replace(c, '\s', '', 'g')), k, 'sha256'), 'hex');
end $$;
revoke all on function cin_fingerprint(text) from public, anon, authenticated;

create or replace function member_portal() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a jsonb; rep boolean; dash boolean; sec boolean; r jsonb := '{}';
begin
  if not exists (select 1 from profiles p join members m on m.id = p.member_id
                 where p.id = auth.uid() and p.active and p.role = 'member' and m.status = 'approved') then
    raise exception 'غير مصرح'; end if;
  select member_access into a from settings where id = 1;
  rep  := coalesce((a->>'reports')::boolean, false);
  dash := coalesce((a->>'dashboard')::boolean, false);
  r := jsonb_build_object('access', jsonb_build_object(
         'dashboard', dash, 'members', coalesce((a->>'members')::boolean, false),
         'activities', coalesce((a->>'activities')::boolean, false), 'donations', coalesce((a->>'donations')::boolean, false),
         'expenses', coalesce((a->>'expenses')::boolean, false), 'history', coalesce((a->>'history')::boolean, false),
         'reports', rep));

  if dash or coalesce((a->>'members')::boolean, false) then
    r := r || jsonb_build_object(
      'members', (select coalesce(jsonb_agg(x), '[]') from
        (select id, full_name, title, board_position, photo_url, paid, paid_at, expires_at, join_date, created_at,
                coalesce(fee, 0) as fee, status, cin_fingerprint(cin) as cin
         from members where status = 'approved' order by member_no nulls last, created_at) x),
      'payments', (select coalesce(jsonb_agg(x), '[]') from
        (select p.member_id, p.paid_at, p.expires_at, p.amount from membership_payments p
         join members m on m.id = p.member_id where m.status = 'approved') x));
  end if;

  if dash or coalesce((a->>'donations')::boolean, false) then
    r := r || jsonb_build_object('donations', (select coalesce(jsonb_agg(x), '[]') from
      (select id, donated_at, status, kind, amount, item, method, coalesce(display_name, 'فاعل خير') as name
       from donations where status = 'confirmed' order by donated_at desc) x));
  end if;

  sec := coalesce((a->>'expenses')::boolean, false);
  if dash or sec then
    r := r || jsonb_build_object('expenses', (select coalesce(jsonb_agg(x), '[]') from
      (select id, spent_at, amount,
              case when sec then purpose end as purpose,
              case when sec then spent_by end as spent_by,
              case when sec and rep then report_url end as report,
              case when sec and rep then receipt_url end as proof
       from expenses order by spent_at desc) x));
  end if;

  if dash or coalesce((a->>'activities')::boolean, false) then
    r := r || jsonb_build_object('activities', (select coalesce(jsonb_agg(x), '[]') from
      (select id, title, activity_date, created_at, location, description, photo_url,
              cardinality(photos) as n_photos, case when rep then report_url end as report
       from activities order by activity_date desc nulls last, created_at desc) x));
  end if;

  if coalesce((a->>'history')::boolean, false) then
    r := r || jsonb_build_object('history', (select coalesce(jsonb_agg(x), '[]') from
      (select created_at, user_name, action, entity,
              case when entity in ('members','activities','expenses') then summary end as summary
       from audit_log where entity in ('members','activities','expenses','donations')
       order by created_at desc limit 100) x));
  end if;
  return r;
end $$;
revoke all on function member_portal() from public, anon;
grant execute on function member_portal() to authenticated;
