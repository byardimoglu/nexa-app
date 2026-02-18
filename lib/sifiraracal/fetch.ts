export async function fetchHtml(url: string): Promise<string> {
  const res = await fetch(url, {
    method: "GET",
    // Some sites respond differently without UA.
    headers: {
      "user-agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      accept: "text/html,application/xhtml+xml,application/xml;q=0.9,text/xml;q=0.9,*/*;q=0.8",
      "accept-language": "tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7",
    },
    // Avoid Next cache in route handlers.
    cache: "no-store",
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Fetch failed (${res.status}) for ${url}${body ? `: ${body.slice(0, 200)}` : ""}`);
  }

  return res.text();
}
