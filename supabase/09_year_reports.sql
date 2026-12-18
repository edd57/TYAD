-- TYAD v3.4: separate president signature (used with the stamp on the closing page of the general report).
-- Safe to re-run. Run in Supabase > SQL Editor.
alter table settings add column if not exists president_signature text;
