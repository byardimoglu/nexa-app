-- Kiralama tablolarında Row Level Security'yi kapatır.
--
-- Neden: Nexa, Supabase'e anon key ile sunucu tarafından erişir ve erişim
-- kontrolünü kendi middleware'i (NEXA_AUTH_TOKEN çerezi) ile yapar. Mevcut
-- tablolar (customers, vehicles, dealers, price_researches, offers, ...) zaten
-- RLS kapalı çalışıyor; kiralama tabloları da aynı davranışta olmalı.
--
-- Supabase yeni oluşturulan tablolarda RLS'i açık bırakabildiği için, rental.sql
-- çalıştırıldıktan sonra bu dosyayı da bir kez çalıştırın. Tekrar çalıştırmak
-- zararsızdır.
--
-- NOT: RLS kapalıyken bu tablolara anon key ile erişilebilir; yani Supabase
-- anon key'inizin gizli kalması, diğer Nexa tablolarında olduğu gibi burada da
-- güvenliğin dayandığı nokta.

alter table if exists public.rental_researches              disable row level security;
alter table if exists public.rental_research_company_quotes disable row level security;
alter table if exists public.rental_offers                  disable row level security;
alter table if exists public.rental_offer_company_prices    disable row level security;
