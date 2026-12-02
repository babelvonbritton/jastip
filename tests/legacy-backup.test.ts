import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import {
  base64ToUint8Array,
  buildLegacyBackup,
  legacyBackupFilename,
  parseLegacyBackup,
  parseLegacyBackupJson,
  parseLegacyBackupText,
  zipToBase64,
} from "@/lib/backup/legacy";
import type { LegacyBackupData } from "@/lib/db/types";

const IMG = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD";
const PROOF = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD";

function fixture(): LegacyBackupData {
  return {
    orders: [
      {
        id: "B-401",
        code: "B-401",
        buyerName: "Sarah",
        city: "Surabaya",
        status: "UNPURCHASED",
        img: IMG,
        payments: [
          { id: "P-1", amount: 500000, hasProof: true, proofImg: PROOF },
          { id: "P-2", amount: 250000, hasProof: false },
        ],
      },
      {
        id: "B-402",
        code: "B-402",
        buyerName: "Andi",
        city: "Jakarta",
        status: "PURCHASED",
        img: "",
        payments: [],
      },
    ],
    products: [{ id: "PR-1", name: "Tas kanvas", price: 350000, img: IMG }],
    trash: [
      {
        id: "T-1",
        kind: "order",
        data: {
          id: "B-399",
          buyerName: "Lama",
          img: IMG,
          payments: [{ id: "P-9", amount: 100000, hasProof: true, proofImg: PROOF }],
        },
      },
      {
        id: "T-2",
        kind: "product",
        data: { id: "PR-9", name: "Dompet lama", img: IMG },
      },
    ],
    invoices: [{ id: "INV-1", number: "INV161", buyerName: "Sarah" }],
    buyers: [{ id: "BY-1", name: "Sarah", city: "Surabaya" }],
    folders: [{ id: "F-1", name: "Jepang 2026" }],
    settings: { lastBackup: "2026-12-02T15:00:00.000Z" },
  };
}

// Reads the compression method of every central-directory entry in a ZIP.
// DEFLATE is method 8; the archive never stores backup.json uncompressed.
function centralDirectoryMethods(bytes: Uint8Array): number[] {
  const methods: number[] = [];
  for (let i = 0; i + 12 < bytes.length; i += 1) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x01 &&
      bytes[i + 3] === 0x02
    ) {
      methods.push(bytes[i + 10] | (bytes[i + 11] << 8));
    }
  }
  return methods;
}

describe("legacy backup format", () => {
  it("round-trips export to import with identical content", async () => {
    const data = fixture();
    const { blob, filename } = await buildLegacyBackup(data, {
      date: new Date(2026, 11, 2, 23, 30, 15),
    });
    expect(filename).toBe("Jastip_Backup_20261202_233015.zip");
    const parsed = await parseLegacyBackup(new Uint8Array(await blob.arrayBuffer()));
    expect(JSON.stringify(parsed)).toBe(JSON.stringify(data));
  });

  it("parses a ZIP shaped like the old app output", async () => {
    const data = fixture();
    const zip = new JSZip();
    zip.file("backup.json", JSON.stringify(data), {
      compression: "DEFLATE",
      compressionOptions: { level: 9 },
    });
    const bytes = await zip.generateAsync({
      type: "uint8array",
      compression: "DEFLATE",
      compressionOptions: { level: 9 },
    });
    expect(await parseLegacyBackup(bytes)).toEqual(data);
  });

  it("stores backup.json DEFLATE-compressed, never uncompressed", async () => {
    const { blob } = await buildLegacyBackup(fixture());
    const methods = centralDirectoryMethods(new Uint8Array(await blob.arrayBuffer()));
    expect(methods).toHaveLength(1);
    expect(methods[0]).toBe(8);
  });

  it("strips images in the TanpaFoto variant and keeps the rest", async () => {
    const data = fixture();
    const { blob, filename } = await buildLegacyBackup(data, { noImages: true });
    expect(filename).toMatch(/^Jastip_Backup_TanpaFoto_\d{8}_\d{6}\.zip$/);
    const parsed = await parseLegacyBackup(new Uint8Array(await blob.arrayBuffer()));
    expect(parsed.orders[0].img).toBe("");
    expect(parsed.orders[0].payments?.[0].proofImg).toBe("");
    expect(parsed.products[0].img).toBe("");
    expect(parsed.trash[0].data.img).toBe("");
    expect(parsed.orders[0].buyerName).toBe("Sarah");
    expect(parsed.orders[1]).toEqual(data.orders[1]);
  });

  it("builds the filename from a fixed date", () => {
    expect(legacyBackupFilename(new Date(2026, 0, 5, 9, 4, 7))).toBe(
      "Jastip_Backup_20260105_090407.zip",
    );
    expect(legacyBackupFilename(new Date(2026, 0, 5, 9, 4, 7), true)).toBe(
      "Jastip_Backup_TanpaFoto_20260105_090407.zip",
    );
  });

  it("round-trips the ZIP as base64 text and parses pasted text", async () => {
    const data = fixture();
    const { blob } = await buildLegacyBackup(data);
    const text = await zipToBase64(blob);
    expect(base64ToUint8Array(text)).toEqual(new Uint8Array(await blob.arrayBuffer()));
    expect(await parseLegacyBackupText(text)).toEqual(data);
    expect(await parseLegacyBackupText(JSON.stringify(data))).toEqual(data);
  });

  it("rejects a ZIP without backup.json", async () => {
    const zip = new JSZip();
    zip.file("other.json", "{}");
    const bytes = await zip.generateAsync({ type: "uint8array" });
    await expect(parseLegacyBackup(bytes)).rejects.toThrow("backup.json");
  });

  it("rejects invalid JSON and a backup without orders", () => {
    expect(() => parseLegacyBackupJson("bukan json")).toThrow("JSON yang valid");
    expect(() => parseLegacyBackupJson(JSON.stringify({ products: [] }))).toThrow("orders");
    expect(() => parseLegacyBackupJson(JSON.stringify({ orders: [], products: "x" }))).toThrow(
      "products",
    );
  });
});
