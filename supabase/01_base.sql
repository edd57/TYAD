-- TYAD – Supabase schema. Run in Supabase > SQL Editor.
create table if not exists settings (
  id int primary key default 1 check (id = 1),
  name text default 'جمعية شباب تسيرة للتنمية',
  address text default 'دوار تسيرة، جماعة كماسة',
  president text, treasurer text,
  fee numeric default 50,
  rib_enabled boolean default false,
  bank text, account_holder text, rib text
);
insert into settings (id) values (1) on conflict do nothing;

create table if not exists members (
  id uuid primary key default gen_random_uuid(),
  member_no serial,
  full_name text not null, cin text not null, phone text not null,
  birth_info text, job text, address text,
  title text default 'منخرط',            -- منخرط / عضو المكتب المسير / عضو نشيط / عضو شرفي
  join_date date default current_date,
  fee numeric default 50,
  paid boolean default false,
  status text default 'pending' check (status in ('pending','approved','rejected')),
  pay_method text default 'cash',
  photo_url text, receipt_url text,
  created_at timestamptz default now()
);

-- Roles: president (super user) | treasurer | secretary | viewer
create table if not exists profiles (
  id uuid primary key references auth.users on delete cascade,
  full_name text, email text,
  role text not null default 'viewer' check (role in ('president','treasurer','secretary','viewer'))
);

create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, email, full_name, role)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name',''), 'viewer');
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();

create or replace function my_role() returns text
language sql stable security definer set search_path = public as
$$ select role from profiles where id = auth.uid() $$;

alter table settings enable row level security;
alter table members  enable row level security;
alter table profiles enable row level security;

-- settings
create policy "public read settings" on settings for select using (true);
create policy "president edits settings" on settings for update using (my_role() = 'president');
-- members
create policy "anyone can apply" on members for insert to anon, authenticated
  with check (status = 'pending' and paid = false);
create policy "staff read members" on members for select to authenticated using (my_role() is not null);
create policy "staff add members" on members for insert to authenticated
  with check (my_role() in ('president','treasurer','secretary'));
create policy "staff edit members" on members for update to authenticated
  using (my_role() in ('president','treasurer','secretary'));
create policy "president/secretary delete" on members for delete to authenticated
  using (my_role() in ('president','secretary'));
-- profiles
create policy "read own or all if president" on profiles for select to authenticated
  using (id = auth.uid() or my_role() = 'president');
create policy "president manages roles" on profiles for update to authenticated
  using (my_role() = 'president');
create policy "president removes accounts" on profiles for delete to authenticated
  using (my_role() = 'president' and id <> auth.uid());

-- Storage for photos & transfer receipts
insert into storage.buckets (id, name, public) values ('uploads','uploads',true) on conflict do nothing;
create policy "anyone uploads" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'uploads');
create policy "public read uploads" on storage.objects for select using (bucket_id = 'uploads');

-- AFTER creating your first account (Authentication > Users > Add user), make it the president:
-- update profiles set role = 'president', full_name = 'اسم الرئيس' where email = 'president@example.com';

-- ===== v2 additions (run after the first part) =====
alter table settings add column if not exists about_text text default 'جمعية شباب تسيرة للتنمية (TYAD) هي إطار جمعوي شبابي جاد يهدف إلى النهوض بالتنمية المحلية بدوار تسيرة، عبر مبادرات رياضية، ثقافية، تربوية، اجتماعية وبيئية تخدم الساكنة وتفتح آفاقاً جديدة للشباب.';
alter table settings add column if not exists board_members text default E'الرئيس: اوشفيل عبدالاله\nأمين المال: بل العسري عبد الكريم';
alter table settings add column if not exists whatsapp_group text;
alter table settings add column if not exists facebook_page text;
alter table settings add column if not exists logo text;
alter table settings add column if not exists stamp text;
alter table settings add column if not exists signature text;
update settings set president='اوشفيل عبدالاله', treasurer='بل العسري عبد الكريم', address='دوار تسيرة، جماعة كماسة، إقليم شيشاوة' where id=1 and president is null;

create table if not exists activities (
  id uuid primary key default gen_random_uuid(),
  title text not null, description text, photo_url text, created_at timestamptz default now());
create table if not exists ideas (
  id uuid primary key default gen_random_uuid(),
  name text, phone text, text text not null, created_at timestamptz default now());
alter table activities enable row level security;
alter table ideas enable row level security;
create policy "public read activities" on activities for select using (true);
create policy "staff write activities" on activities for all to authenticated
  using (my_role() in ('president','secretary')) with check (my_role() in ('president','secretary'));
create policy "anyone sends idea" on ideas for insert to anon, authenticated with check (true);
create policy "staff read ideas" on ideas for select to authenticated using (my_role() is not null);
create policy "staff delete ideas" on ideas for delete to authenticated using (my_role() in ('president','secretary'));
