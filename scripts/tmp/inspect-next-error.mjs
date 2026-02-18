const url = process.argv[2] || 'http://localhost:3000/api/health/supabase';
const res = await fetch(url, { cache: 'no-store' });
const html = await res.text();
console.log('status', res.status);

// Extract __NEXT_DATA__ JSON
const marker = 'id="__NEXT_DATA__" type="application/json">';
const i = html.indexOf(marker);
if (i < 0) {
  console.log('no __NEXT_DATA__ found');
  console.log(html.slice(0, 800));
  process.exit(0);
}
const j = html.indexOf('</script>', i);
const jsonText = html.slice(i + marker.length, j);
let data;
try {
  data = JSON.parse(jsonText);
} catch (e) {
  console.log('failed to parse __NEXT_DATA__');
  console.log(jsonText.slice(0, 800));
  process.exit(0);
}

const message = data?.err?.message || data?.props?.pageProps?.statusCode || '';
console.log('err.name', data?.err?.name || '');
console.log('err.message', typeof message === 'string' ? message : JSON.stringify(message));
