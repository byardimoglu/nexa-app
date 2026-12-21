export type VehicleCatalogRow = { id: string; brand?: string | null } & Record<string, unknown>;

type VehiclesPageApi =
  | { ok: true; data: VehicleCatalogRow[]; nextOffset: number | null }
  | { ok: false; error: string };

/**
 * The vehicles endpoint is paged; every picker needs the full catalogue.
 * Guarded so a broken nextOffset can never spin forever.
 */
export async function fetchAllVehicles(signal?: AbortSignal): Promise<VehicleCatalogRow[]> {
  const all: VehicleCatalogRow[] = [];
  let nextOffset: number | null = 0;
  let guard = 0;

  while (nextOffset !== null) {
    guard += 1;
    if (guard > 200) break;

    const res = await fetch(`/api/vehicles?limit=500&offset=${nextOffset}`, {
      cache: "no-store",
      signal,
    });
    const json = (await res.json().catch(() => null)) as VehiclesPageApi | null;
    if (!json) throw new Error("Araç listesi: geçersiz yanıt");
    if (json.ok === false) throw new Error(json.error);

    all.push(...(json.data ?? []));
    nextOffset = json.nextOffset ?? null;
  }

  return all;
}
