-- Run AFTER 18_security_now.sql. Safe to re-run.

-- 1) Visitors could back-date created_at and slip past the rate limits.
create or replace function force_public_created_at() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not is_active_staff() then new.created_at := now(); end if;
  return new;
end $$;
revoke all on function force_public_created_at() from public, anon, authenticated;
-- "yx" runs just before yy_public_form_guard
drop trigger if exists yx_public_time on members;
create trigger yx_public_time before insert on members   for each row execute function force_public_created_at();
drop trigger if exists yx_public_time on donations;
create trigger yx_public_time before insert on donations for each row execute function force_public_created_at();
drop trigger if exists yx_public_time on ideas;
create trigger yx_public_time before insert on ideas     for each row execute function force_public_created_at();

-- 2) president and site_admin have the same permissions.
--    Removes the president-only rule in case an earlier version of this file was run.
drop trigger if exists protect_president_trg on profiles;
drop function if exists protect_president();