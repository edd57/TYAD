-- TYAD: sectors (الأحياء) for the douar register. Run AFTER 21_register_students.sql. Safe to re-run.
-- The sector name stays in census_households.area; this table is the official list plus map outlines.
begin;

create table if not exists census_sectors (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (name = btrim(name) and name <> ''),
  outline jsonb not null default '[]' check (jsonb_typeof(outline) = 'array')   -- [[lat,lng], ...]
);
alter table census_sectors enable row level security;
drop policy if exists census_s on census_sectors;
create policy census_s on census_sectors for all to authenticated using (can_census()) with check (can_census());
revoke all on census_sectors from anon, authenticated;
grant select, insert, update, delete on census_sectors to authenticated;

-- renaming a sector renames it in its households; deleting it leaves them without a sector
create or replace function census_sector_follow() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    update census_households set area = null where area = old.name;
    return old;
  end if;
  if new.name is distinct from old.name then
    update census_households set area = new.name where area = old.name;
  end if;
  return new;
end $$;
drop trigger if exists census_sector_follow on census_sectors;
create trigger census_sector_follow after update or delete on census_sectors
  for each row execute function census_sector_follow();

-- a household that changes sector updates the address copied to its students
create or replace function census_area_sync() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update students set address = new.area
   where person_id in (select id from census_people where household_id = new.id);
  return null;
end $$;
drop trigger if exists census_area_sync on census_households;
create trigger census_area_sync after update of area on census_households
  for each row when (old.area is distinct from new.area) execute function census_area_sync();

commit;
