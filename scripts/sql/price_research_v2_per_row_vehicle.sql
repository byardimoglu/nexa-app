-- Satın alma v2: araç, adet ve referans fiyat satıra taşınır.
--
-- Neden: Bir müşteri için tek çalışmada birbirinden farklı marka/modeller
-- araştırılabiliyor. Örnek: OPEL COMBO EDITION için üç bayiden, CITROEN
-- BERLINGO için iki bayiden fiyat alınır ve müşteri hepsini bir arada görür.
-- Bu yüzden araç/adet/referans fiyat artık sadece başlıkta değil, her bayi
-- satırında da tutulur; sıralama ve karşılaştırma marka/model bazında yapılır.
--
-- Kiralama tarafındaki rental_v2_per_row_vehicle.sql ile aynı mantık.
-- price_researches.sql çalıştırılmışsa bu dosyayı bir kez çalıştırın.
-- Tekrar çalıştırmak zararsızdır.

-- ---------------------------------------------------------------------------
-- Taslak satırları
-- ---------------------------------------------------------------------------
alter table if exists public.price_research_dealer_quotes
  add column if not exists vehicle_id uuid references public.vehicles(id) on delete restrict,
  add column if not exists model_year int,
  add column if not exists vehicle_count integer not null default 1,
  add column if not exists reference_price numeric;

-- Aynı bayi birden çok araç için fiyat verebilmeli.
alter table if exists public.price_research_dealer_quotes
  drop constraint if exists price_research_dealer_quotes_unique;

alter table if exists public.price_research_dealer_quotes
  drop constraint if exists price_research_quotes_vehicle_count_check;
alter table if exists public.price_research_dealer_quotes
  add constraint price_research_quotes_vehicle_count_check
  check (vehicle_count >= 1);

create index if not exists idx_price_research_quotes_vehicle_id
  on public.price_research_dealer_quotes(vehicle_id);

-- Mevcut satırlar başlıktaki aracı devralır.
update public.price_research_dealer_quotes q
set
  vehicle_id = r.vehicle_id,
  model_year = coalesce(q.model_year, r.model_year),
  vehicle_count = coalesce(r.vehicle_count, 1),
  reference_price = coalesce(q.reference_price, r.reference_price)
from public.price_researches r
where q.research_id = r.id
  and q.vehicle_id is null
  and r.vehicle_id is not null;

-- ---------------------------------------------------------------------------
-- Teklif satırları
-- ---------------------------------------------------------------------------
alter table if exists public.offer_dealer_prices
  add column if not exists vehicle_id uuid references public.vehicles(id) on delete restrict,
  add column if not exists model_year int,
  add column if not exists vehicle_count integer not null default 1,
  add column if not exists reference_price numeric;

alter table if exists public.offer_dealer_prices
  drop constraint if exists offer_dealer_prices_vehicle_count_check;
alter table if exists public.offer_dealer_prices
  add constraint offer_dealer_prices_vehicle_count_check
  check (vehicle_count >= 1);

create index if not exists idx_offer_dealer_prices_vehicle_id
  on public.offer_dealer_prices(vehicle_id);

-- offers.customer_price, kullanıcının girdiği referans fiyattır; satıra taşınır.
update public.offer_dealer_prices p
set
  vehicle_id = o.vehicle_id,
  vehicle_count = coalesce(o.vehicle_count, 1),
  reference_price = coalesce(p.reference_price, o.customer_price)
from public.offers o
where p.offer_id = o.id
  and p.vehicle_id is null
  and o.vehicle_id is not null;

-- Model yılı teklifte tutulmuyor; kaynak taslaktan devralınır.
update public.offer_dealer_prices p
set model_year = r.model_year
from public.offers o
join public.price_researches r on r.id = o.source_research_id
where p.offer_id = o.id
  and p.model_year is null
  and r.model_year is not null;

-- ---------------------------------------------------------------------------
-- Başlık artık araçsız da var olabilir
-- ---------------------------------------------------------------------------
-- Müşteri seçildikten sonra araçlar satır satır eklenir; başlıktaki vehicle_id
-- birincil (en uygun) aracı gösteren bir özet alana dönüşür.
alter table if exists public.price_researches
  alter column vehicle_id drop not null;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
-- Diğer Nexa tablolarıyla aynı ayar kalsın.
alter table if exists public.price_researches             disable row level security;
alter table if exists public.price_research_dealer_quotes disable row level security;
alter table if exists public.offers                       disable row level security;
alter table if exists public.offer_dealer_prices          disable row level security;
