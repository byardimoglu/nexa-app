import ui from "@/app/_components/panelUi.module.css";

/**
 * Taslak durumlarının ekrandaki adı ve çipi. Liste ve detay sayfası aynı eşlemeyi
 * kullanır; renkler "Taslaklar ve teklifler" tasarımındaki durum çipleridir.
 */

export type ResearchStatusKey = "draft" | "in_progress" | "completed" | "converted" | "other";

export function researchStatusKey(status: unknown): ResearchStatusKey {
  const s = typeof status === "string" ? status.trim().toLowerCase() : "";
  if (s === "draft" || s === "in_progress" || s === "completed" || s === "converted") return s;
  return "other";
}

export function researchStatusLabel(status: unknown): string {
  const raw = typeof status === "string" ? status : "";
  switch (researchStatusKey(status)) {
    case "draft":
      return "Taslak";
    case "in_progress":
      return "Devam ediyor";
    case "completed":
      return "Tamamlandı";
    case "converted":
      return "Teklife çevrildi";
    default:
      return raw || "-";
  }
}

/** `ui.status` + tone class for the status chip. */
export function researchStatusClass(status: unknown): string {
  const key = researchStatusKey(status);
  const tone =
    key === "completed" || key === "converted"
      ? ui.statusSold
      : key === "other"
        ? ui.statusRejected
        : ui.statusDraft;
  return `${ui.status} ${tone}`;
}

/** "Kurumsal" / "Bireysel" from the customer record, empty when unknown. */
export function customerKindLabel(customer: unknown): string {
  if (!customer || typeof customer !== "object") return "";
  const c = customer as Record<string, unknown>;
  const type = typeof c.type === "string" ? c.type : "";
  if (type === "corporate") return "Kurumsal";
  if (type === "individual") return "Bireysel";
  return typeof c.company_name === "string" && c.company_name ? "Kurumsal" : "";
}
