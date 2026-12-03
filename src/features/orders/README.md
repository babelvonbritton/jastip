# Pesanan (Beranda)

Layar utama aplikasi lama: daftar pesanan dengan status, filter, dan aksi
bulk (termasuk ubah status massal per invoice). Data tinggal di store
`orders` (keyPath `id`).

Jangkar lama: `goScreen('orders')`, `renderOrders`, layar `screen-orders`.

Status: ported in v0.2.0 (slice 1). BerandaShell, OrdersScreen, OrderCard,
OrderFormModal, PaymentModal + saveInput helper live in this folder; the
home page renders BerandaShell. Customer/Produk main views, Invoice/Arsip
bulk actions, and the Sampah screen are still placeholders (toast "segera
hadir") for later slices. Kalkulator diport di v0.5.0 (lihat
`src/features/calculator/`); BerandaShell memasangnya sebagai layar yang
tetap terpasang sejak v0.3.3.
