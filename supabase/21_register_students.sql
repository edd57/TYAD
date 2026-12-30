-- Run AFTER 20_census.sql. Safe to re-run. No consent fields; students come from the register.
begin;
alter table census_people add column if not exists birth_exact boolean, add column if not exists grade text, add column if not exists school text;
drop trigger if exists census_health_guard on census_people;
drop function if exists census_health_guard();

create or replace function census_track() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into census_log (user_id, action, household_id)
  values (auth.uid(), tg_op, case when tg_op = 'DELETE' then old.id else new.id end);
  return null;
end $$;
alter table census_households drop column if exists consent, drop column if exists health_consent;

alter table students add column if not exists person_id uuid unique references census_people on delete set null,
  add column if not exists active boolean not null default true;

-- copies only name, grade, school, phone and area to the programme; never health or income
create or replace function census_student_sync() returns trigger
language plpgsql security definer set search_path = public as $$
declare hh census_households; sid uuid; nm text;
begin
  if tg_op = 'DELETE' or new.schooling is distinct from 'يدرس' then
    sid := case when tg_op = 'DELETE' then old.id else new.id end;
    delete from students s where s.person_id = sid and not exists (select 1 from book_loans l where l.student_id = s.id);
    update students set active = false where person_id = sid;
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  select * into hh from census_households where id = new.household_id;
  nm := coalesce(nullif(btrim(new.full_name), ''), 'تلميذ من عائلة ' || hh.family_name);
  -- adopt an old manual record (keeps its loans and Massar number) only if the name matches exactly one
  if not exists (select 1 from students where person_id = new.id)
     and (select count(*) from students where person_id is null and btrim(full_name) = nm) = 1 then
    update students set person_id = new.id where person_id is null and btrim(full_name) = nm;
  end if;
  insert into students (person_id, full_name, grade, school, phone, address)
  values (new.id, nm, coalesce(new.grade, 'غير محدد'), new.school, hh.phone, hh.area)
  on conflict (person_id) do update set full_name = excluded.full_name, active = true,
    grade = case when new.grade is null then students.grade else excluded.grade end,
    school = coalesce(excluded.school, students.school), phone = coalesce(excluded.phone, students.phone),
    address = coalesce(excluded.address, students.address);
  return new;
end $$;
drop trigger if exists census_student_sync on census_people;
create trigger census_student_sync after insert or update on census_people for each row execute function census_student_sync();
drop trigger if exists census_student_remove on census_people;
create trigger census_student_remove before delete on census_people for each row execute function census_student_sync();

-- people now keep their id between edits, so their student record and loans stay attached
create or replace function census_save(h jsonb, people jsonb) returns uuid
language plpgsql security invoker set search_path = public as $$
declare hid uuid := nullif(h->>'id','')::uuid; r census_households;
begin
  if not can_census() then raise exception 'ليست لديك صلاحية'; end if;
  r := jsonb_populate_record(null::census_households, h);
  if (select count(*) from jsonb_array_elements(people) x where x->>'relation' = 'رب الأسرة') <> 1 then raise exception 'حدد رب أسرة واحداً'; end if;
  if exists (select 1 from jsonb_array_elements(people) x where coalesce(x->>'sex','') not in ('m','f')) then raise exception 'حدد جنس كل فرد'; end if;
  if hid is null then
    insert into census_households (family_name, head_name, phone, area, lat, lng, income, needs, notes, visit_date)
    values (r.family_name, r.head_name, r.phone, r.area, r.lat, r.lng, r.income, coalesce(r.needs,'{}'), r.notes, r.visit_date)
    returning id into hid;
  else
    update census_households set family_name = r.family_name, head_name = r.head_name, phone = r.phone, area = r.area,
      lat = r.lat, lng = r.lng, income = r.income, needs = coalesce(r.needs,'{}'), notes = r.notes, visit_date = r.visit_date
    where id = hid and updated_at = r.updated_at;
    if not found then raise exception 'تم تعديل هذه الأسرة من جهاز آخر. أغلق النافذة وافتحها من جديد'; end if;
    delete from census_people where household_id = hid and id not in
      (select (x->>'id')::uuid from jsonb_array_elements(people) x where x->>'id' is not null);
  end if;
  insert into census_people as c (id, household_id, full_name, sex, birth_year, birth_exact, relation, schooling, grade, school, orphan, widow, chronic, needs_medicine, disability, health_note)
  select coalesce(p.id, gen_random_uuid()), hid, p.full_name, p.sex, p.birth_year, p.birth_exact, p.relation, p.schooling, p.grade, p.school,
    coalesce(p.orphan,false), coalesce(p.widow,false), coalesce(p.chronic,false), coalesce(p.needs_medicine,false), coalesce(p.disability,false), p.health_note
  from jsonb_populate_recordset(null::census_people, people) p
  on conflict (id) do update set full_name = excluded.full_name, sex = excluded.sex, birth_year = excluded.birth_year, birth_exact = excluded.birth_exact,
    relation = excluded.relation, schooling = excluded.schooling, grade = excluded.grade, school = excluded.school, orphan = excluded.orphan, widow = excluded.widow,
    chronic = excluded.chronic, needs_medicine = excluded.needs_medicine, disability = excluded.disability, health_note = excluded.health_note
  where c.household_id = hid;
  return hid;
end $$;

-- bring in students already in the register
update census_people set schooling = schooling where schooling = 'يدرس';
commit;

-- Optional, after checking the list: permanently remove old manual students that never borrowed a book.
delete from students s where person_id is null and not exists (select 1 from book_loans l where l.student_id = s.id);
