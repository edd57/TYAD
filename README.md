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
assets/js/admin dashboard, members (+ new requests), donations, expenses, community, team, audit, settings
supabase/       01_base.sql .. 11_member_expiry.sql, functions/manage-users
vercel.json     clean URLs
```

## Setup (once)
1. **SQL Editor**: run `supabase/01_base.sql` (skip if already run), then `02_v3_upgrade.sql`, `03_donations_expenses.sql`, `04_docs_dates_phones.sql`, `05_numbers_reports.sql`, `06_ideas_read.sql` (adds `is_read` column for ideas), then `07_member_accounts.sql`, `08_renewals.sql`, `09_year_reports.sql` (adds the president's signature used in the general report), `10_date_only.sql`, and `11_member_expiry.sql` (adds `members.expires_at`, autofilled as paid date + 1 year). Run `17_archive.sql` after `16_programs.sql` (documents archive, optional Massar ID). Then run `14_member_portal_v2.sql` (member accounts get a read-only copy of the admin panel; adds the "الإحصائيات العامة" switch under Settings → what members can see).
2. **Disable public sign-ups** (important): Authentication → Sign In / Providers → turn OFF "Allow new users to sign up".
3. **Edge Function**: Edge Functions → Deploy a new function → name `manage-users` → paste `supabase/functions/manage-users/index.ts` → Deploy.
4. Make yourself president (SQL):
   `update profiles set role='president', active=true, full_name='اوشفيل عبدالاله' where email='YOUR-EMAIL';`
5. `assets/js/config.js` already holds your project URL + anon key.
6. Deploy the whole folder on Vercel or Netlify.

## Staff push notifications (optional)
1. Generate keys once: `npx web-push generate-vapid-keys`. Put the **public** key in `assets/js/config.js` (`VAPID_PUBLIC_KEY`).
2. Edge Functions → Secrets: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (e.g. `mailto:you@example.com`) and `PUSH_SECRET` (any long random string).
3. Edge Functions → deploy a new function named `send-push` with `supabase/functions/send-push/index.ts`.
4. SQL Editor: run `supabase/13_push.sql`, then `update push_config set secret = 'SAME-VALUE-AS-PUSH_SECRET' where id = 1;`
5. Deploy the site, open `/admin`, press the bell button on every device that should be notified. On iPhone: add the site to the Home Screen first and open it from the icon.

## Douar register (private)
After `20_census.sql`, run `21_register_students.sql`, then redeploy. Do not re-run `20_census.sql` afterwards.
Run `supabase/20_census.sql` after `19_security_fixes.sql`, then redeploy. The tab is visible to the president and Admin accounts only; others need the census permission ticked under Accounts.
Before recording health data, check CNDP authorization (law 09-08).

## Sectors (الأحياء)
Run `supabase/22_census_sectors.sql` after `21_register_students.sql`, then redeploy. In the register, the «الأحياء» button adds sectors and draws their outlines.
