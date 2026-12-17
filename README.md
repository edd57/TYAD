# TYAD – جمعية شباب تسيرة للتنمية

Static multi-page site (no build step) + Supabase (database, auth, storage, one edge function).

```
index.html      home (intro, board, activities, latest donations, 3 big actions)
register.html   membership form            /register
ideas.html      ideas & opinions box       /ideas
donate.html     donation fund              /donate
login.html      staff sign-in              /login   → redirects to /admin
admin.html      admin panel                /admin
assets/js/      config.js, supabase.js, ui.js, site.js + one module per page
assets/js/admin one module per admin tab (members, requests, donations, team, audit…)
supabase/       01_base.sql, 02_v3_upgrade.sql, functions/manage-users
netlify.toml    clean URLs
```

## Setup (once)
1. **SQL Editor**: run `supabase/01_base.sql` (skip if already run), then `supabase/02_v3_upgrade.sql`, then `03_donations_expenses.sql`, then `04_docs_dates_phones.sql`, then `05_numbers_reports.sql` (member numbers after payment, donation/expense/activity PDFs).
2. **Disable public sign-ups** (important): Authentication → Sign In / Providers → turn OFF "Allow new users to sign up".
   Then Authentication → Users: delete any account you don't recognise.
3. **Edge Function**: Edge Functions → Deploy a new function → name `manage-users` → paste `supabase/functions/manage-users/index.ts` → Deploy.
   (It uses the service-role key internally; it never appears in the frontend.)
4. Make yourself president (SQL):
   `update profiles set role='president', active=true, full_name='اوشفيل عبدالاله' where email='YOUR-EMAIL';`
5. `assets/js/config.js` already holds your project URL + anon key.
6. Deploy the whole folder on Netlify (drag & drop).

## Accounts & permissions
President → "الحسابات والصلاحيات": create accounts, choose role, tick exactly which actions each person may do
(approve requests, mark payments, manage donations, see the audit log…), deactivate, reset password, delete.
Enforced in the database (RLS + triggers), not only in the UI.

## Audit log
Every insert/update/delete on members, donations, ideas, activities, settings and accounts is recorded by
database triggers with the user's name — it cannot be skipped from the browser.
