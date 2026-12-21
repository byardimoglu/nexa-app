-- Price researches (internal)
-- Purpose: Separate internal price research records from customer-facing offers.

-- Main research header
create table if not exists public.price_researches (
  id uuid primary key default gen_random_uuid(),
  -- Human-friendly research number: NX-FA + YYYYDDMM + 4-digit daily counter
  -- Example: NX-FA202629010001 (2026-29-01, counter 0001)
  research_no text null,
  customer_id uuid not null references public.customers(id) on delete restrict,
  vehicle_id uuid not null references public.vehicles(id) on delete restrict,
  vehicle_count integer not null default 1,
  reference_price numeric null,
  status text not null default 'draft',
  note text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Add column for existing installations (idempotent)
alter table public.price_researches
  add column if not exists research_no text null;

-- Optional model year selected in UI (e.g. 2020-2100)
alter table public.price_researches
  add column if not exists model_year int null;

-- Backfill any missing research_no values
do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'price_researches'
      and column_name = 'research_no'
  ) then
    with ranked as (
      select
        id,
        'NX-FA' || to_char((created_at at time zone 'Europe/Istanbul'), 'YYYYDDMM') as prefix,
        row_number() over (
          partition by to_char((created_at at time zone 'Europe/Istanbul'), 'YYYYDDMM')
          order by created_at asc, id asc
        ) as rn
      from public.price_researches
      where research_no is null
    )
    update public.price_researches pr
    set research_no = ranked.prefix || lpad(ranked.rn::text, 4, '0')
    from ranked
    where pr.id = ranked.id;
  end if;
end $$;

-- Enforce uniqueness for generated numbers
create unique index if not exists idx_price_researches_research_no on public.price_researches(research_no);

create index if not exists idx_price_researches_customer_id on public.price_researches(customer_id);
create index if not exists idx_price_researches_vehicle_id on public.price_researches(vehicle_id);
create index if not exists idx_price_researches_status on public.price_researches(status);

-- Dealer quotes inside a research
create table if not exists public.price_research_dealer_quotes (
  id uuid primary key default gen_random_uuid(),
  research_id uuid not null references public.price_researches(id) on delete cascade,
  dealer_id uuid not null references public.dealers(id) on delete restrict,

  cash_price numeric null,
  credit_price numeric null,
  credit_amount numeric null,
  credit_term_months integer null,
  credit_interest_rate numeric null,

  note text null,
  is_selected boolean not null default false,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint price_research_dealer_quotes_unique unique (research_id, dealer_id)
);

create index if not exists idx_price_research_quotes_research_id on public.price_research_dealer_quotes(research_id);
create index if not exists idx_price_research_quotes_dealer_id on public.price_research_dealer_quotes(dealer_id);

-- Keep updated_at fresh (shared trigger function)
create or replace function public.set_updated_at_timestamp()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists trg_price_researches_updated_at on public.price_researches;
create trigger trg_price_researches_updated_at
before update on public.price_researches
for each row
execute function public.set_updated_at_timestamp();

drop trigger if exists trg_price_research_dealer_quotes_updated_at on public.price_research_dealer_quotes;
create trigger trg_price_research_dealer_quotes_updated_at
before update on public.price_research_dealer_quotes
for each row
execute function public.set_updated_at_timestamp();

-- Link offers back to their source research
alter table public.offers
  add column if not exists source_research_id uuid null;

do $$
begin
  if not exists (
    select 1
    from information_schema.table_constraints
    where constraint_schema = 'public'
      and table_name = 'offers'
      and constraint_name = 'offers_source_research_id_fkey'
  ) then
    alter table public.offers
      add constraint offers_source_research_id_fkey
      foreign key (source_research_id) references public.price_researches(id)
      on delete set null;
  end if;
end $$;

-- Note: If RLS is enabled in your Supabase project, you'll need to add policies.
