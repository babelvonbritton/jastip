# Omzet

Tampilan Omzet, Profit, dan Mutasi: ringkasan pemasukan dan keuntungan
dari pesanan. Rumus lama: profit = harga jual - modal + biaya tambahan +
ongkir bersih.

Jangkar lama: `goScreen('profit')`, layar `screen-profit`.

Status: diport di v0.4.0 (`OmzetScreen.tsx`, logika murni di
`src/lib/omzet/profit.ts`, tes di `tests/omzet-profit.test.ts`).
Profit (Invoice Ini / Per Batch / Per Bulan / Semua), Operasional
(Per Bulan / Per Batch + Fee 15% per batch), Mutasi (rentang + filter +
Export CSV). Biaya ops tersimpan di meta (`meta.ops` / `meta.opsBatch`)
via `OrdersStore.saveOps`.
