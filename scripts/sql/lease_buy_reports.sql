-- Nexa App: Kiralama / Satın Alma raporları
-- Run this in Supabase SQL Editor.

create table if not exists public.lease_buy_reports (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  report_no text not null,
  vehicle_id uuid null,
  vehicle_count integer not null default 1,
  vehicle_label text null,
  inputs jsonb not null,
  results jsonb not null
);

create index if not exists lease_buy_reports_created_at_idx on public.lease_buy_reports (created_at desc);
create index if not exists lease_buy_reports_report_no_idx on public.lease_buy_reports (report_no);

-- Optional: enable RLS and add policies as needed for your environment.
-- alter table public.lease_buy_reports enable row level security;
