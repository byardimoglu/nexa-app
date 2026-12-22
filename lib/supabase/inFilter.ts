/**
 * Most ids one `.in(column, ids)` filter may carry.
 *
 * PostgREST puts the id list in the URL, and Supabase echoes the whole URL back in
 * the `Content-Location` response header. Node's fetch rejects responses whose
 * headers exceed 16 KB (UND_ERR_HEADERS_OVERFLOW), so ~430 UUIDs are already enough
 * to make the query fail with a bare "TypeError: fetch failed". 500 vehicle ids
 * made a 19.5 KB header; 150 stays well under the limit.
 */
export const IN_FILTER_MAX_IDS = 150;

export function chunkForInFilter<T>(items: T[], size: number = IN_FILTER_MAX_IDS): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
