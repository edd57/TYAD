-- TYAD v3.6: each member gets an explicit membership expiry date (members.expires_at).
-- Autofilled as paid_at + 1 year; staff with members.edit can override it. Run AFTER 10. Safe to re-run.
alter table members add column if not exists expires_at date;

-- backfill current members without flooding the audit log
alter table members disable trigger user;
update members set expires_at = (paid_at + interval '1 year')::date
  where paid and paid_at is not null and expires_at is null;
alter table members enable trigger user;

create or replace function set_member_expiry() returns trigger
language plpgsql as $$
begin
  if not new.paid or new.paid_at is null then
    new.expires_at := null;                                   -- not paid: no membership period
  elsif new.expires_at is null
     or (tg_op = 'UPDATE' and new.paid_at is distinct from old.paid_at and new.expires_at is not distinct from old.expires_at) then
    new.expires_at := (new.paid_at + interval '1 year')::date; -- new/changed payment date: autofill
  end if;
  return new;
end $$;

-- "zy" so it runs after set_paid_at_trg (which fills paid_at) and before zz_track_payment
drop trigger if exists zy_member_expiry on members;
create trigger zy_member_expiry before insert or update on members for each row execute function set_member_expiry();
