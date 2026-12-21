-- Kiralama v2: araç ve kiralama koşulları teklif satırına taşınır.
--
-- Neden: Bir müşteri için tek çalışmada birden çok kiralama firmasından,
-- birbirinden farklı araçlar için teklif alınabiliyor. Örnek: aynı firma hem
-- OPEL hem CLIO teklif edebilir, başka bir firma FIAT ve PEUGEOT verebilir.
-- Bu yüzden araç/süre/km/adet artık başlıkta değil, her satırda tutulur ve
-- avantajlı satır elle seçilir.
--
-- rental.sql çalıştırılmışsa bu dosyayı bir kez çalıştırın. Tekrar çalıştırmak
-- zararsızdır. Sıfırdan kuranlar sadece güncel rental.sql'i çalıştırsın.

-- ---------------------------------------------------------------------------
-- Taslak satırları
-- ---------------------------------------------------------------------------
alter table if exists public.rental_research_company_quotes
  add column if not exists vehicle_id uuid references public.vehicles(id) on delete restrict,
  add column if not exists model_year int,
  add column if not exists vehicle_count integer not null default 1,
  add column if not exists term_months integer,
  add column if not exists annual_km integer,
  add column if not exists vehicle_condition text,
  add column if not exists vehicle_km integer;

-- Aynı firma birden çok araç (ve süre) teklif edebilmeli.
alter table if exists public.rental_research_company_quotes
  drop constraint if exists rental_research_company_quotes_unique;

alter table if exists public.rental_research_company_quotes
  drop constraint if exists rental_research_quotes_condition_check;
alter table if exists public.rental_research_company_quotes
  add constraint rental_research_quotes_condition_check
  check (vehicle_condition is null or vehicle_condition in ('new', 'used'));

alter table if exists public.rental_research_company_quotes
  drop constraint if exists rental_research_quotes_term_check;
alter table if exists public.rental_research_company_quotes
  add constraint rental_research_quotes_term_check
  check (term_months is null or (term_months >= 1 and term_months <= 120));

create index if not exists idx_rental_research_quotes_vehicle_id
  on public.rental_research_company_quotes(vehicle_id);

-- ---------------------------------------------------------------------------
-- Teklif satırları
-- ---------------------------------------------------------------------------
alter table if exists public.rental_offer_company_prices
  add column if not exists vehicle_id uuid references public.vehicles(id) on delete restrict,
  add column if not exists model_year int,
  add column if not exists vehicle_count integer not null default 1,
  add column if not exists term_months integer,
  add column if not exists annual_km integer,
  add column if not exists vehicle_condition text,
  add column if not exists vehicle_km integer;

alter table if exists public.rental_offer_company_prices
  drop constraint if exists rental_offer_company_prices_unique;

alter table if exists public.rental_offer_company_prices
  drop constraint if exists rental_offer_prices_condition_check;
alter table if exists public.rental_offer_company_prices
  add constraint rental_offer_prices_condition_check
  check (vehicle_condition is null or vehicle_condition in ('new', 'used'));

alter table if exists public.rental_offer_company_prices
  drop constraint if exists rental_offer_prices_term_check;
alter table if exists public.rental_offer_company_prices
  add constraint rental_offer_prices_term_check
  check (term_months is null or (term_months >= 1 and term_months <= 120));

create index if not exists idx_rental_offer_prices_vehicle_id
  on public.rental_offer_company_prices(vehicle_id);

-- ---------------------------------------------------------------------------
-- Başlıklardan araç/koşul alanlarını kaldır
-- ---------------------------------------------------------------------------
alter table if exists public.rental_researches
  drop column if exists vehicle_id,
  drop column if exists vehicle_count,
  drop column if exists model_year,
  drop column if exists term_months,
  drop column if exists annual_km,
  drop column if exists vehicle_condition,
  drop column if exists vehicle_km;

alter table if exists public.rental_offers
  drop column if exists vehicle_id,
  drop column if exists vehicle_count,
  drop column if exists model_year,
  drop column if exists term_months,
  drop column if exists annual_km,
  drop column if exists vehicle_condition,
  drop column if exists vehicle_km;

-- RLS, diğer Nexa tablolarıyla aynı kalsın.
alter table if exists public.rental_researches              disable row level security;
alter table if exists public.rental_research_company_quotes disable row level security;
alter table if exists public.rental_offers                  disable row level security;
alter table if exists public.rental_offer_company_prices    disable row level security;
