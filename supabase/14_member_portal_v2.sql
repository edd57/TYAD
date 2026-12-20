-- Member portal v2: members see the same tabs as the admin panel, read-only. Run AFTER 13. Safe to re-run.
-- Members never touch the tables directly (RLS refuses them); this function is their only door and it returns
-- safe columns only: no CIN (only an opaque hash used to count one person once), no phone, no address,
-- no donor identity, no ideas.

-- new switch "dashboard" (general statistics); on by default, the president can turn it off in Settings
update settings set member_access = member_access || '{"dashboard": true}'::jsonb
 where id = 1 and not (member_access ? 'dashboard');

create or replace function member_portal() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a jsonb; rep boolean; dash boolean; sec boolean; r jsonb := '{}';
begin
  if not exists (select 1 from profiles p join members m on m.id = p.member_id
                 where p.id = auth.uid() and p.active and p.role = 'member' and m.status = 'approved') then
    raise exception 'غير مصرح'; end if;
  select member_access into a from settings where id = 1;
  rep  := coalesce((a->>'reports')::boolean, false);
  dash := coalesce((a->>'dashboard')::boolean, false);
  r := jsonb_build_object('access', jsonb_build_object(
         'dashboard', dash, 'members', coalesce((a->>'members')::boolean, false),
         'activities', coalesce((a->>'activities')::boolean, false), 'donations', coalesce((a->>'donations')::boolean, false),
         'expenses', coalesce((a->>'expenses')::boolean, false), 'history', coalesce((a->>'history')::boolean, false),
         'reports', rep));

  -- members + their yearly payments (needed by the list and by the statistics)
  if dash or coalesce((a->>'members')::boolean, false) then
    r := r || jsonb_build_object(
      'members', (select coalesce(jsonb_agg(x), '[]') from
        (select id, full_name, title, board_position, photo_url, paid, paid_at, expires_at, join_date, created_at,
                coalesce(fee, 0) as fee, status,
                case when coalesce(trim(cin), '') = '' then null
                     else md5(upper(regexp_replace(cin, '\s', '', 'g'))) end as cin
         from members where status = 'approved' order by member_no nulls last, created_at) x),
      'payments', (select coalesce(jsonb_agg(x), '[]') from
        (select p.member_id, p.paid_at, p.expires_at, p.amount from membership_payments p
         join members m on m.id = p.member_id where m.status = 'approved') x));
  end if;

  if dash or coalesce((a->>'donations')::boolean, false) then
    r := r || jsonb_build_object('donations', (select coalesce(jsonb_agg(x), '[]') from
      (select id, donated_at, status, kind, amount, item, method, coalesce(display_name, 'فاعل خير') as name
       from donations where status = 'confirmed' order by donated_at desc) x));
  end if;

  sec := coalesce((a->>'expenses')::boolean, false);
  if dash or sec then
    r := r || jsonb_build_object('expenses', (select coalesce(jsonb_agg(x), '[]') from
      (select id, spent_at, amount,
              case when sec then purpose end as purpose,
              case when sec then spent_by end as spent_by,
              case when sec and rep then report_url end as report,
              case when sec and rep then receipt_url end as proof
       from expenses order by spent_at desc) x));
  end if;

  if dash or coalesce((a->>'activities')::boolean, false) then
    r := r || jsonb_build_object('activities', (select coalesce(jsonb_agg(x), '[]') from
      (select id, title, activity_date, created_at, location, description, photo_url,
              cardinality(photos) as n_photos, case when rep then report_url end as report
       from activities order by activity_date desc nulls last, created_at desc) x));
  end if;

  if coalesce((a->>'history')::boolean, false) then
    r := r || jsonb_build_object('history', (select coalesce(jsonb_agg(x), '[]') from
      (select created_at, user_name, action, entity,
              case when entity in ('members','activities','expenses') then summary end as summary
       from audit_log where entity in ('members','activities','expenses','donations')
       order by created_at desc limit 100) x));
  end if;
  return r;
end $$;
revoke all on function member_portal() from public, anon;
grant execute on function member_portal() to authenticated;
