-- Danışmanlık oranı taslağa ve teklife özel olur (yüzde, 40 = avantajın %40'ı).
--
-- Sıra önemli: kolon önce boş eklenir, mevcut kayıtlar %20 ile doldurulur
-- (bugüne kadar hesaplanan ücretler değişmesin), varsayılan %40 en son
-- verilir. Böylece yalnızca bundan sonra açılan taslak ve teklifler %40 alır.
-- Tekrar çalıştırmak güvenlidir.

alter table public.price_researches
  add column if not exists consultancy_rate numeric;

alter table public.offers
  add column if not exists consultancy_rate numeric;

update public.price_researches set consultancy_rate = 20 where consultancy_rate is null;
update public.offers set consultancy_rate = 20 where consultancy_rate is null;

alter table public.price_researches alter column consultancy_rate set default 40;
alter table public.offers alter column consultancy_rate set default 40;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'price_researches_consultancy_rate_range') then
    alter table public.price_researches
      add constraint price_researches_consultancy_rate_range
      check (consultancy_rate is null or (consultancy_rate >= 0 and consultancy_rate <= 100));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'offers_consultancy_rate_range') then
    alter table public.offers
      add constraint offers_consultancy_rate_range
      check (consultancy_rate is null or (consultancy_rate >= 0 and consultancy_rate <= 100));
  end if;
end $$;

-- İsteğe bağlı: henüz teklife çevrilmemiş taslaklar da %40'a geçsin isterseniz
-- aşağıdaki satırın başındaki "--" işaretini silip çalıştırın.
-- update public.price_researches set consultancy_rate = 40 where status is distinct from 'converted';

-- PostgREST yeni kolonu hemen görsün.
notify pgrst, 'reload schema';
