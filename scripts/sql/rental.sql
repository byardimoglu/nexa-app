-- Kiralama (rental) module
-- Purpose: Mirror the purchase flow (price_researches -> offers) for leasing,
-- but without any consultancy/commission fields. The fee is collected from the
-- leasing company, never from the customer, and is never printed on the offer.
--
-- Shape: one draft/offer belongs to ONE customer and holds MANY rows. Each row
-- is an independent leasing option — its own company, vehicle, condition, term,
-- annual km, count and monthly rent — so several firms can quote several
-- different cars side by side and the advantageous row is picked by hand.
--
-- Run this in the Supabase SQL Editor. Already ran an older version? Run
-- scripts/sql/rental_v2_per_row_vehicle.sql instead.

-- ---------------------------------------------------------------------------
-- Rental drafts (Kiralama Taslakları)
-- ---------------------------------------------------------------------------
create table if not exists public.rental_researches (
  id uuid primary key default gen_random_uuid(),
  -- Human-friendly draft number: NX-KA + YYYYDDMM + 4-digit daily counter
  -- Example: NX-KA202618080001 (2026-18-08, counter 0001)
  research_no text null,
  customer_id uuid not null references public.customers(id) on delete restrict,

  status text not null default 'draft',
  note text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint rental_researches_status_check
    check (status in ('draft', 'in_progress', 'completed', 'converted'))
);

create unique index if not exists idx_rental_researches_research_no
  on public.rental_researches(research_no);
create index if not exists idx_rental_researches_customer_id
  on public.rental_researches(customer_id);
create index if not exists idx_rental_researches_status
  on public.rental_researches(status);

-- One leasing option inside a draft.
-- company_id points at customers: leasing companies live in the Müşteriler menu.
-- No unique constraint: the same company may quote several vehicles, and the
-- same vehicle at several terms.
create table if not exists public.rental_research_company_quotes (
  id uuid primary key default gen_random_uuid(),
  research_id uuid not null references public.rental_researches(id) on delete cascade,
  company_id uuid not null references public.customers(id) on delete restrict,
  vehicle_id uuid null references public.vehicles(id) on delete restrict,

  model_year int null,
  vehicle_count integer not null default 1,
  term_months integer null,          -- 12 / 24 / 36 / 48 ...
  annual_km integer null,            -- e.g. 30000
  vehicle_condition text null,       -- 'new' | 'used'
  vehicle_km integer null,           -- only meaningful when condition = 'used'

  monthly_price numeric null,        -- monthly rent, VAT EXCLUDED
  note text null,
  is_selected boolean not null default false,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint rental_research_quotes_price_check
    check (monthly_price is null or monthly_price >= 0),
  constraint rental_research_quotes_condition_check
    check (vehicle_condition is null or vehicle_condition in ('new', 'used')),
  constraint rental_research_quotes_term_check
    check (term_months is null or (term_months >= 1 and term_months <= 120))
);

create index if not exists idx_rental_research_quotes_research_id
  on public.rental_research_company_quotes(research_id);
create index if not exists idx_rental_research_quotes_company_id
  on public.rental_research_company_quotes(company_id);
create index if not exists idx_rental_research_quotes_vehicle_id
  on public.rental_research_company_quotes(vehicle_id);

-- ---------------------------------------------------------------------------
-- Rental offers (Kiralama Teklifleri)
-- ---------------------------------------------------------------------------
create table if not exists public.rental_offers (
  id uuid primary key default gen_random_uuid(),
  -- Human-friendly offer number: NX-KR + YYYYDDMM + 4-digit running counter
  offer_no text null,
  customer_id uuid not null references public.customers(id) on delete restrict,

  status text not null default 'draft',
  offer_date date null,
  approved_date date null,
  note text null,

  -- Snapshot of the monthly rent on the row marked as recommended, VAT excluded.
  selected_monthly_price numeric null,

  source_research_id uuid null references public.rental_researches(id) on delete set null,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint rental_offers_status_check
    check (status in ('draft', 'sent', 'approved', 'rejected'))
);

create unique index if not exists idx_rental_offers_offer_no
  on public.rental_offers(offer_no);
create index if not exists idx_rental_offers_customer_id
  on public.rental_offers(customer_id);
create index if not exists idx_rental_offers_status
  on public.rental_offers(status);
create index if not exists idx_rental_offers_offer_date
  on public.rental_offers(offer_date);
create index if not exists idx_rental_offers_approved_date
  on public.rental_offers(approved_date);
create index if not exists idx_rental_offers_source_research_id
  on public.rental_offers(source_research_id);

create table if not exists public.rental_offer_company_prices (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid not null references public.rental_offers(id) on delete cascade,
  company_id uuid not null references public.customers(id) on delete restrict,
  vehicle_id uuid null references public.vehicles(id) on delete restrict,

  model_year int null,
  vehicle_count integer not null default 1,
  term_months integer null,
  annual_km integer null,
  vehicle_condition text null,
  vehicle_km integer null,

  monthly_price numeric null,        -- monthly rent, VAT EXCLUDED
  note text null,
  is_selected boolean not null default false,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint rental_offer_prices_price_check
    check (monthly_price is null or monthly_price >= 0),
  constraint rental_offer_prices_condition_check
    check (vehicle_condition is null or vehicle_condition in ('new', 'used')),
  constraint rental_offer_prices_term_check
    check (term_months is null or (term_months >= 1 and term_months <= 120))
);

create index if not exists idx_rental_offer_prices_offer_id
  on public.rental_offer_company_prices(offer_id);
create index if not exists idx_rental_offer_prices_company_id
  on public.rental_offer_company_prices(company_id);
create index if not exists idx_rental_offer_prices_vehicle_id
  on public.rental_offer_company_prices(vehicle_id);

-- ---------------------------------------------------------------------------
-- updated_at triggers (shared function, also used by price_researches.sql)
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at_timestamp()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists trg_rental_researches_updated_at on public.rental_researches;
create trigger trg_rental_researches_updated_at
before update on public.rental_researches
for each row
execute function public.set_updated_at_timestamp();

drop trigger if exists trg_rental_research_company_quotes_updated_at on public.rental_research_company_quotes;
create trigger trg_rental_research_company_quotes_updated_at
before update on public.rental_research_company_quotes
for each row
execute function public.set_updated_at_timestamp();

drop trigger if exists trg_rental_offers_updated_at on public.rental_offers;
create trigger trg_rental_offers_updated_at
before update on public.rental_offers
for each row
execute function public.set_updated_at_timestamp();

drop trigger if exists trg_rental_offer_company_prices_updated_at on public.rental_offer_company_prices;
create trigger trg_rental_offer_company_prices_updated_at
before update on public.rental_offer_company_prices
for each row
execute function public.set_updated_at_timestamp();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
-- Nexa reaches Supabase with the anon key and gates access through its own
-- middleware, exactly like the existing tables (customers, offers,
-- price_researches, ...), which all run with RLS disabled. Supabase can leave
-- RLS enabled on freshly created tables, which would block every insert, so
-- match the rest of the schema explicitly.
-- Also available on its own in scripts/sql/rental_disable_rls.sql.
alter table if exists public.rental_researches              disable row level security;
alter table if exists public.rental_research_company_quotes disable row level security;
alter table if exists public.rental_offers                  disable row level security;
alter table if exists public.rental_offer_company_prices    disable row level security;
