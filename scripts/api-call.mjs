const args = process.argv.slice(2);

function usage() {
  console.error('Usage: node scripts/api-call.mjs <METHOD> <URL> [JSON_BODY]');
  process.exit(2);
}

const method = (args[0] || '').toUpperCase();
const url = args[1];
const jsonBody = args[2];

if (!method || !url) usage();

const hasBody = method !== 'GET' && method !== 'HEAD' && jsonBody != null;

let body;
if (hasBody) {
  try {
    // Normalize + validate JSON early.
    body = JSON.stringify(JSON.parse(jsonBody));
  } catch (e) {
    console.error('Invalid JSON_BODY:', e?.message || e);
    process.exit(2);
  }
}

const startedAt = Date.now();

try {
  const res = await fetch(url, {
    method,
    headers: {
      ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
    },
    body: hasBody ? body : undefined,
  });

  const text = await res.text();
  const latencyMs = Date.now() - startedAt;

  // Print status to stderr so stdout can be piped to jq/etc.
  console.error(`${method} ${url} -> ${res.status} (${latencyMs}ms)`);

  if (text) {
    // Pretty-print JSON if possible.
    try {
      const parsed = JSON.parse(text);
      console.log(JSON.stringify(parsed, null, 2));
    } catch {
      console.log(text);
    }
  }

  if (!res.ok) process.exit(1);
} catch (e) {
  console.error(`${method} ${url} -> NETWORK ERROR`);
  console.error(e?.stack || e);
  process.exit(1);
}
