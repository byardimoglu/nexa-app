import { NextResponse } from "next/server";

import { parseApprovedSelection } from "@/lib/offers/groups";
import { isMissingApprovedVehiclesColumn } from "@/lib/offers/server";
import { createSupabaseClient } from "@/lib/supabase/client";
import { IN_FILTER_MAX_IDS } from "@/lib/supabase/inFilter";
import { brandKey } from "@/lib/text/normalize";

function clampInt(value: string | null, fallback: number, min: number, max: number) {
	const n = value ? Number(value) : NaN;
	if (!Number.isFinite(n)) return fallback;
	return Math.max(min, Math.min(max, Math.trunc(n)));
}

function toIsoDateUTC(d: Date): string {
	return d.toISOString().slice(0, 10);
}

function toNumber(value: unknown): number | null {
	if (typeof value === "number" && Number.isFinite(value)) return value;
	if (typeof value === "string" && value.trim()) {
		const n = Number(value);
		if (Number.isFinite(n)) return n;
	}
	return null;
}

type OfferRow = {
	id?: unknown;
	status?: unknown;
	vehicle_count?: unknown;
	created_at?: unknown;
	offer_date?: unknown;
	vehicle_id?: unknown;
	/** Araç bazlı kısmi onay; migration çalıştırılmadıysa gelmez. */
	approved_vehicles?: unknown;
	approved_vehicle_count?: unknown;
};

type OfferDealerPriceRow = {
	offer_id?: unknown;
	dealer_id?: unknown;
	is_selected?: unknown;
	dealer_price?: unknown;
	vehicle_id?: unknown;
	vehicle_count?: unknown;
};

async function fetchAllOffersForTotals(
	supabase: ReturnType<typeof createSupabaseClient>,
): Promise<{ rows: OfferRow[]; error: string | null }> {
	const pageSize = 1000;
	const maxPages = 200; // safety: up to 200k rows

	const rows: OfferRow[] = [];

	const BASE_COLUMNS = "id,status,vehicle_count,vehicle_id";
	const WITH_APPROVAL = `${BASE_COLUMNS},approved_vehicles,approved_vehicle_count`;
	let columns = WITH_APPROVAL;

	for (let page = 0; page < maxPages; page += 1) {
		const from = page * pageSize;
		const to = from + pageSize - 1;

		let { data, error } = await supabase
			.from("offers")
			.select(columns)
			.order("created_at", { ascending: false })
			.range(from, to);

		// Kısmi onay migration'ı henüz çalıştırılmadıysa dashboard komple
		// çökmesin; eski kolonlarla devam eder, onaylı teklif tamamı sayılır.
		if (error && columns === WITH_APPROVAL && isMissingApprovedVehiclesColumn(error.message)) {
			columns = BASE_COLUMNS;
			({ data, error } = await supabase
				.from("offers")
				.select(columns)
				.order("created_at", { ascending: false })
				.range(from, to));
		}

		if (error) return { rows: [], error: error.message };

		const batch = (data ?? []) as unknown as OfferRow[];
		rows.push(...batch);
		if (batch.length < pageSize) break;
	}

	return { rows, error: null };
}

async function fetchDealerPricesByOfferIds(
	supabase: ReturnType<typeof createSupabaseClient>,
	offerIds: string[],
): Promise<{ rows: OfferDealerPriceRow[]; error: string | null }> {
	if (!offerIds.length) return { rows: [], error: null };

	const chunkSize = IN_FILTER_MAX_IDS;
	const rows: OfferDealerPriceRow[] = [];

	for (let i = 0; i < offerIds.length; i += chunkSize) {
		const chunk = offerIds.slice(i, i + chunkSize);
		const { data, error } = await supabase
			.from("offer_dealer_prices")
			.select("offer_id,dealer_id,is_selected,dealer_price,vehicle_id,vehicle_count")
			.in("offer_id", chunk);

		if (error) return { rows: [], error: error.message };
		rows.push(...((data ?? []) as OfferDealerPriceRow[]));
	}

	return { rows, error: null };
}

export async function GET(req: Request) {
	const startedAt = Date.now();

	try {
		const supabase = createSupabaseClient();
		// Totals (all-time)
		const totalsRes = await fetchAllOffersForTotals(supabase);
		if (totalsRes.error) {
			return NextResponse.json(
				{ ok: false, error: totalsRes.error, latencyMs: Date.now() - startedAt },
				{ status: 500 },
			);
		}

		let totalOffers = 0;
		let approvedOffers = 0;
		let sentOffers = 0;
		let rejectedOffers = 0;
		let totalVehiclesPrepared = 0;
		let approvedVehiclesTotal = 0;
		const vehicleCountByVehicleId = new Map<string, number>();
		const approvedOfferIds: string[] = [];
		const approvedVehicleCountByOfferId = new Map<string, number>();
		// Araç bazlı kısmi onay: teklif -> (araç -> alınan adet).
		// null, seçim yapılmadığını yani teklifin tamamının alındığını gösterir.
		const approvedSelectionByOfferId = new Map<string, Map<string, number> | null>();
		// An offer can now cover several vehicles, so brand demand and the
		// per-dealer totals are read from the dealer rows when they carry one.
		const nonDraftOfferIds: string[] = [];
		const headerVehicleByOfferId = new Map<string, string>();
		const headerVehicleCountByOfferId = new Map<string, number>();

		for (const r of totalsRes.rows) {
			totalOffers += 1;
			const status = typeof r.status === "string" ? r.status.trim().toLowerCase() : "";
			const offerId = typeof r.id === "string" ? r.id : "";
			const vc = toNumber(r.vehicle_count);
			const vehicleCount = typeof vc === "number" ? Math.max(0, Math.trunc(vc)) : 0;

			if (status === "approved") {
				const selection = parseApprovedSelection((r as OfferRow).approved_vehicles);
				const approvedCountRaw = toNumber((r as OfferRow).approved_vehicle_count);
				// Kısmi onay kaydedilmemişse teklifin tamamı alınmış sayılır.
				const approvedCount =
					selection === null || typeof approvedCountRaw !== "number"
						? vehicleCount
						: Math.max(0, Math.trunc(approvedCountRaw));

				approvedOffers += 1;
				approvedVehiclesTotal += approvedCount;
				if (offerId) {
					approvedOfferIds.push(offerId);
					approvedVehicleCountByOfferId.set(offerId, approvedCount);
					approvedSelectionByOfferId.set(
						offerId,
						selection === null
							? null
							: new Map(selection.map((entry) => [entry.vehicle_id, entry.count])),
					);
				}
			}
			if (status === "sent") sentOffers += 1;
			if (status === "rejected") rejectedOffers += 1;

			// “Bugüne kadar görüşülen” için draft hariç (sent/approved/rejected) araç adetini topluyoruz.
			if (status === "sent" || status === "approved" || status === "rejected") {
				if (offerId) {
					nonDraftOfferIds.push(offerId);
					headerVehicleCountByOfferId.set(offerId, vehicleCount);
					const vidRaw = (r as any).vehicle_id;
					if (typeof vidRaw === "string" && vidRaw) headerVehicleByOfferId.set(offerId, vidRaw);
				}
				if (vehicleCount > 0) totalVehiclesPrepared += vehicleCount;
			}
		}

		const dealerRowsRes = await fetchDealerPricesByOfferIds(supabase, nonDraftOfferIds);
		if (dealerRowsRes.error) {
			return NextResponse.json(
				{ ok: false, error: dealerRowsRes.error, latencyMs: Date.now() - startedAt },
				{ status: 500 },
			);
		}

		const dealerRowsByOfferId = new Map<string, OfferDealerPriceRow[]>();
		for (const row of dealerRowsRes.rows) {
			const offerId = typeof row.offer_id === "string" ? row.offer_id : "";
			if (!offerId) continue;
			const rows = dealerRowsByOfferId.get(offerId) ?? [];
			rows.push(row);
			dealerRowsByOfferId.set(offerId, rows);
		}

		// Brand demand: prefer the vehicles named on the rows, since the offer
		// header only mirrors the primary one.
		for (const offerId of nonDraftOfferIds) {
			const rows = dealerRowsByOfferId.get(offerId) ?? [];
			const countByVehicle = new Map<string, number>();

			for (const row of rows) {
				const rowVehicleId = typeof row.vehicle_id === "string" ? row.vehicle_id : "";
				if (!rowVehicleId) continue;
				// Every row of one vehicle repeats that vehicle's count.
				const rowCount = Math.max(0, Math.trunc(toNumber(row.vehicle_count) ?? 0));
				countByVehicle.set(rowVehicleId, Math.max(countByVehicle.get(rowVehicleId) ?? 0, rowCount));
			}

			if (countByVehicle.size === 0) {
				const headerVehicleId = headerVehicleByOfferId.get(offerId) ?? "";
				const headerCount = headerVehicleCountByOfferId.get(offerId);
				if (headerVehicleId && typeof headerCount === "number" && headerCount > 0) {
					countByVehicle.set(headerVehicleId, headerCount);
				}
			}

			for (const [vehicleId, count] of countByVehicle) {
				if (count <= 0) continue;
				vehicleCountByVehicleId.set(
					vehicleId,
					(vehicleCountByVehicleId.get(vehicleId) ?? 0) + count,
				);
			}
		}

		// One offer can recommend several dealers — one per vehicle it covers.
		const resolvedDealerRows = approvedOfferIds
			.flatMap((offerId) => {
				const rows = dealerRowsByOfferId.get(offerId) ?? [];
				const approvedSelection = approvedSelectionByOfferId.get(offerId) ?? null;

				/** Alınan adet; seçim yoksa satırın kendi adedi geçerli. */
				function approvedCountForRow(row: OfferDealerPriceRow): number {
					const rowCount = Math.max(0, Math.trunc(toNumber(row.vehicle_count) ?? 0));
					if (!approvedSelection) return rowCount;
					const vehicleId = typeof row.vehicle_id === "string" ? row.vehicle_id : "";
					if (!vehicleId) return 0;
					return Math.min(rowCount || Infinity, approvedSelection.get(vehicleId) ?? 0);
				}

				const selectedRows = rows.filter(
					(row) =>
						row.is_selected === true &&
						typeof row.dealer_id === "string" &&
						row.dealer_id &&
						// Alınmayan araca ait bayi satış yapmış sayılmaz.
						(!approvedSelection || approvedCountForRow(row) > 0),
				);

				const cheapestRow = rows
					.filter((row) => typeof row.dealer_id === "string" && row.dealer_id)
					.sort((a, b) => {
						const aPrice = toNumber(a.dealer_price);
						const bPrice = toNumber(b.dealer_price);
						if (typeof aPrice === "number" && typeof bPrice === "number") return aPrice - bPrice;
						if (typeof aPrice === "number") return -1;
						if (typeof bPrice === "number") return 1;
						return 0;
					})[0];

				const resolvedRows = selectedRows.length
					? selectedRows
					: cheapestRow
						? [cheapestRow]
						: [];

				const offerVehicleCount = approvedVehicleCountByOfferId.get(offerId) ?? 0;

				return resolvedRows.map((row) => ({
					offerId,
					dealerId: typeof row.dealer_id === "string" ? row.dealer_id : "",
					// Credit the dealer only with the vehicle they were picked for,
					// and only with the quantity the customer actually bought.
					vehicleCount: (() => {
						const own = approvedCountForRow(row);
						if (own > 0) return own;
						// Seçim varken sıfır çıkması "bu araç alınmadı" demektir;
						// eski davranışa düşüp teklifin tamamını yazmamalıyız.
						if (approvedSelection) return 0;
						return resolvedRows.length === 1 ? offerVehicleCount : 0;
					})(),
				}));
			})
			.filter((row) => Boolean(row.dealerId));

		const selectedDealerIds = Array.from(
			new Set(
				resolvedDealerRows
					.map((row) => row.dealerId)
					.filter(Boolean),
			),
		);

		let topDealers: Array<{
			dealerId: string;
			dealerName: string;
			brand: string | null;
			city: string | null;
			approvedOffers: number;
			approvedVehicles: number;
		}> = [];

		if (selectedDealerIds.length) {
			const dealersRes = await supabase
				.from("dealers")
				.select("id,dealer_name,brand,city")
				.in("id", selectedDealerIds);

			if (dealersRes.error) {
				return NextResponse.json(
					{ ok: false, error: dealersRes.error.message, latencyMs: Date.now() - startedAt },
					{ status: 500 },
				);
			}

			const dealerMetaById = new Map<string, { dealerName: string; brand: string | null; city: string | null }>();
			for (const dealer of (dealersRes.data ?? []) as Array<Record<string, unknown>>) {
				const id = typeof dealer.id === "string" ? dealer.id : "";
				if (!id) continue;
				const dealerName =
					(typeof dealer.dealer_name === "string" && dealer.dealer_name.trim()) || "Bayi";
				const brand = typeof dealer.brand === "string" && dealer.brand.trim() ? dealer.brand.trim() : null;
				const city = typeof dealer.city === "string" && dealer.city.trim() ? dealer.city.trim() : null;
				dealerMetaById.set(id, { dealerName, brand, city });
			}

			const aggregate = new Map<string, { approvedOffers: number; approvedVehicles: number }>();
			for (const row of resolvedDealerRows) {
				const dealerId = row.dealerId;
				const offerId = row.offerId;
				if (!dealerId || !offerId) continue;
				const current = aggregate.get(dealerId) ?? { approvedOffers: 0, approvedVehicles: 0 };
				current.approvedOffers += 1;
				current.approvedVehicles += row.vehicleCount;
				aggregate.set(dealerId, current);
			}

			topDealers = Array.from(aggregate.entries())
				.map(([dealerId, value]) => {
					const meta = dealerMetaById.get(dealerId);
					return {
						dealerId,
						dealerName: meta?.dealerName ?? "Bayi",
						brand: meta?.brand ?? null,
						city: meta?.city ?? null,
						approvedOffers: value.approvedOffers,
						approvedVehicles: value.approvedVehicles,
					};
				})
				.sort((a, b) =>
					b.approvedVehicles - a.approvedVehicles ||
					b.approvedOffers - a.approvedOffers ||
					a.dealerName.localeCompare(b.dealerName, "tr")
				);
		}

		// Brand-level demand (sum of vehicle_count per brand for non-draft offers).
		const vehicleIds = Array.from(vehicleCountByVehicleId.keys());
		let topBrands: Array<{ brandKey: string; brandLabel: string; vehicleCount: number }> = [];
		if (vehicleIds.length) {
			const vehiclesRes = await supabase
				.from("vehicles")
				.select("id,brand")
				.in("id", vehicleIds);

			if (vehiclesRes.error) {
				return NextResponse.json(
					{ ok: false, error: vehiclesRes.error.message, latencyMs: Date.now() - startedAt },
					{ status: 500 },
				);
			}

			const byBrandKey = new Map<string, { label: string; vehicles: number }>();
			for (const v of (vehiclesRes.data ?? []) as Array<{ id?: unknown; brand?: unknown }>) {
				const id = typeof v.id === "string" ? v.id : "";
				if (!id) continue;
				const count = vehicleCountByVehicleId.get(id) ?? 0;
				if (!count) continue;
				const rawBrand = typeof v.brand === "string" ? v.brand.trim() : "";
				const key = brandKey(rawBrand) || "DIGER";
				const label = rawBrand || "Diğer";
				const prev = byBrandKey.get(key);
				byBrandKey.set(key, {
					label: prev?.label ?? label,
					vehicles: (prev?.vehicles ?? 0) + count,
				});
			}

			topBrands = Array.from(byBrandKey.entries())
				.map(([key, value]) => ({ brandKey: key, brandLabel: value.label, vehicleCount: value.vehicles }))
				.sort((a, b) => b.vehicleCount - a.vehicleCount);
		}

		const approvalRate = totalOffers > 0 ? approvedOffers / totalOffers : 0;

		// Series: month-based offer counts starting from 2025-09.
		const seriesStart = new Date(Date.UTC(2025, 8, 1)); // 2025-09-01
		const now = new Date();
		const currentMonthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
		const nextMonthStart = new Date(Date.UTC(currentMonthStart.getUTCFullYear(), currentMonthStart.getUTCMonth() + 1, 1));

		const startDate = toIsoDateUTC(seriesStart);
		const endDate = toIsoDateUTC(currentMonthStart);

		const seriesRes = await supabase
			.from("offers")
			.select("status,offer_date,created_at,vehicle_count")
			.gte("created_at", `${startDate}T00:00:00.000Z`)
			.lt("created_at", `${toIsoDateUTC(nextMonthStart)}T00:00:00.000Z`)
			.order("created_at", { ascending: true });

		if (seriesRes.error) {
			return NextResponse.json(
				{ ok: false, error: seriesRes.error.message, latencyMs: Date.now() - startedAt },
				{ status: 500 },
			);
		}

		const byMonth = new Map<
			string,
			{
				offers: number;
				approved: number;
				vehicles: number;
				approvedVehicles: number;
			}
		>();
		{
			const cursor = new Date(seriesStart);
			while (cursor <= currentMonthStart) {
				const y = cursor.getUTCFullYear();
				const m = cursor.getUTCMonth() + 1;
				const key = `${y}-${String(m).padStart(2, "0")}`;
				byMonth.set(key, { offers: 0, approved: 0, vehicles: 0, approvedVehicles: 0 });
				cursor.setUTCMonth(cursor.getUTCMonth() + 1);
			}
		}

		for (const r of (seriesRes.data ?? []) as OfferRow[]) {
			const offerDateRaw = (r as any).offer_date;
			const offerDate =
				typeof offerDateRaw === "string" && offerDateRaw.trim()
					? offerDateRaw.slice(0, 10)
					: "";
			const createdAtRaw = r.created_at;
			const createdAt =
				typeof createdAtRaw === "string" && createdAtRaw.trim()
					? createdAtRaw.slice(0, 10)
					: "";
			// Tarih bazlı raporlama için öncelik: offer_date > created_at.
			const day = offerDate || createdAt;
			const monthKey = day ? day.slice(0, 7) : ""; // YYYY-MM
			const bucket = byMonth.get(monthKey);
			if (!bucket) continue;

			bucket.offers += 1;
			const status = typeof r.status === "string" ? r.status.trim().toLowerCase() : "";
			const vc = toNumber(r.vehicle_count);
			const vehicleCount = typeof vc === "number" ? Math.max(0, Math.trunc(vc)) : 0;
			bucket.vehicles += vehicleCount;
			if (status === "approved") {
				bucket.approved += 1;
				bucket.approvedVehicles += vehicleCount;
			}
		}

		const sortedMonths = Array.from(byMonth.entries()).sort((a, b) =>
			a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0,
		);

		const points = sortedMonths.map(([date, v]) => ({ date, offers: v.offers, approved: v.approved }));
		const vehiclesByMonth = sortedMonths.map(([month, v]) => ({
			month,
			offers: v.offers,
			approvedOffers: v.approved,
			vehicles: v.vehicles,
			approvedVehicles: v.approvedVehicles,
		}));

		return NextResponse.json({
			ok: true,
			totals: {
				totalVehiclesPrepared,
				totalOffers,
				approvedOffers,
				approvedVehicles: approvedVehiclesTotal,
				sentOffers,
				rejectedOffers,
			},
			ratios: {
				approvalRate,
			},
			series: {
				days: points.length,
				startDate,
				endDate,
				points,
			},
			vehiclesByMonth,
			brandDemand: {
				totalBrands: topBrands.length,
				items: topBrands,
			},
			topDealers: {
				totalDealers: topDealers.length,
				items: topDealers,
			},
			latencyMs: Date.now() - startedAt,
		});
	} catch (e) {
		return NextResponse.json(
			{
				ok: false,
				error: e instanceof Error ? e.message : "Unknown error",
				latencyMs: Date.now() - startedAt,
			},
			{ status: 500 },
		);
	}
}
