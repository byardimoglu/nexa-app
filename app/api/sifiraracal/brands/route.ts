import { NextResponse } from "next/server";

import { fetchBrandSlugsFromSitemap } from "@/lib/sifiraracal/sitemap";

export async function GET() {
  const startedAt = Date.now();

  try {
    const slugs = await fetchBrandSlugsFromSitemap();

    return NextResponse.json({
      ok: true,
      count: slugs.length,
      data: slugs,
      latencyMs: Date.now() - startedAt,
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Unknown error",
        latencyMs: Date.now() - startedAt,
      },
      { status: 500 },
    );
  }
}
