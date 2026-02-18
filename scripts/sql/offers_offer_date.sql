-- Add offer_date to offers for accurate historical reporting.
-- Run in Supabase SQL Editor.

alter table if exists public.offers
  add column if not exists offer_date date;

-- Backfill from created_at if missing.
update public.offers
set offer_date = (created_at at time zone 'Europe/Istanbul')::date
where offer_date is null
  and created_at is not null;

create index if not exists offers_offer_date_idx
  on public.offers (offer_date);
