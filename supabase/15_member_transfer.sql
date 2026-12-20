-- Registration: a third payment option, "I transferred the money to one of the association members".
-- Run AFTER 14. Safe to re-run. members.pay_method then also takes the value 'member'.
alter table members add column if not exists transfer_to text;        -- who received the money
alter table members add column if not exists transfer_how text;       -- how it was sent (bank app, wire agency, other)
alter table members add column if not exists transfer_date date;      -- when it was sent
alter table members add column if not exists transfer_details text;   -- free notes (reference number, amount, …)
-- the proof of transfer is stored in the existing members.receipt_url column
