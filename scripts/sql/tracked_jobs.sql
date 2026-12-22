-- İş takibi: müşteriye gönderilen bir işin teklif sonrası adımları.
-- Supabase SQL Editor'da bir kez çalıştırın. Tekrar çalıştırmak zararsızdır.
--
-- Neden ayrı tablo: Teklif durumu "onaylandı"da bitiyor. Sipariş, araç faturası,
-- teslim, danışmanlık faturası ve tahsilat hiçbir yerde tutulmuyordu. Ayrıca her
-- iş bir teklifle başlamıyor; teklifi olmayan işler de takip edilebilmeli.
--
-- steps: adım anahtarı -> tamamlandığı gün. {"sent": "2026-12-16", "approved": null}
--   Adım listesi kodda (lib/jobs/steps.ts), satın alma ve kiralamada farklı.
--   Listede olmayan ya da boş anahtar "yapılmadı" demektir.
-- offer_id / rental_offer_id: işin bağlı olduğu teklif (isteğe bağlı). Bağlıysa
--   "gönderildi" ve "onaylandı" adımları teklifin kendi durumundan da okunur.

create extension if not exists pgcrypto;

create table if not exists public.tracked_jobs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  kind text not null default 'purchase',
  title text not null,

  customer_id uuid null references public.customers(id) on delete set null,
  offer_id uuid null references public.offers(id) on delete set null,
  rental_offer_id uuid null references public.rental_offers(id) on delete set null,

  -- Beklenen danışmanlık / komisyon ücreti, tam TL.
  fee_amount bigint null,

  steps jsonb not null default '{}'::jsonb,

  next_action text null,
  next_action_date date null,
  note text null,

  -- İş yürümediyse (müşteri vazgeçti vb.) kapatıldığı gün ve sebebi.
  cancelled_at date null,
  cancel_reason text null,

  constraint tracked_jobs_kind_check check (kind in ('purchase', 'rental')),
  constraint tracked_jobs_fee_check check (fee_amount is null or fee_amount >= 0)
);

create index if not exists tracked_jobs_created_at_idx on public.tracked_jobs (created_at desc);
create index if not exists tracked_jobs_offer_id_idx on public.tracked_jobs (offer_id);
create index if not exists tracked_jobs_rental_offer_id_idx on public.tracked_jobs (rental_offer_id);

-- Diğer Nexa tabloları gibi RLS kapalı: erişimi uygulamanın kendi girişi korur.
-- Açık kalırsa okuma çalışır ama kayıt 42501 hatasıyla reddedilir.
alter table public.tracked_jobs disable row level security;
