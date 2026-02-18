import { NextResponse } from "next/server";

import { createSupabaseClient } from "@/lib/supabase/client";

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
	status?: unknown;
	vehicle_count?: unknown;
	created_at?: unknown;
	offer_date?: unknown;
};

async function fetchAllOffersForTotals(
	supabase: ReturnType<typeof createSupabaseClient>,
): Promise<{ rows: OfferRow[]; error: string | null }> {
	const pageSize = 1000;
	const maxPages = 200; // safety: up to 200k rows

	const rows: OfferRow[] = [];

	for (let page = 0; page < maxPages; page += 1) {
		const from = page * pageSize;
		const to = from + pageSize - 1;

		const { data, error } = await supabase
			.from("offers")
			.select("status,vehicle_count")
			.order("created_at", { ascending: false })
			.range(from, to);

		if (error) return { rows: [], error: error.message };

		const batch = (data ?? []) as OfferRow[];
		rows.push(...batch);
		if (batch.length < pageSize) break;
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

		for (const r of totalsRes.rows) {
			totalOffers += 1;
			const status = typeof r.status === "string" ? r.status.trim().toLowerCase() : "";

			if (status === "approved") {
				approvedOffers += 1;
				const vc = toNumber(r.vehicle_count);
				if (typeof vc === "number") approvedVehiclesTotal += Math.max(0, Math.trunc(vc));
			}
			if (status === "sent") sentOffers += 1;
			if (status === "rejected") rejectedOffers += 1;

			// “Bugüne kadar görüşülen” için draft hariç (sent/approved/rejected) araç adetini topluyoruz.
			if (status === "sent" || status === "approved" || status === "rejected") {
				const vc = toNumber(r.vehicle_count);
				if (typeof vc === "number") totalVehiclesPrepared += Math.max(0, Math.trunc(vc));
			}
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
