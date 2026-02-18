-- Add approved_date to offers for accurate "approved" reporting.
-- Run in Supabase SQL Editor.

alter table if exists public.offers
  add column if not exists approved_date date;

-- Backfill for already-approved offers (best-effort):
-- 1) if offer_date column exists, use it
-- 2) else fall back to created_at (Istanbul date)
do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'offers'
      and column_name = 'offer_date'
  ) then
    update public.offers
    set approved_date = coalesce(offer_date, (created_at at time zone 'Europe/Istanbul')::date)
    where status = 'approved'
      and approved_date is null;
  else
    update public.offers
    set approved_date = (created_at at time zone 'Europe/Istanbul')::date
    where status = 'approved'
      and approved_date is null;
  end if;
end $$;

create index if not exists offers_approved_date_idx
  on public.offers (approved_date);
