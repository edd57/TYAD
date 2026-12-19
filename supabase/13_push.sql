-- TYAD v3.13: Web Push notifications for staff (new membership request / idea / donation). Safe to re-run.
create extension if not exists pg_net with schema extensions;

-- ---- device subscriptions (one row per browser/phone) ----
create table if not exists push_subscriptions (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references profiles(id) on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth_key   text not null,
  user_agent text,
  created_at timestamptz default now()
);
alter table push_subscriptions enable row level security;   -- no policies on purpose: only the functions below + the edge function (service role) touch it

create or replace function save_push_sub(p_endpoint text, p_p256dh text, p_auth text, p_ua text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or coalesce(my_role(), 'member') = 'member' then raise exception 'not allowed'; end if;
  insert into push_subscriptions (user_id, endpoint, p256dh, auth_key, user_agent)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, p_ua)
  on conflict (endpoint) do update
    set user_id = auth.uid(), p256dh = excluded.p256dh, auth_key = excluded.auth_key, user_agent = excluded.user_agent;
end $$;

create or replace function remove_push_sub(p_endpoint text)
returns void language sql security definer set search_path = public as $$
  delete from push_subscriptions where endpoint = p_endpoint and user_id = auth.uid();
$$;

revoke all on function save_push_sub(text, text, text, text) from public, anon;
revoke all on function remove_push_sub(text) from public, anon;
grant execute on function save_push_sub(text, text, text, text) to authenticated;
grant execute on function remove_push_sub(text) to authenticated;

-- ---- where to call (edit the secret below, see README) ----
create table if not exists push_config (
  id       int primary key default 1 check (id = 1),
  url      text not null,
  anon_key text not null,
  secret   text not null
);
alter table push_config enable row level security;           -- no policies: readable only by the trigger function (security definer)

insert into push_config (id, url, anon_key, secret) values (
  1,
  'https://brtadarvfutpxyslvxhb.supabase.co',
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJydGFkYXJ2ZnV0cHh5c2x2eGhiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTcxNjY5ODIsImV4cCI6MjExMjc0Mjk4Mn0.BNvLB7cfn3Vgqsk9r24rAouJzzEMgzxkfpeS7A3GNdo',
  'CHANGE_ME'
) on conflict (id) do nothing;
-- then run once:  update push_config set secret = 'THE-SAME-VALUE-AS-PUSH_SECRET-IN-EDGE-FUNCTION-SECRETS' where id = 1;

-- ---- fire the edge function when something new needs staff attention ----
create or replace function notify_staff() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare c push_config%rowtype;
begin
  select * into c from push_config where id = 1;
  if c.secret is null or c.secret = 'CHANGE_ME' then return new; end if;
  if tg_table_name in ('members', 'donations') and new.status is distinct from 'pending' then return new; end if;
  perform net.http_post(
    url     := c.url || '/functions/v1/send-push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || c.anon_key, 'x-push-secret', c.secret),
    body    := jsonb_build_object('table', tg_table_name, 'record', to_jsonb(new))
  );
  return new;
exception when others then
  return new;   -- a notification problem must never block a visitor's submission
end $$;

drop trigger if exists push_members   on members;   create trigger push_members   after insert on members   for each row execute function notify_staff();
drop trigger if exists push_ideas     on ideas;     create trigger push_ideas     after insert on ideas     for each row execute function notify_staff();
drop trigger if exists push_donations on donations; create trigger push_donations after insert on donations for each row execute function notify_staff();
