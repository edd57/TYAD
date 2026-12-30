-- TYAD: douar census (إحصاء الدوار). Run AFTER 19_security_fixes.sql. Safe to re-run.
-- Private data. Access: active president / site_admin, plus accounts explicitly
-- given the 'census.manage' permission. Visitors and member accounts: nothing.
-- Not written to audit_log on purpose (that log stores values and has a wider audience).

create or replace function can_census() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select active and role <> 'member'
                     and (role in ('president','site_admin') or 'census.manage' = any(permissions))
                   from profiles where id = auth.uid()), false) $$;
revoke all on function can_census() from public, anon;
grant execute on function can_census() to authenticated;

create table if not exists census_households (
  id uuid primary key default gen_random_uuid(),
  family_name text not null check (btrim(family_name) <> ''),
  head_name text,
  phone text,
  area text,
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  consent boolean not null default false check (consent),   -- family agreed to be recorded
  health_consent boolean not null default false,            -- separate agreement for health data
  income text check (income in ('none','low','medium','good')),
  needs text[] not null default '{}',
  notes text,
  visit_date date default current_date,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);

create table if not exists census_people (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references census_households on delete cascade,
  full_name text,
  sex text check (sex in ('m','f')),
  birth_year int check (birth_year between 1900 and 2100),
  relation text,
  schooling text,
  orphan boolean not null default false,
  widow boolean not null default false,
  chronic boolean not null default false,
  needs_medicine boolean not null default false,
  disability boolean not null default false,
  health_note text
);
create index if not exists census_people_household on census_people (household_id);

-- who changed which record and when (no personal values)
create table if not exists census_log (
  id bigint generated always as identity primary key,
  user_id uuid, action text, household_id uuid, at timestamptz not null default now()
);

create or replace function census_stamp() returns trigger
language plpgsql set search_path = public as $$
begin new.updated_at := clock_timestamp(); new.updated_by := auth.uid(); return new; end $$;
drop trigger if exists census_stamp on census_households;
create trigger census_stamp before insert or update on census_households
  for each row execute function census_stamp();

create or replace function census_track() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into census_log (user_id, action, household_id)
  values (auth.uid(), tg_op, case when tg_op = 'DELETE' then old.id else new.id end);
  if tg_op = 'UPDATE' and not new.health_consent then
    update census_people set chronic = false, needs_medicine = false, disability = false, health_note = null
     where household_id = new.id;
  end if;
  return null;
end $$;
drop trigger if exists census_track on census_households;
create trigger census_track after insert or update or delete on census_households
  for each row execute function census_track();

-- no health data without the family's agreement
create or replace function census_health_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if not exists (select 1 from census_households where id = new.household_id and health_consent) then
    new.chronic := false; new.needs_medicine := false; new.disability := false; new.health_note := null;
  end if;
  return new;
end $$;
drop trigger if exists census_health_guard on census_people;
create trigger census_health_guard before insert or update on census_people
  for each row execute function census_health_guard();

alter table census_households enable row level security;
alter table census_people     enable row level security;
alter table census_log        enable row level security;

drop policy if exists census_h on census_households;
create policy census_h on census_households for all to authenticated using (can_census()) with check (can_census());
drop policy if exists census_p on census_people;
create policy census_p on census_people for all to authenticated using (can_census()) with check (can_census());
drop policy if exists census_l on census_log;
create policy census_l on census_log for select to authenticated using (can_census());

revoke all on census_households, census_people, census_log from anon, authenticated;
grant select, insert, update, delete on census_households, census_people to authenticated;
grant select on census_log to authenticated;

-- Saves a household and its people in one transaction. Runs with the caller's rights (RLS applies).
create or replace function census_save(h jsonb, people jsonb) returns uuid
language plpgsql security invoker set search_path = public as $$
declare hid uuid := nullif(h->>'id','')::uuid; r census_households;
begin
  if not can_census() then raise exception 'ليست لديك صلاحية الإحصاء'; end if;
  r := jsonb_populate_record(null::census_households, h);
  if not coalesce(r.consent, false) then raise exception 'لا يمكن الحفظ دون موافقة الأسرة'; end if;
  if hid is null then
    insert into census_households (family_name, head_name, phone, area, lat, lng, consent, health_consent, income, needs, notes, visit_date)
    values (r.family_name, r.head_name, r.phone, r.area, r.lat, r.lng, r.consent, coalesce(r.health_consent,false), r.income, coalesce(r.needs,'{}'), r.notes, r.visit_date)
    returning id into hid;
  else
    update census_households set family_name = r.family_name, head_name = r.head_name, phone = r.phone, area = r.area,
      lat = r.lat, lng = r.lng, consent = r.consent, health_consent = coalesce(r.health_consent,false),
      income = r.income, needs = coalesce(r.needs,'{}'), notes = r.notes, visit_date = r.visit_date
    where id = hid and updated_at = r.updated_at;
    if not found then raise exception 'تم تعديل هذه الأسرة من جهاز آخر. أغلق النافذة وافتحها من جديد'; end if;
    delete from census_people where household_id = hid;
  end if;
  insert into census_people (household_id, full_name, sex, birth_year, relation, schooling, orphan, widow, chronic, needs_medicine, disability, health_note)
  select hid, p.full_name, p.sex, p.birth_year, p.relation, p.schooling, coalesce(p.orphan,false), coalesce(p.widow,false),
         coalesce(p.chronic,false), coalesce(p.needs_medicine,false), coalesce(p.disability,false), p.health_note
  from jsonb_populate_recordset(null::census_people, coalesce(people,'[]')) p;
  return hid;
end $$;
revoke all on function census_save(jsonb, jsonb) from public, anon;
grant execute on function census_save(jsonb, jsonb) to authenticated;
