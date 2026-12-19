-- donations: "note" (private) -> "details" (shown publicly and in admin). Safe to re-run.
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema='public' and table_name='donations' and column_name='note')
     and not exists (select 1 from information_schema.columns where table_schema='public' and table_name='donations' and column_name='details') then
    alter table donations rename column note to details;
  end if;
end $$;
alter table donations add column if not exists details text;

-- expose it on the public site
drop view if exists public_donations;
create view public_donations as
  select id, amount, display_name, message, details, created_at, donated_at, kind, item from donations
  where status = 'confirmed' and coalesce((select show_donations from settings where id = 1), false);
grant select on public_donations to anon, authenticated;