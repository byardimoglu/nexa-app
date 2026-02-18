import { ApiJsonPreview } from "../_components/ApiJsonPreview";
import { ExternalPriceListsPanel } from "./ExternalPriceListsPanel";

export default function Page() {
  return (
    <main style={{ padding: 16, fontSize: 14, lineHeight: 1.35 }}>
      <h1 style={{ margin: 0, fontSize: 20, letterSpacing: "-0.01em" }}>Araçlar Kopya</h1>
      <p style={{ marginTop: 8, color: "rgba(17,24,39,0.7)", maxWidth: 980 }}>
        Bu sayfa, marka fiyat listesi linklerinden veri çekmek için kullanılacak. (SıfırAraçAl
        entegrasyonuna alternatif.)
      </p>

      <ExternalPriceListsPanel />

      <details style={{ marginTop: 18 }}>
        <summary style={{ cursor: "pointer", color: "#374151" }}>Debug JSON</summary>
        <div style={{ marginTop: 10 }}>
          <h3 style={{ margin: "0 0 8px", fontSize: 14 }}>Kaynaklar</h3>
          <ApiJsonPreview endpoint="/api/external-price-lists" />
        </div>
      </details>
    </main>
  );
}
