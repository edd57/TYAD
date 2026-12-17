-- Yearly membership: one row per payment, valid for one year. Run AFTER 07. Safe to re-run.
create table if not exists membership_payments (
  id bigint generated always as identity primary key,
  member_id uuid not null references members(id) on delete cascade deferrable initially deferred,
  paid_at date not null,
  expires_at date generated always as ((paid_at + interval '1 year')::date) stored,
  amount numeric not null default 0,
  unique (member_id, paid_at));
alter table membership_payments enable row level security;
drop policy if exists pay_read on membership_payments;
create policy pay_read on membership_payments for select to authenticated using (has_perm('members.view'));
grant select on membership_payments to authenticated;
grant all on membership_payments to service_role;
alter table members add column if not exists fees_total numeric not null default 0;

-- backfill today's payments without flooding the audit log
alter table members disable trigger user;
insert into membership_payments (member_id, paid_at, amount)
  select id, paid_at, coalesce(fee,0) from members where paid and paid_at is not null on conflict do nothing;
update members m set fees_total = coalesce((select sum(amount) from membership_payments p where p.member_id=m.id),0);
alter table members enable trigger user;

create or replace function track_payment() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and old.paid and old.paid_at is not null then
    if not new.paid then            -- marked unpaid: undo the current season only
      delete from membership_payments where member_id=new.id and paid_at=old.paid_at and expires_at > current_date;
    elsif abs(new.paid_at - old.paid_at) < 180 then   -- date correction, not a renewal
      update membership_payments set paid_at=new.paid_at, amount=coalesce(new.fee,0)
       where member_id=new.id and paid_at=old.paid_at;
    end if;
  end if;
  if new.paid then
    insert into membership_payments (member_id, paid_at, amount) values (new.id, new.paid_at, coalesce(new.fee,0))
    on conflict (member_id, paid_at) do update set amount = excluded.amount;
  end if;
  new.fees_total := coalesce((select sum(amount) from membership_payments where member_id=new.id),0);
  return new;
end $$;
-- "zz" so it runs after the permission guard and set_paid_at
drop trigger if exists zz_track_payment on members;
create trigger zz_track_payment before insert or update on members for each row execute function track_payment();
