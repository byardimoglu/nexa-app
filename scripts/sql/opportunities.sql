-- Nexa App: Opportunities (Fırsatlar)
-- Run this in Supabase SQL Editor.

-- Needed for gen_random_uuid()
create extension if not exists pgcrypto;

create table if not exists public.opportunities (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),

  -- The date the price list/deal is recorded for (shown in UI)
  deal_date date not null default current_date,

  vehicle_id uuid not null references public.vehicles(id) on delete restrict,
  dealer_id uuid null references public.dealers(id) on delete set null,

  -- Optional model year selected in UI (e.g. 2020-2100)
  model_year int null,

  min_vehicle_count int not null default 1,

  -- Prices are stored as integer TRY (no kuruş)
  special_price bigint not null,
  dealer_price bigint not null,
  list_price bigint null,

  note text null,

  constraint opportunities_min_vehicle_count_check check (min_vehicle_count >= 1),
  constraint opportunities_special_price_check check (special_price >= 0),
  constraint opportunities_dealer_price_check check (dealer_price >= 0),
  constraint opportunities_list_price_check check (list_price is null or list_price >= 0)
);

-- Add column for existing installations (idempotent)
alter table public.opportunities
  add column if not exists model_year int null;

create index if not exists opportunities_deal_date_idx on public.opportunities (deal_date desc);
create index if not exists opportunities_vehicle_id_idx on public.opportunities (vehicle_id);
create index if not exists opportunities_dealer_id_idx on public.opportunities (dealer_id);
