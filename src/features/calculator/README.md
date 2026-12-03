# Kalkulator Pesanan

Kalkulator gabungan tagihan (Order Calculator v18.11.2 di aplikasi
lama): pilih beberapa pesanan ke kanvas, susun dengan operator
(+ − × ÷, evaluasi mengikuti aturan matematika biasa — × dan ÷
lebih dulu), lalu bandingkan dengan dana customer yang dipegang.
Kanvas bersifat read-only: tidak pernah mengubah data pesanan.

Jangkar lama: `OrderCalculator` (layar `screen-calculator`, markup
L1686-1731, logika L5455+ di v18.16.9).

Status: diport di v0.5.0 (`CalculatorScreen.tsx`, logika murni di
`src/lib/calculator/evaluate.ts` dan `src/lib/calculator/orders.ts`,
tes di `tests/calculator.test.ts`). Nominal per pesanan memakai
`orderTotals` dari `src/lib/orders/money.ts`: mode "Tagihan total"
memakai total tagihan, mode "Sisa tagihan" memakai sisa (dibatasi
paling kecil Rp0, dan Rp0 bila invoice induknya lunas). Dana
customer dibandingkan dengan jumlah polos nominal terpilih (bukan
hasil operasi kanvas); dana kurang menampilkan peringatan "Dana
tidak cukup."

Kalkulator bukan tab navigasi: dibuka dari entri roadmap Beranda
atau tombol Hitung di baris pencarian, dan tampil sebagai layar
yang tetap terpasang di `BerandaShell` (seperti layar lain sejak
v0.3.3) sehingga isi kanvas bertahan saat pindah tab.
