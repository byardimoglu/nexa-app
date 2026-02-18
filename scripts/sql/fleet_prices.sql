-- Fleet (Corporate) price lists
-- Tables:
-- - fleet_prices: row-level prices per month/brand/category/vehicle

create extension if not exists pgcrypto;

create table if not exists public.fleet_prices (
  id uuid primary key default gen_random_uuid(),
  month text not null, -- YYYY-MM
  brand text not null,
  category text not null default 'ARACLAR', -- e.g. 'ELEKTRIKLI ARACLAR' | 'ARACLAR'
  vehicle_name text not null,
  model_year int null,
  fleet_price_try bigint null,
  cash_price_try bigint null,
  source text null,
  notes text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Basic validation for month format
alter table public.fleet_prices
  drop constraint if exists fleet_prices_month_format;

alter table public.fleet_prices
  add constraint fleet_prices_month_format
  check (month ~ '^\\d{4}-\\d{2}$');

-- Prevent duplicates within the same list
create unique index if not exists fleet_prices_unique
  on public.fleet_prices (month, brand, category, vehicle_name, coalesce(model_year, -1));

create index if not exists fleet_prices_month_idx on public.fleet_prices (month);
create index if not exists fleet_prices_brand_idx on public.fleet_prices (brand);

-- Simple updated_at trigger
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists fleet_prices_set_updated_at on public.fleet_prices;
create trigger fleet_prices_set_updated_at
before update on public.fleet_prices
for each row execute function public.set_updated_at();
