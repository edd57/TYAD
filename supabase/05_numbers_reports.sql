-- TYAD v3.3: member number only after payment (renumbered by payment date), donation statements,
-- expense executor + details + reports, richer activities (details, gallery, report). Safe to re-run.

-- ===== 1) member number: assigned when the member is first marked paid =====
alter table members alter column member_no drop not null;
alter table members alter column member_no drop default;

grant usage, select on sequence members_member_no_seq to authenticated, service_role;

create or replace function assign_member_no() returns trigger language plpgsql as $$
begin
  if new.paid and new.member_no is null then
    new.member_no := nextval('members_member_no_seq');
  end if;
  return new;
end $$;
drop trigger if exists assign_member_no_trg on members;
create trigger assign_member_no_trg before insert or update on members for each row execute function assign_member_no();

-- ===== 1b) ONE-TIME renumbering: paid members only, ordered by payment date (then registration date) =====
-- Safe to re-run any time you want to rebuild the order (e.g. after back-dating a payment).
alter table members disable trigger audit_members;     -- don't flood the audit log
update members set member_no = null;
with ranked as (
  select id, row_number() over (order by paid_at asc nulls last, created_at asc, id) as rn
  from members where paid
)
update members m set member_no = r.rn from ranked r where m.id = r.id;
select setval('members_member_no_seq', greatest(coalesce((select max(member_no) from members), 0), 1), (select count(*) > 0 from members where member_no is not null));
-- numbers changed => stored cards/receipts are stale; they are re-generated automatically the next time someone opens them
update members set card_url = null, invoice_img_url = null, invoice_pdf_url = null where paid;
alter table members enable trigger audit_members;

-- ===== 2) generated files: don't spam the audit log with file-URL-only changes =====
create or replace function log_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare r jsonb; o jsonb; ch jsonb := '{}'::jsonb; nm text; uname text;
begin
  if tg_op = 'DELETE' then r := to_jsonb(old); else r := to_jsonb(new); end if;
  if tg_op = 'UPDATE' then
    o := to_jsonb(old);
    select coalesce(jsonb_object_agg(k, jsonb_build_array(o->k, r->k)), '{}'::jsonb) into ch
      from jsonb_object_keys(r) as t(k) where o->k is distinct from r->k;
    ch := ch - 'card_url' - 'invoice_img_url' - 'invoice_pdf_url' - 'statement_url' - 'statement_img_url' - 'report_url' - 'report_img_url';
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

-- ===== 3) donations: generated statement (PDF + preview image) =====
alter table donations add column if not exists statement_url text;
alter table donations add column if not exists statement_img_url text;

-- ===== 4) expenses: executor, "note" -> "details", generated report =====
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema='public' and table_name='expenses' and column_name='note')
     and not exists (select 1 from information_schema.columns where table_schema='public' and table_name='expenses' and column_name='details') then
    alter table expenses rename column note to details;
  end if;
end $$;
alter table expenses add column if not exists details text;
alter table expenses add column if not exists spent_by text;        -- who carried out the expense (typed by hand)
alter table expenses add column if not exists report_url text;
alter table expenses add column if not exists report_img_url text;

-- ===== 5) activities: date, place, full details, photo gallery, generated report =====
alter table activities add column if not exists activity_date date;
alter table activities add column if not exists location text;
alter table activities add column if not exists details text;
alter table activities add column if not exists photos text[] not null default '{}';
alter table activities add column if not exists report_url text;
alter table activities add column if not exists report_img_url text;
update activities set photos = array[photo_url] where photo_url is not null and cardinality(photos) = 0;   -- old single photo -> gallery

-- ===== 6) storage: staff may overwrite generated files under docs/ (already set in 04; repeated for safety) =====
drop policy if exists "staff overwrite docs" on storage.objects;
create policy "staff overwrite docs" on storage.objects for update to authenticated
  using (bucket_id = 'uploads' and name like 'docs/%') with check (bucket_id = 'uploads' and name like 'docs/%');
