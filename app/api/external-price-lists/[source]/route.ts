import { NextResponse } from "next/server";

import { extractPricesFromHtml } from "@/lib/externalPriceLists/parse";
import { getExternalPriceSource } from "@/lib/externalPriceLists/sources";

function withDefaultHeaders(init?: RequestInit): RequestInit {
  const headers = new Headers(init?.headers);
  if (!headers.has("user-agent")) {
    headers.set(
      "user-agent",
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36",
    );
  }
  if (!headers.has("accept")) {
    headers.set("accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8");
  }
  if (!headers.has("accept-language")) {
    headers.set("accept-language", "tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7");
  }
  return { ...init, headers };
}

export async function GET(
  req: Request,
  { params }: { params: Promise<{ source: string }> },
) {
  const startedAt = Date.now();
  const fetchedAt = new Date().toISOString();
  const { source: sourceId } = await params;

  const source = getExternalPriceSource(sourceId);
  if (!source) {
    return NextResponse.json(
      { ok: false, error: "Unknown source", latencyMs: Date.now() - startedAt },
      { status: 404 },
    );
  }

  if (source.type === "pdf") {
    return NextResponse.json(
      {
        ok: false,
        error: "PDF kaynakları için parsing henüz eklenmedi.",
        source,
        latencyMs: Date.now() - startedAt,
      },
      { status: 400 },
    );
  }

  try {
    const res = await fetch(source.url, withDefaultHeaders({ cache: "no-store" }));
    if (!res.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: `Fetch failed: HTTP ${res.status}`,
          source,
          latencyMs: Date.now() - startedAt,
        },
        { status: 502 },
      );
    }

    const contentType = res.headers.get("content-type") || "";
    const html = await res.text();

    const items = extractPricesFromHtml(html);

    return NextResponse.json({
      ok: true,
      source,
      contentType,
      bytes: Buffer.byteLength(html, "utf8"),
      itemCount: items.length,
      items,
      fetchedAt,
      latencyMs: Date.now() - startedAt,
    });
  } catch (e) {
    return NextResponse.json(
      {
        ok: false,
        error: e instanceof Error ? e.message : "Unknown error",
        source,
        latencyMs: Date.now() - startedAt,
      },
      { status: 500 },
    );
  }
}
