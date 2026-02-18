import { LeaseBuyReportDetail } from "./LeaseBuyReportDetail";

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const sp = (await searchParams) ?? {};

  const ap = sp.autoprint;
  const autoPrint = ap === "1" || (Array.isArray(ap) && ap[0] === "1");

  const op = sp.onepage;
  const onePage = op === "1" || (Array.isArray(op) && op[0] === "1");

  const t = sp.title;
  const desiredTitle = typeof t === "string" ? t : Array.isArray(t) ? t[0] : undefined;

  return (
    <main style={{ padding: 16, fontSize: 14, lineHeight: 1.35 }}>
      <LeaseBuyReportDetail id={id} autoPrint={autoPrint} onePage={onePage} desiredTitle={desiredTitle} />
    </main>
  );
}
