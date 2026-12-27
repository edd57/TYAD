-- TYAD: programs (students, "عندي كتابك" book loans). Safe to re-run.
create table if not exists students (
  id uuid primary key default gen_random_uuid(),
  massar_id text not null unique,
  full_name text not null,
  birth_date date, grade text not null, school text,
  phone text, email text, address text, pickup_point text,
  created_at timestamptz default now());

create table if not exists books (
  id uuid primary key default gen_random_uuid(),
  title text not null, subject text not null, grade text not null, cover_url text,
  copies int not null default 1 check (copies >= 0),
  fee numeric not null default 0 check (fee >= 0),
  created_at timestamptz default now());

create table if not exists book_loans (
  id uuid primary key default gen_random_uuid(),
  receipt_no bigint generated always as identity unique,
  student_id uuid not null references students(id) on delete restrict,
  school_year text not null,
  loaned_at date not null default current_date,
  due_at date not null,
  paid boolean not null default false,
  note text,
  created_by uuid default auth.uid());

create table if not exists book_loan_items (
  id uuid primary key default gen_random_uuid(),
  loan_id uuid not null references book_loans(id) on delete cascade,
  book_id uuid not null references books(id) on delete restrict,
  qty int not null check (qty > 0),
  fee numeric not null,            -- fee per copy at the time of the loan
  returned_qty int not null default 0,
  returned_at date,
  check (returned_qty between 0 and qty));

create or replace view book_stock with (security_invoker = true) as
  select b.*, b.copies - coalesce((select sum(i.qty - i.returned_qty) from book_loan_items i where i.book_id = b.id), 0)::int as available
  from books b;

-- copies can never go below what is currently lent out
create or replace function guard_book_copies() returns trigger language plpgsql as $$
begin
  if new.copies < (select coalesce(sum(qty - returned_qty), 0) from book_loan_items where book_id = new.id) then
    raise exception 'عدد النسخ أقل من النسخ المعارة حالياً'; end if;
  return new;
end $$;
drop trigger if exists guard_book_copies_trg on books;
create trigger guard_book_copies_trg before update on books for each row execute function guard_book_copies();

-- one transaction: checks stock (with row locks) so two people can't lend the same last copy
create or replace function create_book_loan(p_student uuid, p_year text, p_loaned date, p_due date, p_paid boolean, p_note text, p_items jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_loan uuid; it record; b books; v_out int;
begin
  if not has_perm('operations.manage') then raise exception 'ليست لديك صلاحية'; end if;
  if coalesce(jsonb_array_length(p_items), 0) = 0 then raise exception 'اختر كتاباً واحداً على الأقل'; end if;
  insert into book_loans (student_id, school_year, loaned_at, due_at, paid, note)
    values (p_student, p_year, p_loaned, p_due, p_paid, p_note) returning id into v_loan;
  for it in select (x->>'book_id')::uuid as book_id, sum((x->>'qty')::int)::int as qty
            from jsonb_array_elements(p_items) x group by 1 order by 1 loop
    select * into b from books where id = it.book_id for update;
    if not found then raise exception 'كتاب غير موجود'; end if;
    select coalesce(sum(qty - returned_qty), 0) into v_out from book_loan_items where book_id = b.id;
    if it.qty > b.copies - v_out then raise exception 'النسخ المتوفرة من "%" غير كافية', b.title; end if;
    insert into book_loan_items (loan_id, book_id, qty, fee) values (v_loan, b.id, it.qty, b.fee);
  end loop;
  return v_loan;
end $$;

-- students are minors: only holders of operations.manage can see or change anything
do $$ declare t text; begin
  foreach t in array array['students','books','book_loans','book_loan_items'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists ops_all on %I', t);
    execute format('create policy ops_all on %I for all to authenticated using (has_perm(''operations.manage'')) with check (has_perm(''operations.manage''))', t);
    execute format('revoke all on %I from anon, authenticated', t);
    execute format('grant all on %I to service_role', t);
  end loop;
end $$;
grant select, insert, update, delete on students, books to authenticated;
grant select, delete on book_loans, book_loan_items to authenticated;
grant update (paid, due_at, note) on book_loans to authenticated;
grant update (returned_qty, returned_at) on book_loan_items to authenticated;
revoke all on book_stock from anon;
grant select on book_stock to authenticated, service_role;
revoke execute on function create_book_loan(uuid,text,date,date,boolean,text,jsonb) from public, anon;
grant execute on function create_book_loan(uuid,text,date,date,boolean,text,jsonb) to authenticated;

-- only books go to the audit log, so student names never appear in history pages
drop trigger if exists audit_books on books;
create trigger audit_books after insert or update or delete on books for each row execute function log_change();

update profiles set permissions = array_append(permissions, 'operations.manage')
  where role in ('president','site_admin') and not ('operations.manage' = any(permissions));
