import { OfferDetail } from "./OfferDetail";

export async function generateMetadata({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = (await searchParams) ?? {};
  const t = sp.title;
  const rawTitle = typeof t === "string" ? t : Array.isArray(t) ? t[0] : "";
  const title = rawTitle.trim() || "Teklif";

  return {
    title,
  };
}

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

  // `?title=` is read by generateMetadata above, to give the tab a name before the
  // client renders. It deliberately does NOT reach OfferDetail: the PDF file name is
  // computed from the offer's own data, so a stale link cannot dictate it.
  // OfferDetail kendi sayfa kabını (panelUi .page) çizer: kenar boşluğu ve tema oradan.
  return (
    <main>
      <OfferDetail id={id} printMode="page" autoPrint={autoPrint} onePage={onePage} />
    </main>
  );
}
