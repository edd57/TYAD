-- TYAD v3.4: mark ideas as read / unread. Safe to re-run.
alter table ideas add column if not exists is_read boolean not null default false;

drop policy if exists ideas_update on ideas;
create policy ideas_update on ideas for update to authenticated
  using (has_perm('community.manage')) with check (has_perm('community.manage'));
