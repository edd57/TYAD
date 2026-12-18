-- TYAD v3.5: donations.donated_at and expenses.spent_at become plain DATE (no time).
-- Recreates public_donations, which depends on donated_at. Safe to re-run.
begin;

-- 1. the view depends on donations.donated_at
drop view if exists public_donations;

-- 2. convert to date-only (skips a column that is already a date)
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema='public' and table_name='donations'
             and column_name='donated_at' and data_type='timestamp with time zone') then
    alter table donations alter column donated_at drop default;
    alter table donations alter column donated_at type date using (donated_at at time zone 'Africa/Casablanca')::date;
    alter table donations alter column donated_at set default (now() at time zone 'Africa/Casablanca')::date;
  end if;

  if exists (select 1 from information_schema.columns where table_schema='public' and table_name='expenses'
             and column_name='spent_at' and data_type='timestamp with time zone') then
    alter table expenses alter column spent_at drop default;
    alter table expenses alter column spent_at type date using (spent_at at time zone 'Africa/Casablanca')::date;
    alter table expenses alter column spent_at set default (now() at time zone 'Africa/Casablanca')::date;
  end if;
end $$;

-- 3. recreate the view exactly as before, and its permissions
create view public_donations as
  select id, amount, display_name, message, created_at, donated_at, kind, item from donations
  where status = 'confirmed' and coalesce((select show_donations from settings where id = 1), false);
grant select on public_donations to anon, authenticated;

commit;