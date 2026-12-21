-- Liste Fiyatları: araç başına EN GÜNCEL fiyat view'ı
--
-- Neden: /vehicles (Liste Fiyatları) sayfası araç başına yalnızca son fiyatı
-- gösteriyor, ama panel tüm fiyat geçmişini indiriyordu: ~90.000 satır,
-- 1000'lik sayfalarla 90 ardışık istek, ~150 saniye. Bu süre boyunca ekranda
-- sadece "Yükleniyor…" görünüyordu.
--
-- Bu view araç başına tek satır döndürür (~1.200 satır), böylece sayfa
-- 2 istekte yüklenir.
--
-- Kullanım: bu dosyayı Supabase SQL Editor'de bir kez çalıştırın.
-- Tekrar çalıştırmak zararsızdır. Sonrasında /api/vehicle-prices?latest=1
-- otomatik olarak bu view'ı kullanır; view yoksa uygulama eski (yavaş) yola
-- düşer, yani çalıştırmayı unutmak sayfayı bozmaz, sadece yavaş bırakır.
--
-- NOT: security_invoker PostgreSQL 15+ gerektirir. Eski bir sürümde hata
-- alırsanız "with (security_invoker = true)" satırını silip tekrar deneyin.

-- DISTINCT ON'un index-only tarama yapabilmesi için.
create index if not exists vehicle_prices_vehicle_latest_idx
  on public.vehicle_prices (vehicle_id, price_date desc, created_at desc);

drop view if exists public.vehicle_prices_latest;

create view public.vehicle_prices_latest
with (security_invoker = true) as
select distinct on (vp.vehicle_id)
  vp.id,
  vp.vehicle_id,
  vp.list_price,
  vp.price_date,
  vp.created_at
from public.vehicle_prices vp
order by vp.vehicle_id, vp.price_date desc, vp.created_at desc;

-- Nexa, Supabase'e anon key ile erişir (bkz. rental_disable_rls.sql).
-- View'ın kendisinde RLS yoktur; security_invoker sayesinde vehicle_prices
-- tablosunun mevcut erişim davranışı aynen geçerli kalır.
grant select on public.vehicle_prices_latest to anon, authenticated;
