import { ApiJsonPreview } from "../_components/ApiJsonPreview";
import { VehiclePricesPanel } from "./VehiclePricesPanel";

export default function Page() {
  return (
    <main style={{ padding: 16, fontSize: 14, lineHeight: 1.35 }}>
      <h1 style={{ margin: 0, fontSize: 20, letterSpacing: "-0.01em" }}>Araçlar</h1>

      <VehiclePricesPanel />

      <details style={{ marginTop: 18 }}>
        <summary style={{ cursor: "pointer", color: "#374151" }}>Debug JSON</summary>
        <div style={{ marginTop: 10 }}>
          <h3 style={{ margin: "0 0 8px", fontSize: 14 }}>Araçlar (raw)</h3>
          <ApiJsonPreview endpoint="/api/vehicles?limit=50" />
          <h3 style={{ margin: "16px 0 8px", fontSize: 14 }}>Fiyatlar (raw)</h3>
          <ApiJsonPreview endpoint="/api/vehicle-prices?limit=50" />
        </div>
      </details>
    </main>
  );
}

