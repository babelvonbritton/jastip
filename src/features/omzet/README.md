# Omzet

Tampilan Omzet, Profit, dan Mutasi: ringkasan pemasukan dan keuntungan
dari pesanan. Rumus lama: profit = harga jual - modal + biaya tambahan +
ongkir bersih.

Jangkar lama: `goScreen('profit')`, layar `screen-profit`.

Status: diport di v0.4.0 (`OmzetScreen.tsx`, logika murni di
`src/lib/omzet/profit.ts`, tes di `tests/omzet-profit.test.ts`).
Tampilan direstat di v0.5.0 mengikuti aplikasi lama (chip 2 kolom:
Total ¥ putih, Profit Kurs teal solid, Net Profit maroon solid;
kotak ringkasan maroon solid #431407 — tanpa gradien; kotak
operasional navy solid #1e293b; tab teks ala `.vtab`/`.stab` dengan
tab aktif kartu putih + teks maroon; thead tabel #fef3c7). Rumus
uang tidak berubah.
Profit (Invoice Ini / Per Batch / Per Bulan / Semua), Operasional
(Per Bulan / Per Batch + Fee 15% per batch), Mutasi (rentang + filter +
Export CSV). Biaya ops tersimpan di meta (`meta.ops` / `meta.opsBatch`)
via `OrdersStore.saveOps`.
