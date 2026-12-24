import "fake-indexeddb/auto";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { parseLegacyBackup } from "@/lib/backup/legacy";
import { buildEnvelope, parseTransferFile } from "@/lib/export-import/format";
import { JastipDatabase } from "@/lib/db/index";
import { OrdersStore } from "@/lib/orders/store";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=",
  "base64",
);
const BACKUP = JSON.stringify({ orders: [], products: [], trash: [] });
const PRODUK_JSON = buildEnvelope("produk", [
  {
    id: 1, code: "SK-1", name: "Produk", currency: "jpy", jpy: 100, idr: 0,
    hargaBeli: 100, kursBeli: 0, weight: 10, note: "", image: "SK-1.png",
  },
]);

interface RawEntry {
  name: string;
  data: string | Uint8Array;
  extAttrs?: number;
  madeBy?: number;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const b of bytes) crc = CRC_TABLE[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

// Stored-method ZIP with full control over names and external attributes.
function rawZip(entries: RawEntry[]): Uint8Array {
  const encoder = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const data =
      typeof entry.data === "string" ? encoder.encode(entry.data) : entry.data;
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x800, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    locals.push(new Uint8Array(local.buffer), name, data);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, entry.madeBy ?? (3 << 8) | 20, true);
    central.setUint16(6, 20, true);
    central.setUint16(8, 0x800, true);
    central.setUint32(16, crc, true);
    central.setUint32(20, data.length, true);
    central.setUint32(24, data.length, true);
    central.setUint16(28, name.length, true);
    central.setUint32(38, entry.extAttrs ?? 0o100644 << 16, true);
    central.setUint32(42, offset, true);
    centrals.push(new Uint8Array(central.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const cdSize = centrals.reduce((sum, part) => sum + part.length, 0);
  const eocd = new DataView(new ArrayBuffer(22));
  eocd.setUint32(0, 0x06054b50, true);
  eocd.setUint16(8, entries.length, true);
  eocd.setUint16(10, entries.length, true);
  eocd.setUint32(12, cdSize, true);
  eocd.setUint32(16, offset, true);
  const parts = [...locals, ...centrals, new Uint8Array(eocd.buffer)];
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

const asBlob = (bytes: Uint8Array) => new Blob([bytes as BlobPart]);

describe("backup ZIP inspection", () => {
  it("accepts a plain backup.json archive", async () => {
    const data = await parseLegacyBackup(
      rawZip([{ name: "backup.json", data: BACKUP }]),
    );
    expect(data.orders).toEqual([]);
  });

  it.each([
    "evil.exe",
    "worker.js",
    "script.html",
    "payload.bin",
    "run.sh",
    "lib.wasm",
    "nested.zip",
    "archive.tar.gz",
    ".hidden",
    ".DS_Store",
    "__MACOSX/._backup.json",
    "images/photo.jpg",
    "backup.json.js",
    "notes.txt",
  ])("rejects backup ZIP containing %s", async (extra) => {
    const bytes = rawZip([
      { name: "backup.json", data: BACKUP },
      { name: extra, data: "x" },
    ]);
    await expect(parseLegacyBackup(bytes)).rejects.toThrow(
      "tidak seharusnya ada",
    );
  });

  it.each([
    "../backup.json",
    "/backup.json",
    "C:/backup.json",
    "folder\\backup.json",
    "a/../../backup.json",
  ])("rejects traversal entry %s", async (name) => {
    const bytes = rawZip([
      { name: "backup.json", data: BACKUP },
      { name, data: BACKUP },
    ]);
    await expect(parseLegacyBackup(bytes)).rejects.toThrow(
      "tidak seharusnya ada",
    );
  });

  it("rejects duplicate entries", async () => {
    const bytes = rawZip([
      { name: "backup.json", data: BACKUP },
      { name: "backup.json", data: BACKUP },
    ]);
    await expect(parseLegacyBackup(bytes)).rejects.toThrow(
      "tidak seharusnya ada",
    );
  });

  it("rejects a symlink entry", async () => {
    const bytes = rawZip([
      { name: "backup.json", data: "/etc/passwd", extAttrs: 0o120777 << 16 },
    ]);
    await expect(parseLegacyBackup(bytes)).rejects.toThrow(
      "tidak seharusnya ada",
    );
  });

  it("rejects binary content in backup.json", async () => {
    const bytes = rawZip([
      { name: "backup.json", data: new Uint8Array([0x4d, 0x5a, 0x90, 0x00]) },
    ]);
    await expect(parseLegacyBackup(bytes)).rejects.toThrow(
      "tidak seharusnya ada",
    );
  });

  it.each([
    "data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+",
    "data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==",
    "data:image/png;base64,/9j/4AAQSkZJRgABAQAAAQABAAD",
    "javascript:alert(1)",
    "https://example.com/x.svg",
  ])("rejects unsafe inline image %s", async (img) => {
    const backup = JSON.stringify({
      orders: [{ id: 1, img, payments: [] }],
      products: [],
      trash: [],
    });
    const bytes = rawZip([{ name: "backup.json", data: backup }]);
    await expect(parseLegacyBackup(bytes)).rejects.toThrow("tidak aman");
  });

  it("rejects an SVG logo in backup meta", async () => {
    const backup = JSON.stringify({
      orders: [],
      products: [],
      trash: [],
      meta: { logoData: "data:image/svg+xml;base64,PHN2Zz4=" },
    });
    const bytes = rawZip([{ name: "backup.json", data: backup }]);
    await expect(parseLegacyBackup(bytes)).rejects.toThrow("tidak aman");
  });
});

describe("transfer ZIP inspection", () => {
  const legit: RawEntry[] = [
    { name: "produk.json", data: PRODUK_JSON },
    { name: "produk.csv", data: "id,code\r\n" },
    { name: "images/", data: "", extAttrs: 0o040755 << 16 },
    { name: "images/SK-1.png", data: PNG },
  ];

  it("accepts a legit produk ZIP with a real PNG", async () => {
    const parsed = await parseTransferFile(asBlob(rawZip(legit)), "produk");
    expect(parsed.records).toHaveLength(1);
    expect(parsed.images.get("SK-1.png")).toContain("data:image/png");
  });

  it.each([
    "worker.js",
    "evil.exe",
    "page.html",
    "images/evil.svg",
    "images/photo.jpg.exe",
    "images/photo.exe.jpg",
    "images/.hidden.png",
    "images/sub/photo.png",
    "nested.zip",
    ".DS_Store",
    "__MACOSX/._produk.json",
    "readme.md",
  ])("rejects produk ZIP containing %s", async (extra) => {
    const bytes = rawZip([...legit, { name: extra, data: "x" }]);
    await expect(parseTransferFile(asBlob(bytes), "produk")).rejects.toThrow(
      "tidak seharusnya ada",
    );
  });

  it("rejects images inside a customer ZIP", async () => {
    const bytes = rawZip([
      {
        name: "customer.json",
        data: buildEnvelope("customer", []),
      },
      { name: "images/SK-1.png", data: PNG },
    ]);
    await expect(parseTransferFile(asBlob(bytes), "customer")).rejects.toThrow(
      "tidak seharusnya ada",
    );
  });

  it("rejects an executable renamed as a product image", async () => {
    const bytes = rawZip([
      { name: "produk.json", data: PRODUK_JSON },
      { name: "images/SK-1.png", data: new Uint8Array([0x4d, 0x5a, 0x90, 0, 3, 0]) },
    ]);
    await expect(parseTransferFile(asBlob(bytes), "produk")).rejects.toThrow(
      "tidak sesuai formatnya",
    );
  });

  it("rejects script text renamed as a product image", async () => {
    const bytes = rawZip([
      { name: "produk.json", data: PRODUK_JSON },
      { name: "images/SK-1.png", data: "<svg onload=alert(1)>" },
    ]);
    await expect(parseTransferFile(asBlob(bytes), "produk")).rejects.toThrow(
      "tidak sesuai formatnya",
    );
  });

  it("rejects binary content in the JSON and CSV slots", async () => {
    const binary = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03]);
    await expect(
      parseTransferFile(
        asBlob(rawZip([{ name: "produk.json", data: binary }])),
        "produk",
      ),
    ).rejects.toThrow("tidak seharusnya ada");
    await expect(
      parseTransferFile(
        asBlob(
          rawZip([
            { name: "produk.json", data: PRODUK_JSON },
            { name: "produk.csv", data: binary },
            { name: "images/SK-1.png", data: PNG },
          ]),
        ),
        "produk",
      ),
    ).rejects.toThrow("tidak seharusnya ada");
  });

  it("rejects a bare binary file offered as CSV/JSON", async () => {
    const blob = asBlob(new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03]));
    await expect(parseTransferFile(blob, "customer")).rejects.toThrow(
      "bukan teks JSON/CSV",
    );
  });

  it("leaves store data untouched when import is refused", async () => {
    const db = new JastipDatabase(`jastip-zip-inspect-${Date.now()}`);
    await db.open();
    const store = OrdersStore.create(db);
    await store.saveBuyer({
      editId: null, name: "Pembeli A", city: "", wa: "", note: "",
    });
    const zip = new JSZip();
    zip.file("customer.json", buildEnvelope("customer", []));
    zip.file("worker.js", "fetch('https://example.com')");
    const blob = await zip.generateAsync({ type: "blob" });
    await expect(
      store.previewImport(
        "customer",
        new File([blob], "customer-byshu-20261224.zip"),
      ),
    ).rejects.toThrow("tidak seharusnya ada");
    expect((await store.loadFull()).buyers).toHaveLength(1);
    await db.delete();
  });
});
