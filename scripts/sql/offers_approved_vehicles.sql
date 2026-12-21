-- Araç bazında (ve adet bazında) kısmi onay.
--
-- Neden: Çok araçlı bir teklifte müşteri araçlardan yalnızca birini alabiliyor,
-- ama onay teklif seviyesindeydi. Dashboard ve gelir raporları onaylı teklifin
-- consultancy_total'ını olduğu gibi topladığı için, müşteri tek araç almış olsa
-- bile teklifin tamamının danışmanlık ücreti ve araç adedi geliyordu.
--
-- approved_vehicles: müşterinin gerçekten aldığı araçlar ve adetleri.
--   [{"vehicle_id": "...", "count": 2}, ...]
--   NULL  = ayrım yapılmamış; teklifin tamamı onaylanmış sayılır. Mevcut onaylı
--           teklifler bu sayede hiç dokunulmadan aynı sonucu vermeye devam eder.
--   []    = hiçbir araç alınmamış.
--   Listede olmayan araç alınmamış demektir.
--
-- Diğer üç kolon approved_vehicles'tan türetilir ve recomputeOfferAggregates
-- tarafından yazılır; raporlar tek tek JSON çözmek zorunda kalmasın diye.

alter table public.offers add column if not exists approved_vehicles          jsonb;
alter table public.offers add column if not exists approved_vehicle_count     integer;
alter table public.offers add column if not exists approved_total_advantage   bigint;
alter table public.offers add column if not exists approved_consultancy_total bigint;

comment on column public.offers.approved_vehicles is
  'Müşterinin aldığı araçlar: [{vehicle_id, count}]. NULL = teklifin tamamı onaylandı.';
