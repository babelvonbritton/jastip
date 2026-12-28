import { describe, expect, it } from "vitest";
import { captureInvoiceNoteTemplate } from "@/lib/orders/store";
import { DEFAULT_META, type InvoiceRef, type MetaRecord } from "@/lib/orders/types";
import { SHOP_SETTING_KEYS } from "@/lib/sync/types";

function meta(): MetaRecord {
  return structuredClone(DEFAULT_META);
}
function inv(note: string): InvoiceRef {
  return { note } as InvoiceRef;
}

describe("invoice note template settings capture", () => {
  it("captures the most used payment note from existing invoices into settings", () => {
    const m = meta();
    const used = "Transfer ke bank contoh 9988776655 a/n Toko";
    expect(captureInvoiceNoteTemplate(m, [inv(used), inv(used), inv("catatan lain")])).toBe(true);
    expect(m.settings.invoiceNoteTemplate).toBe(used);
    expect(m.settingsUpdatedAt).toBeTruthy();
  });

  it("never overwrites a template already in settings", () => {
    const m = meta();
    m.settings.invoiceNoteTemplate = "Template pilihan sendiri";
    expect(captureInvoiceNoteTemplate(m, [inv("Transfer 9988776655")])).toBe(false);
    expect(m.settings.invoiceNoteTemplate).toBe("Template pilihan sendiri");
  });

  it("stays empty when no invoice carries a payment note", () => {
    const m = meta();
    expect(captureInvoiceNoteTemplate(m, [inv(""), inv("terima kasih")])).toBe(false);
    expect(m.settings.invoiceNoteTemplate).toBe("");
  });

  it("syncs as a shared shop setting", () => {
    expect(SHOP_SETTING_KEYS).toContain("invoiceNoteTemplate");
  });
});
