import { RentalOfferDetail } from "./RentalOfferDetail";

export async function generateMetadata({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = (await searchParams) ?? {};
  const t = sp.title;
  const rawTitle = typeof t === "string" ? t : Array.isArray(t) ? t[0] : "";

  return { title: rawTitle.trim() || "Kiralama Teklifi" };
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

  const t = sp.title;
  const desiredTitle = typeof t === "string" ? t : Array.isArray(t) ? t[0] : undefined;

  return (
    // Sayfa düzenini (kenar boşluğu, renkler) RentalOfferDetail kendisi kurar.
    <main>
      <RentalOfferDetail
        id={id}
        printMode="page"
        autoPrint={autoPrint}
        onePage={onePage}
        desiredTitle={desiredTitle}
      />
    </main>
  );
}
