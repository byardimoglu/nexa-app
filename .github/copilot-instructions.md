# Nexa App – Copilot Talimatları

## Proje resmi
- Next.js App Router kullanır (`app/`). UI sayfaları: `app/*/page.tsx`, layout: `app/layout.tsx`.
- Backend, Next.js Route Handlers ile aynı repoda: `app/api/**/route.ts`.
- Veri kaynağı Supabase PostgREST: `@supabase/supabase-js` ile okunur/yazılır (`lib/supabase/client.ts`).

## Çalıştırma / yerel geliştirme
- Geliştirme: `npm run dev` (port 3000). Alternatif: `npm run dev:any`.
- Prod benzeri: `npm run build` ardından `npm run start`.
- Windows yardımcı script’leri:
  - `scripts/start-local.ps1 -Mode dev|prod` (3000 doluysa erken çıkar)
  - `scripts/status-local.ps1`, `scripts/stop-local.ps1`
  - yedek/geri yükleme: `scripts/backup.ps1`, `scripts/restore.ps1`

## Ortam değişkenleri (kritik)
- Supabase erişimi public env’ler ile beklenir:
  - `NEXT_PUBLIC_SUPABASE_URL`
  - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- Bu env’ler yoksa `getSupabaseEnv()` ( `lib/supabase/env.ts` ) runtime’da hata fırlatır.

## API (Route Handler) kalıpları
- Response formatı genelde JSON ve şu şekildedir:
  - başarı: `{ ok: true, ... , latencyMs }`
  - hata: `{ ok: false, error, latencyMs }` + uygun HTTP status
- Supabase hatalarında 500 dönülür ve `error.message` kullanılır.
- `Request` üstünden `new URL(request.url)` ile query parametreleri okunur.
- Parametreli route’larda Next 16 pattern’i kullanılıyor:
  - handler imzası: `({ params }: { params: Promise<{ id: string }> })` ve `const { id } = await params;`
  - Örnek: `app/api/offers/[id]/route.ts`, `app/api/customers/[id]/route.ts`

## Veri zenginleştirme ve join yaklaşımı
- PostgREST join yerine çoğunlukla “çoklu sorgu + map” kullanılıyor:
  - `offers` listesinde `customer_id`/`vehicle_id` çıkar → `customers`/`vehicles` `.in("id", ids)` ile çek → `Map` ile birleştir.
  - Örnek: `app/api/offers/route.ts`.

## İş kuralı örneği: teklif hesaplama
- Teklif hesapları saf fonksiyon olarak tutulur: `lib/offers/calc.ts` (`calcOffer`).
- Dealer fiyatları güncellenince, API hem `offer_dealer_prices` tablosunu günceller/insert eder hem de `offers` tablosuna hesaplanmış alanları yazar.
  - Örnek: `app/api/offers/[id]/dealer-prices/route.ts`.

## UI veri akışı
- Client component’ler `fetch('/api/...')` ile JSON çeker, `cache: 'no-store'` kullanır.
- Örnek UI debug bileşeni: `app/_components/ApiJsonPreview.tsx`.
- Teklif detay sayfası hem okuma (`GET /api/offers/:id`) hem yazma (`POST /api/offers/:id/dealer-prices`) akışına sahiptir: `app/offers/[id]/OfferDetail.tsx`.

## Kod stili / toolchain
- TypeScript strict açık (`tsconfig.json`). Path alias: `@/*` → repo root.
- ESLint Next.js preset’leri (`eslint.config.mjs`).

## Bu repoda değişiklik yaparken
- Yeni API eklerken `ok/latencyMs` şemasını ve Supabase hata dönüşlerini mevcut handler’larla aynı tut.
- Bir endpoint UI tarafından tüketiliyorsa, UI’da beklenen response şekline sadık kal (örn. `OfferDetailApi`).
