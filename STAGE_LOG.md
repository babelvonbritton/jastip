# Jastip rebuild — Stage Log (v0.1.0 scaffold)

## Decisions recorded before scaffolding
- Stack: Next.js 16 + React 19 + TypeScript + Tailwind CSS 4, static export, IndexedDB via Dexie. Mirrors Olaseena's proven pattern.
- Deployment route: GitHub Pages via GitHub Actions (Actions source). Live address: `babelvonbritton.github.io/jastip/`. No custom domain. Repo: https://github.com/babelvonbritton/jastip (public, empty, main).
- Credentials: none. No secrets in this project.
- Services in scope: none external. Explicitly out of scope: Google Drive sync, PWA/service worker, any server/API, auth.
- License: MIT, Copyright (c) 2026 Alzam A. About section shows © Alzam A.
- Backup contract: the legacy ZIP format from the single-file app (v18.16.9) is the import contract. `src/lib/backup/legacy.ts` builds and parses it; jszip is a bundled dependency, never a CDN.

## Governing requirements (Rein's, 2026-12-02)
- Ergane build guidelines govern this rebuild: Ponytail, Matt Pocock, Modern Web Guidance first, anti-slop during + Delivery Gate, SOLID (repository interfaces with injected Dexie client, never a global singleton; pure logic separate from DB writes and UI), comments only for a function/use case, custom Select/DatePicker/TimePicker only (grep for `<select`, `type="date"`, `type="time"` outside Select.tsx is a failed check), mockup-first, real-browser verification. Employee codes and Prisma do NOT transfer. The "no personal identifiers" rule is overridden by Rein: LICENSE MIT © Alzam A and © Alzam A in About.
- Feature + UI/UX parity with current Jastip (v18.16.9) is the rebuild goal. v0.1.0 stays a scaffold but is structured for a faithful port: feature modules under src/features (orders, invoices, buyers, products, omzet, settings, trash, archive, backup, calculator), each with a README port map. Visual language read from the v18.16.9 CSS variables into the Tailwind theme (see below).
- Mobile-first: Shu is a phone user. Design at 390px, check 360px. Bottom nav, sticky backup bar pattern, 44px tap targets. Smoke test covers 390px and 360px.

## Design read (antislop, mode: during)
Reading this as: a local-first shop tool shell for one shop owner, in the old app's warm paper and maroon language, dial ENERGY 1 / RHYTHM 1 / MOTION 1.
- Palette read from v18.16.9 :root, not invented: maroon #7c2d12 (primary), deep maroon #431407, amber #b45309 / #f59e0b, teal #0d9488, green #059669, violet #7c3aed, blue #0284c7, ink #111827 / #374151 / #6b7280, line #e7e0d4, paper #faf7f0, card #fffcf5, radii 12px/8px, base font 14px, system font stack.
- Orange accent only on the primary status marker, nowhere else.
- Bottom nav is the old app's floating pill nav (4 tabs: Beranda, Invoice, Omzet, Setting) with a center "+" FAB opening the quick-add menu (Tambah Pesanan, Tambah Produk, Buat Invoice Baru, Tambah Pembeli); active tab rises with a maroon chip, same gesture as the old app. Kalkulator is a screen in the old app (dashboard + order-filter shortcut), not a nav tab.
- No fake numbers, testimonials, or FAQ. Unfinished areas are labeled "Segera hadir".

## Stages
| Stage | Status | Result |
|---|---|---|
| scaffold | done | Tree created, all v0.1.0 files written. Legacy format verified from v18.16.9 exportZIP: single backup.json entry, DEFLATE level 9, filename Jastip_Backup[_TanpaFoto]_YYYYMMDD_HHMMSS.zip, payload is the whole db object with images inlined. Dexie schema mirrors v10 stores (orders, invoices, buyers, meta, images, products, folders) plus trash, which v10 also creates. |
| install | done | npm install: 92 packages, then 50 more for testing-library/jsdom. Exit 0 (verified from "added N packages" output; the piped EXIT echo measured tail, not npm, so counts are the evidence). |
| typecheck | done | `tsc --noEmit` exit 0, no errors. Re-run after picker changes: exit 0. |
| tests | done | 12/12 pass (8 legacy-backup, 4 pickers), exit 0. First picker run failed 3/4: jsdom hides closed-popover content from the accessibility tree and Testing Library did not auto-cleanup without globals. Fixed by querying popover content from the DOM directly and adding explicit afterEach(cleanup). The `<selectedcontent>` React warning in jsdom stderr is expected (jsdom does not know the element); it is valid in a base-select browser. |
| build | done | `next build` exit 0. Static export, 2 routes (/, /_not-found). Output is `out/` served at /jastip/ by Pages (no out/jastip dir; asset URLs carry the /jastip prefix, verified in out/index.html). Built CSS grepped: all legacy theme rules present (7c2d12, faf7f0, fffcf5, b45309, 431407, e7e0d4, brand-select, picker-panel). No stale-CSS rebuild needed. |
| smoke test | done | Playwright vs built export, exit 0: 27/27 checks pass at 390px, 360px, desktop 1280px (h1, About © 2026 Alzam A, Dexie opens with 0 orders, backup pill "Belum pernah backup", 5 bottom-nav items with Beranda current, 0px horizontal overflow, nav tap targets min 58px, zero console/page errors). Served out/ under a /jastip prefix via symlink to mirror Pages. Screenshot: ~/workspace/jastip-v0-1-0-smoke-390.png (visually verified: paper/maroon shell, backup pill, bottom nav pill with raised Beranda chip). |
| package | done | Zip backup copy: ~/workspace/jastip-v0-1-0-scaffold.zip (60,604 bytes, 56 files, no node_modules/.next/out). Archive inspected: LICENSE, README, deploy.yml, package.json byte-identical to workspace versions. Direct push (authorized by Rein for Jastip only): commit 26950fc on main, pushed to https://github.com/babelvonbritton/jastip.git. Deploy workflow run 46928077536 completed success (build + deploy jobs, 50s). Live site verified: https://babelvonbritton.github.io/jastip/ returns HTTP 200 with title "Jastip Invoice Pro" and © 2026 Alzam A. |
| click-through | done | Playwright, 390px, exit 0: 14/14 pass. All 5 bottom-nav items navigate to their real anchors and land in view; footer GitHub link href correct; skip link is the first Tab stop from a fresh load and navigates to #konten-utama; zero console/page errors. First run failed the skip-link check because it pressed Tab after a nav click (focus had moved to body, a test-sequence artifact); re-tested from a fresh load, the real keyboard-entry scenario. |

## v0.1.1 (Rein's feedback on the live v0.1.0, 2026-12-03)
- No GitHub source-code link in the footer (removed). Footer keeps only "© 2026 Alzam A".
- No greeting or long text about Jastip on Beranda: the H1 description paragraph and the whole "Tentang" section are removed. The final Beranda will be exactly the old app's orders screen (orders list + backup bar), no welcome copy.
- Nav corrected to the old app exactly: 4 tabs (Beranda, Invoice, Omzet, Setting — label is "Setting", not "Pengaturan") + center "+" FAB with the old 4-option quick-add menu. The v0.1.0 nav had an extra Kalkulator tab and no FAB; Kalkulator stays as a module (it is a screen in the old app) but not as a nav tab. New component: src/components/BottomNav.tsx ("use client": FAB toggle, backdrop + Escape to close).
- Privacy policy + Terms pages + app info go in the Settings menu when Settings is ported (not a footer: the old app's Beranda infinite-scrolls, so a footer would never be reached).
- Version bumped 0.1.0 → 0.1.1 (never amend a deployed version). Direct push to main remains authorized for this project; Rein set Pages source to GitHub Actions.

| Stage | Status | Result |
|---|---|---|
| fix | done | BottomNav.tsx added; page.tsx trimmed (greeting + Tentang removed, footer GitHub link removed, version badge v0.1.1); package.json 0.1.1. |
| typecheck | done | `tsc --noEmit` exit 0. |
| tests | done | `npm test` (vitest) 12/12 pass, exit 0. The `<selectedcontent>` jsdom warning is the known artifact (see v0.1.0). |
| build | done | `next build` exit 0, static export (/, /_not-found). Built CSS grepped: 7c2d12 present. Grepped out/index.html: no github.com, no visible greeting (the phrase survives only in the meta description, which is invisible page metadata). |
| smoke test | done | Playwright vs built export at 390px, exit 0: 15/15 pass (h1, no greeting/Tentang/MIT line, footer © 2026 Alzam A, no GitHub link anywhere, 4 nav tabs Beranda/Invoice/Omzet/Setting in old order with Beranda current, FAB opens the 4 old quick-add options, pick closes menu and lands at #modul-pesanan, backup pill, 0px overflow, zero console/page errors). Screenshot: ~/workspace/jastip-v0-1-1-smoke-390.png (visually verified: 4-tab pill + center maroon FAB). |
| push | done | Direct push to main (authorized): commit v0.1.1, deploy workflow run completed success, live site re-verified (footer © only, no GitHub link, 4-tab nav + FAB). |

## v0.2.0 — Port slice 1: Beranda / Orders (2026-12-03, in progress)
- Scope: orders list (search, status subtabs, pay filter, sort, PAGE_SIZE 20 + IntersectionObserver sentinel, trim-to-recent-6-months), order cards (exact fields/labels), backup bar (Terakhir backup + Export ZIP wired to real legacy export + trash button with count), add/edit order modal (full form, custom pickers only), payment modal, delete-to-trash, bulk bar (Invoice/Arsip/Status/CSV/Hapus/Batal), bulk status (csel, empty default, warn), FAB "Tambah Pesanan" opens the real modal (lifted state via BerandaShell), seed data identical to the old app, money math read from the old file (unit-tested), "Shipping JP-ID" labeling preserved. Home page IS the Beranda; Pesanan removed from the "Yang sedang dibangun" list. No footer in the final app (Rein 2026-12-03); version badge moves next to ©.
- Storage parity decisions: order records in IDB carry `img: ''`; photos live in the `images` store keyed by order id (numeric), product photos `'prod-'+id`, payment proofs `'pay-<orderId>-<paymentId>'` — exactly the old `Storage.saveOrder/saveImage/savePaymentProof` split. Export inlines them (legacy module). IDs are numeric in the app (old app); the legacy backup types stay `string | number` so old test fixtures still type-check.
- "Order detail view" has no separate modal in the old app: the card (full fields + status log + Riwayat) plus the Edit and Payment modals cover it; noted as a parity note, not a gap.
- Desktop sidebar (`dsb-*`) and desktop action bar are NOT ported in this mobile-first slice (honest gap). Customer/Produk main views are later slices (placeholder tabs in v0.2.0). Invoice/Arsip bulk actions target later slices (toast "segera hadir" in v0.2.0). Trash screen is a later slice: the trash button shows the live count and toasts that Sampah is coming soon; delete-to-trash itself works.

### Motion parity (Rein's, 2026-12-03) — old anchors → rebuilt equivalent
- The v0.1.1 nav was a full-width bottom bar; the old nav is a floating pill. Fixed in this slice: `.bottom-nav` geometry (fixed, bottom safe-area+12px, left/right 12px, radius 24px, height 60px, border 1.5px line, shadow 0 8px 24px rgba(0,0,0,.35)); `.nav-item` transition color .18s, transform .18s; `.nav-item.active` translateY(-12px), chip 30→38px, radius 11→14px, shadow 0 6px 14px rgba(124,45,18,.35),0 2px 5px rgba(0,0,0,.16); `.nav-fab-slot` flex-grow .35s ease, collapses when menu opens so the four tabs close ranks; `.fab` transform .35s cubic-bezier(.34,1.45,.64,1), box-shadow .2s, `:active` scale .92, `.fab-open` translateY(-30px), teal→maroon via ::before opacity .3s (SOLID colors only — the old gradients stay out per anti-slop); `.fab-menu` opacity .2s + bottom .25s, closed bottom +98px, open +140px (slides up 42px while fading); `.fab-opt:active` darkens; backdrop opacity .2s + visibility .2s with blur(6px). `.notch-ball` / `.notch-cut` stay `display:none` (as since v18.15.1).
- Keyframes mirrored into the Tailwind theme (globals.css, `--animate-*` + `@keyframes`, reused by every slice): `screen-enter` .2s ease (opacity, translateY 7px) for screen switching; `tb-bounce` .35s ease (scale 1→1.18→.94→1) on the trash button when an item lands in trash; `csel-in` .14s ease (opacity, translateY -4px) for select panels; `cdp-bg-in` .18s / `cdp-bg-out` .16s / `cdp-modal-in` .16s cubic-bezier(.34,1.26,.64,1) / `cdp-modal-out` .16s (scale .95, translateY 8px) for the date/time picker popovers; `order-filter-fade` .16s / `order-filter-pop` .18s cubic-bezier(.34,1.18,.64,1) (translateY 8px scale .97) for the filter overlay; `mx-in` .28s cubic-bezier(.22,1,.36,1) (translateY 28px scale .98) / `mx-bg-in` .2s / `mx-out` .22s (translateY 16px scale .98) / `mx-bg-out` .2s for native `<dialog>` modals (open + closing states); `lbFade` .25s ease for the image lightbox; `imp-spin` .7s linear infinite for the export spinner. `prefers-reduced-motion: reduce` disables all of it, as the old file does.
- NOT ported in this slice (later slices own them): `desk-modal-in` (desktop modal), `td-mq-scroll` (trash-detail marquee), `shimmer` (skeleton placeholders — the orders list renders from state, no skeleton path). Buttons/cards/inputs carry the old press feedback: `transition: all .14s`-class timings, `active:scale-[0.98]` on primary actions, inputs `border-color .15s + box-shadow .15s` on focus. Collapsible form sections use height .35s + padding .35s with the chevron rotate .3s. Delete uses the old `.item-removing` collapse (height .28s, opacity .22s, transform .22s, margin/padding/border .28s) before the record moves to trash.

| Stage | Status | Result |
|---|---|---|
| audit | done | Full read of screen-orders, renderOrders, modal-add-order, bulk status, money math, seed, Storage image split, CSV format, and every transition/keyframe in v18.16.9 (see decisions above). |
| foundation | done | Money/filters/seed/store/images/CSV libs + Dexie repositories (injected client) + Modal/Toast + motion theme + BottomNav floating-pill fix. Typecheck exit 0; vitest 54/54 (12 legacy-backup, 4 pickers, 15 money, 8 filters, 15 store incl. seed exactness, saveOrder, payments, trash, bulk status, export ZIP round-trip). fake-indexeddb added as a devDependency for the store tests. Three test failures during the run were wrong expectations in the tests, not the code (kb=100 means ¥1000 → Rp100.000; order 2 is Sarah + B-402; an edit must carry invNo:1 for the frozen-snapshot sync to apply) — all fixed in the tests. |
| ui | done | OrdersScreen, OrderCard, OrderFormModal, PaymentModal, BerandaShell, saveInput helper, page.tsx as the Beranda. Store gained one additive method only: getProductImage(productId). Home copy fixed ("Versi ini masih scaffold" → "Pesanan sudah bisa dipakai di atas"); footer now "© 2026 Alzam A · v0.2.0". |
| typecheck | done | `tsc --noEmit` exit 0. |
| tests | done | `npm test` (vitest) 54/54 pass, exit 0. |
| build | done | `next build` exit 0, static export (/, /_not-found). Built CSS grepped: all theme rules (7c2d12, faf7f0, fffcf5, b45309, 431407, e7e0d4) and motion keyframes (screen-enter, mx-in, tb-bounce, order-filter-pop, imp-spin, bottom-nav, fab-menu) present. |
| smoke test | done | Playwright vs built export under /jastip, exit 0: **59/59 checks pass** at 390px (primary flow), 360px and desktop 1280px — seeded list (2 trimmed cards), search, subtabs, pay filter, FAB motion (menu 98→140px, FAB translateY(-30px), slot flex-grow 0, active tab -12px, chip 38x38), modal mx-in, buyer-picker autofill, product autocomplete price fill, add → persists after reload, edit qty, payment DP auto-fill 50% + Sisa update, bulk status warn + apply, delete-to-trash (count 1), Export ZIP (legacy filename, parses: 8 orders / 8 products / 1 trash entry), 0px overflow everywhere, zero console/page errors. Screenshots: ~/workspace/jastip-v0-2-0-beranda-390.png (visually verified: header, backup bar, tabs, cards with correct +Rp4.800/+Rp4.500 kurs, floating pill nav), ~/workspace/jastip-v0-2-0-fab-open-390.png, ~/workspace/jastip-v0-2-0-modal-390.png. Two real bugs caught by the smoke test and fixed: (1) Modal did not close when the parent set open=false after a save — the dialog element stayed open; fixed by closing with the mx-out animation from the open-effect. (2) Card/payment profit used the settings kursBeli (125) instead of the order's (kbEff = o.kursBeli || settings || 125) — B-401 showed +Rp6.000 instead of +Rp4.800; fixed in OrderCard + PaymentModal, regression check added to the smoke test. One CSS geometry catch: Tailwind preflight's line-height 1.5 shrank the 38px active chip to 33px; fixed with line-height 1.2 on .nav-item + flex-shrink:0 on .ni. |
| push | done | Direct push to main (authorized): commit d8e2c0c (29 files, +5306/−134), deploy workflow run 46995609537 completed success (37s). Live site verified: https://babelvonbritton.github.io/jastip/ returns HTTP 200 with Beranda / Daftar Pesanan / v0.2.0. Zip backup: ~/workspace/jastip-v0-2-0-orders.zip (120,417 bytes, 77 files, no node_modules/.next/out/tsbuildinfo). |

## Notes
- Remote HEAD: repo is empty (verified 2026-12-02 via `gh repo view`: isEmpty true, no commits). Nothing to compare against; this scaffold is the first commit content.
- Modern Web Guidance: retrieved `html` + `accessibility` guides before writing the shell.
- Direct push is authorized for this project (Rein, 2026-12-02); the v0.1.0 deploy is proven live (runs 46928077536 + 46928587079, both success).

## v0.2.1 — Dropdown polish + granular indexes + search-row fix (2026-12-03, in progress)
- Rein's feedback on live v0.2.0: dropdown options too cramped with no clear separators; no search bar in the customer picker; apply granular (not coarse) indexing everywhere possible; search bar should be wider, Filter/Hitung icon-only; order cards look piled/messy (card redesign proposed separately as a mockup — NOT in this slice).
- Fixes: (1) base-select options now roomy + divided (globals.css `.brand-select option`: padding .625rem .75rem, min-height 44px, font-size .875rem, border-bottom 1px line, last-child none, `:checked` bg paper + bold; picker padding 0 + overflow hidden so dividers run full-bleed). (2) New `SearchableSelect` (custom popover mirroring old csel: trigger button, sticky search input "Ketik untuk cari customer...", roomy divided options, selected ✓, empty state "Tidak ada hasil", csel-in animation, Escape/backdrop close, hidden input carrying the value) — used for the buyer picker in OrderFormModal; old csel DID have this search (v18.16.9 L295-297, L14549). (3) Dexie v10 → v11 with granular indexes: orders `id, status, date, [status+date], buyerId, productId, invNo`; invoices `id, *orderIds, date`; buyers `id, name, city`; products `id, code, name`; trash `id, kind, deletedAt, expiresAt, [kind+deletedAt]`; meta/images/folders stay key-only (read by key only). Each index maps to a query the app runs (documented in the schema comment). List screens still load-then-filter in memory, exactly like the old app. (4) Search row: Filter + Hitung are now icon-only 44px square buttons (aria-label + title kept, Filter count badge absolute), so the search input takes the freed width. (5) Product autocomplete suggestions get dividers + roomier padding (divide-y, py-2.5).
- Lightbox: Rein asked whether it exists yet — it DOES, since v0.2.0 (OrderCard.tsx: photo tap opens a `<dialog>` with `animate-lb-fade`, backdrop click closes). It was invisible to him because the seed orders have no photos. The v0.2.1 smoke test proves it by seeding a photo into the images store and tapping the thumbnail.

| Stage | Status | Result |
|---|---|---|
| typecheck | done | `tsc --noEmit` exit 0. |
| tests | done | `npm test` 60/60 (was 54: +2 db-indexes, +4 searchable-select). One wrong test expectation fixed, not code: Dexie reports the multiEntry index name as `orderIds` (the `*` is declaration notation only). |
| build | done | `next build` exit 0, static export. Built CSS grepped: `.brand-select option` rules + csel-in present. |
| smoke test | done | Playwright vs built export under /jastip at 390px, exit 0: **17/17 pass** — search takes >55% of the row, Filter/Hitung icon-only 44×44, buyer picker search bar + roomy divided options, search filters to Sarah only, pick autofills Surabaya, Escape closes the panel (not the modal), base-select option renders roomy + divided, DB v11 (Dexie encodes as IDB 110), all granular indexes present, lightbox opens on photo tap, 0px overflow, zero console/page errors. Screenshots: ~/workspace/jastip-v0-2-1-buyer-picker-390.png (visually verified), ~/workspace/jastip-v0-2-1-lightbox-390.png. Three smoke-test bugs were the test's, not the app's: FAB options carry role=menuitem (not button); the status field lives in the collapsed "Lainnya" section; `document.querySelector("dialog")` grabbed a closed lightbox dialog instead of the form modal. One real UX catch from the smoke test, fixed in SearchableSelect: Escape on an open panel must not close the enclosing modal — the panel's keydown handler now preventDefaults the Escape (verified by the smoke test). |
| push | done | Direct push to main (authorized): commit f7ae014 (10 files, +369/−30), deploy workflow run 46999820483 completed success. Live site verified: https://babelvonbritton.github.io/jastip/ serves v0.2.1. |

## v0.3.0 — Invoices (2026-12-03)

Ported slice 2 from v18.16.9: the Invoices tab is now the real invoice list (per customer), the "Invoice" coming-soon entry is gone, and FAB "Buat Invoice Baru" opens the real create modal.

- List (`InvoicesScreen.tsx`): header + shared `BackupBar` (extracted from OrdersScreen, identical markup), search "Cari no. invoice atau nama customer...", pay filter Semua/Lunas/Belum Lunas, "Total Sisa Tagihan" summary card + Salin (only when filter = Belum Lunas and total > 0; total is global across active invoices), selesai-hiding with banner ("N invoice selesai disembunyikan" / "Tampilkan"; not applied while searching), PAGE_SIZE 20 + IntersectionObserver sentinel.
- Cards (`InvoiceCard.tsx`): `#INVn`, buyer, `date · N item · batch`, "Item: Rp{paid}", ongkir status ("Ongkir: LUNAS" / "Ongkir sisa: RpX"), "Sisa: Rp{due}", grand total, Lihat / Edit / Hapus, "Ubah Status" (only when the invoice has orders), "Bayar Ongkir" (only when hasOngkir).
- Math (`src/lib/invoices/totals.ts`): the same formula everywhere — sub = Σ itemSell (sell = unit × qty; Shipping JP-ID flat, NOT × qty; custom kursJual wins), adj = manualPrice ?? (ongkir + ongkir2 + ongkir3 − diskon), grand = sub + adj, paid = Σ order payments, ongkirPaid = Σ ongkirPayments, due = grand − (paid + ongkirPaid); isLunas = grand > 0 && due <= 0. Plus `invoiceItemDue` (forced 0 when lunas), `isInvoiceSelesai`, `weightGroups` (B=Bundle, O=Other, Lainnya last), `formatInvoiceDate` ("25 Maret 2025"), `buildPaymentLedger` (excludes REVERSED/REVERSAL), `buildWaText`, `buildUnpaidText` (grouped by batch, no-batch group last as "Belum dikirim").
- Preview (`InvoicePreview.tsx`): confirm overlay first (base rows + cost rows; "Total Barang" only when hasAdj || subShip > 0, old L9255), then the paper `#invoice-paper` (shop header, frozen/partial-freeze badges, info boxes incl. weight groups, items table with photo/status/kode/qty/berat/Harga ¥/Harga Rp + green shipping, totals block, Riwayat Pembayaran ledger, note, footer) + print bar: Cetak/PDF (`window.print`, `@media print` in globals.css shows only the paper), PNG/JPG via `html2canvas@1.4.1` (npm, bundled — paper uses theme hex tokens only so html2canvas renders it), Salin WA (clipboard + fallback), Kembali.
- Create/edit (`InvoiceFormModal.tsx` + `MonthPicker.tsx`): collapsible Customer / Harga & Biaya / Info Invoice / Pesanan; SearchableSelect buyer picker; Harga Khusus ¥/Rp switch + "≈ RpX" hint; Ongkir Domestik toggle (relabeled "Ongkir JP-ID (Rp)"); MonthPicker (custom year nav + 12 Indonesian months); default note "Transfer ke BCA 1811054815 (YAYU)"; order checklist (uninvoiced for that buyer + this invoice's when editing) with search, "Pilih Semua" respecting the filter, weight bar. Validation toasts "Pilih customer!" / "Pilih minimal 1 pesanan!". After create, the preview-confirm opens (old 350ms flow, without the delay). Store (`store.ts`): `createInvoice` (nextInvNo = max+1, batch defaults `Batch {invNo}`, month defaults current YYYY-MM, detaches orders from other invoices), `updateInvoice` (removed orders → invNo null, batch 🛒), `deleteInvoiceToTrash` (kind `invoice`, `unlinkedOrderIds` in meta, 7-day expiry), `addOngkirPayment` / `deleteOngkirPayment` (COMPLETED, date today). `InvoiceRef` gains `ongkir2`, `ongkir3`, `manualPrice`, `ongkirPayments?`, `frozenAt?`; seed #INV1 unchanged in meaning.
- Per-invoice bulk status (`InvoiceStatusModal.tsx`): active orders only, all checked, status picker empty default + warning "Pilih status baru dulu!", count sync, apply via shared `store.applyBulkStatus`.
- Bayar Ongkir (`OngkirPaymentModal.tsx`): info box, history with two-step delete, amount auto-filled with sisa ongkir only, modal stays open after save. Real bug caught by the smoke test and fixed: the modal kept a stale invoice snapshot after save (history never updated, amount never reset) because `onChanged` only refreshed the list — `BerandaShell.refresh` now returns the fresh `OrdersData` snapshot and `InvoicesScreen` re-points `ongkirInv` at the fresh invoice (same pattern as `paymentOrder`).
- Version 0.3.0 (package.json + footer badge). No native `<select>` / `type="date"` / `type="time"` outside the picker components (grep-verified).

| Stage | Status | Result |
|---|---|---|
| typecheck | done | `tsc --noEmit` exit 0. (Two type errors fixed along the way: test `order()` helper needed `img: ""`; `Promise<OrdersData>` is not assignable to `Promise<void>` — void-only call sites now wrap refresh in an async arrow.) |
| tests | done | `npm test` 82/82 (was 60: +15 invoice-totals incl. seed #INV1 anchors subSell 273.000 / grand 273.000 / paid 400.000 / due −127.000 → LUNAS, +7 invoice-store incl. exclusivity detach, untag 🛒, trash `unlinkedOrderIds`, ongkir add/delete). One wrong test expectation fixed, not code: `weightGroups` gives "X-1" its own "X" group (single-letter prefix), not Lainnya. |
| build | done | `next build` exit 0, static export. |
| smoke test | done | Playwright vs built export under /jastip, exit 0: **40/40 pass** — 390px primary (list renders #INV1 with Rp273.000 / Sisa Rp-127.000; search; pay filter Lunas shows / Belum Lunas hides; confirm overlay; paper with Total Barang + TOTAL Rp273.000, LUNAS Rp0, ledger, 25 Maret 2025; Salin WA copies the exact text; PNG downloads as `Invoice_INV1.png` non-empty via html2canvas; create flow: B-403 order → FAB Buat Invoice Baru → #INV2 grand Rp180.000, persists after reload, preview-confirm opens after create; bulk status warn then apply; Bayar Ongkir auto-fill 50000 → history entry → amount resets to empty → card "Ongkir: LUNAS"; delete → trash count 1, #INV2 gone; 0px overflow), 360px (list renders, 0px overflow), desktop 1280px (list renders, 0px overflow), zero console/page errors. Screenshots: ~/workspace/jastip-v0-3-0-list-390.png and ~/workspace/jastip-v0-3-0-paper-390.png (both visually verified; paper "Total Dibayar −Rp400.000" matches the old paper L9665). Two smoke-test bugs were the test's, not the app's: pay-filter "Lunas" matched both Beranda and Invoice tabs (scoped to `#modul-invoice`); "Lihat Invoice" matched the card button too (exact match); the confirm check wrongly expected "Total Barang" for the seed (old L9255 shows it only with an adjustment or shipping). One real bug caught: the stale ongkir-modal snapshot above. |
| push | done | Direct push to main (authorized): commit 64f9896, deploy workflow run 47002220494 completed success. Live site verified: https://babelvonbritton.github.io/jastip/ serves v0.3.0 (HTTP 200, 0 github.com links). |
| zip | done | ~/workspace/jastip-v0-3-0-invoices.zip (93 files, no node_modules/.next/out/.git). |

## v0.3.1 — Order-card redesign + dropdown top-layer fix (2026-12-03)

Rein's two follow-ups on v0.3.0, in one release.

**Order-card redesign** (`OrderCard.tsx`, Rein chose the new design, no emoji): badges in one horizontal row instead of a 3-high stack; `#INV1` chip next to the code; price on its own bold line with weight + short date muted on the right (`formatShortDate`: "2025-03-20" → "20 Mar 2025"); Total/Dibayar/Sisa as a 3-column labeled grid; photo slot 56px with a dashed outline; no information removed. The mockup's "+" photo slot became a dashed camera button (opens Edit, aria-label "Tambah foto"). The delete button is an SVG icon — the 🗑 Rein saw was only shorthand in the chat mockup, never app code. Actions row, status log, lightbox, delete/photo-delete confirms unchanged.

**Dropdown clipping fix** (Rein: the customer picker panel was cut off at the section edge, "seharusnya secara z-index dia di atas semuanya"): root cause — the SearchableSelect panel was absolutely positioned inside the form section, whose collapsible wrapper has `overflow-hidden`; no z-index can escape an overflow clip. Fix: all three dropdown panels are now `popover="auto"` top-layer panels (same pattern as DatePicker/TimePicker), with a shared `.csel-popover` class in globals.css (`position-area: block-end`, `position-try-fallbacks: flip-block`, `width: anchor-size(width)`, max-height 210px, internal scroll, csel-in entrance on `:popover-open`). Converted: `SearchableSelect.tsx` (customer picker, order + invoice forms), `MonthPicker.tsx` (invoice form), product suggestions in `OrderFormModal.tsx` (programmatic show/hide, explicit `--prod-suggest` anchor via `.suggest-anchor`/`.suggest-panel`). Escape now closes the topmost popover natively without reaching the dialog — the manual keydown preventDefault hack is gone. Audit of the other dropdowns: bulk-status pickers (OrdersScreen, InvoiceStatusModal) are base-select `Select` (browser top-layer picker, not clipped); DatePicker/TimePicker were already popovers; FAB menu is fixed-position. No change needed for those.

- Version 0.3.1 (package.json + footer badge). `border-[1.5px]` on the photo button became `border-2`: the arbitrary 1.5px computed to 1px in Chromium (isolated div reproduced it; the rule exists in the built CSS but does not apply — cause unresolved, not worth more time; 2px is a standard utility and measures 2px).
- Parity note: `order.batch = "🛒"` in `src/lib/orders/store.ts` is the old app's stored batch marker for un-invoiced orders (data/backup parity), never rendered in the order card; only `inv.batch` (user-entered invoice batch text) renders, in invoice UI. Left as-is.
- jsdom has no Popover API at all (verified: `showPopover` undefined in jsdom 31), so `tests/searchable-select.test.tsx` queries options with `{ hidden: true }` and covers option/filter/pick logic; popover opening, clipping and Escape are covered by the Playwright smoke test in a real browser.

| Stage | Status | Result |
|---|---|---|
| typecheck | done | `tsc --noEmit` exit 0. |
| tests | done | `npm test` 82/82. |
| build | done | `next build` exit 0, static export. |
| smoke test | done | Playwright vs built export under /jastip at 390px, exit 0: **29/29 pass** — card (code line carries #INV1, status+stale badges one row, price bold with "300g · 20 Mar 2025", kurs line, pay grid labels + grid-cols-3, thumb slot 56×56 with dashed 2px button, no pictographic emoji, delete is SVG, 0px overflow) + dropdowns (customer panel open in top layer, spans trigger width, inside viewport, overflows section, scrolls-or-fits; Escape closes popover, modal stays open; picking Felencia fills the trigger; suggestions popover spans input width, scrolls-or-fits; picking a suggestion fills the code; month panel opens with 12 months, spans trigger width, inside viewport, scrolls-or-fits; picking Maret fills the trigger), zero console/page errors. Screenshots: ~/workspace/jastip-v0-3-1-card-390.png, ~/workspace/jastip-v0-3-1-picker-open-390.png, ~/workspace/jastip-v0-3-1-month-390.png (card + open picker visually verified). Three smoke-test issues were the test's, not the app's: thumb measured the button (54px inside the 56px border-box parent) instead of the outer slot; the emoji regex caught the ✕ text symbol (U+2715); the month panel lives in the "Info Invoice" section, closed by default. Two real findings from the run, fixed in code: `position-area: block-end` alone centers the panel (221px) instead of spanning the trigger — `width: anchor-size(width)` added; the suggestions panel was 116px wide for the same reason. |
| push | done | Direct push to main (authorized): commit f2c28c7 (9 files, +315/−199), deploy workflow run 47004997182 completed success. Live site verified: https://babelvonbritton.github.io/jastip/ serves v0.3.1. |

## v0.3.2 — Proper per-tab screens (screen routing) (2026-12-03)

Rein's report: the bottom-nav tabs were plain anchors (`#beranda`, `#modul-invoice`, …) on one long scrolling page — BerandaShell rendered the Beranda section and InvoicesScreen stacked, and page.tsx rendered the "Yang sedang dibangun" list below, so Omzet/Setting just scrolled to their coming-soon entries. The old app (v18.16.9 `goScreen`) shows one screen at a time.

- Routing (`BerandaShell.tsx` owns `activeTab`: `"beranda" | "invoice" | "omzet" | "setting"`, default `"beranda"`): only the active screen renders, inside `<div key={activeTab} className="animate-screen-enter">` so the existing screen-enter keyframes (0.2s, translateY 7px) replay on every switch. No URL hash sync — the old app has none.
- `BottomNav.tsx`: tabs are now `<button>`s calling `onSelectTab` (active styling from `activeTab` instead of the hardcoded `active: true` on Beranda); `TabId` is exported from BottomNav. FAB menu: all four options are buttons now — "Tambah Produk" / "Tambah Pembeli" call `onJumpToModule("modul-produk" | "modul-pembeli")` instead of anchor-jumping. `.nav-item` / `.fab-opt` are plain class selectors in globals.css, so no CSS change was needed for buttons.
- Tab switch scrolls to top via a `useEffect` on `activeTab` (`window.scrollTo(0, 0)`); a FAB jump stores the module id in a ref, switches to Beranda, and the same effect `scrollIntoView()`s the entry after the render (already on Beranda → immediate rAF scroll). The switch-then-scroll path was verified, not the toast fallback.
- Placeholders (`PlaceholderScreen` in BerandaShell, no invented copy): Omzet — header "Omzet" / "Profit & Operasional" (old screen-profit subtitle), badge "Segera hadir", description from the roadmap list; Setting — header "Setting" / "Toko & Data" (old screen-settings subtitle), same badge + description. Both use the same sticky header classes as Beranda/Invoice.
- Roadmap list moved from page.tsx into BerandaShell, shown only under Beranda; Omzet and Setting entries removed (they have their own screens now), the other six keep their ids (`modul-kalkulator`, `modul-pembeli`, `modul-produk`, `modul-sampah`, `modul-arsip`, `modul-backup`).
- `InvoicesScreen.tsx`: inner `animate-screen-enter` wrapper removed — the shell wrapper now owns the animation, so the Invoice screen no longer animates twice (2× 7px travel).
- Behavior preserved: saving a new invoice switches to the Invoice tab (`setActiveTab("invoice")` in `onSaved`) so the preview-confirm overlay — which lives in InvoicesScreen, now only mounted on that tab — still appears right after create.
- Version 0.3.2 (package.json + footer badge). No native `<select>` / `type="date"` / `type="time"` involved in this slice.
- Known trade-off (recorded, not fixed here): switching tabs re-mounts the screen (`key={activeTab}`), so OrdersScreen/InvoicesScreen filter/search/pagination state resets on return; the old app kept it because its screens were `display:none`. If Rein flags it, state can be lifted to the shell in a later slice.

| Stage | Status | Result |
|---|---|---|
| typecheck | done | `tsc --noEmit` exit 0. |
| tests | done | `npm test` 82/82 (9 files). No nav tests existed; none added — tab routing is browser behavior covered by the Playwright smoke test. |
| build | done | `next build` exit 0, static export. |
| smoke test | done | Playwright vs built export under /jastip (`~/workspace/jastip-v032-smoke.mjs`), exit 0: **31/31 pass** — 390px (nav tabs are buttons, no anchors, no URL hash; Beranda default with orders + roadmap of exactly the 6 remaining modules; screen-enter animation on the container; scroll 600px then switch → scrollY 0; Invoice shows #INV1, orders/roadmap absent; Omzet placeholder with old header + badge + description, others absent; Setting placeholder likewise; FAB "Tambah Produk" from the Invoice tab switches to Beranda and lands on the #modul-produk entry, menu closed; 0px overflow; zero console/page errors), 360px (0px overflow, 4 nav buttons). Screenshots: ~/workspace/jastip-v0-3-2-beranda-390.png, ~/workspace/jastip-v0-3-2-invoice-390.png, ~/workspace/jastip-v0-3-2-omzet-390.png, ~/workspace/jastip-v0-3-2-setting-390.png (all four visually verified). No test bugs, no app bugs — green on the first run. |
| push | done | Direct push to main (authorized): commit d9a5ebf, deploy workflow run 47005722903 completed success. Live site verified: https://babelvonbritton.github.io/jastip/ serves v0.3.2 (HTTP 200). |

## v0.3.3 — Lighter tab transitions + custom-domain ready (2026-12-03)

Rein's report: tab transitions felt heavy, "like the app is heavy on performance", asking for a duration tweak.

**Diagnosis (measured, not guessed).** A Playwright frame probe (rAF deltas over 600ms after each tap) showed a single ~170–330ms frozen first frame on tab switches — but only on Beranda in the first probe, and in BOTH directions once animations were disabled entirely (`animation-duration:0s` changed nothing: 217ms and 200ms). So the duration was never the cause: the switch re-mounted the whole screen synchronously inside the click (v0.3.2's `key={activeTab}`). PerformanceObserver reported zero longtasks during the gaps, and the same ~100–300ms first-frame gaps appear for modal open/close and the FAB menu on this VM (software rendering, 1.5 shared CPUs) — the remaining gap is first-paint raster cost in this environment, not app JS. The honest fix was therefore structural, not cosmetic: screens now stay mounted (display:none, like the old app's `.screen` elements) and switching is a cheap class toggle. The animation still replays — verified by sampling opacity mid-switch (0 → 0.17 → 0.32 → 0.46 → 0.59 → 0.71 → 0.81 → 0.89 over the 160ms).

- `BerandaShell.tsx`: all four screens always mounted, each in its own wrapper with `className={activeTab === X ? "animate-screen-enter" : "hidden"}`; `key={activeTab}` removed. Filter/search/pagination state now survives a switch (fixes the v0.3.2 trade-off). FAB jump and the invoice preview-confirm flow (onSaved switches to the Invoice tab) unchanged and re-verified.
- `OrdersScreen.tsx`: the root `animate-screen-enter` removed — it doubled the shell wrapper's animation (InvoicesScreen's inner one was already removed in v0.3.2). The `animate-order-filter-pop` on the Filter modal content stays (it belongs to the modal, not the screen).
- `globals.css`: screen-enter tuned at Rein's request from 0.2s ease / 7px to **0.16s ease-out / 5px** (deliberate deviation from the verbatim v18.16.9 value, recorded here).
- The v0.3.2 smoke script's 7 "absent" checks became visibility checks (`isHidden()`): inactive screens are in the DOM but hidden. Saved as `~/workspace/jastip-v033-smoke.mjs`.

**Custom-domain readiness (Rein's request, same release).** The project can move to a custom domain (Cloudflare proxied) later with config only, no code changes: `next.config.mjs` reads `basePath` from `JASTIP_BASE_PATH` (default `"/jastip"`); the Deploy workflow takes a `base_path` dispatch input (default `"/jastip"`) and passes it to the build; no `"/jastip"` string is hardcoded anywhere in `src/` or `public/` (grep-verified). Verified by building with `JASTIP_BASE_PATH=""` and serving the output from root: orders render, Invoice tab shows #INV1, zero failed requests, zero console errors. The domain name and migration steps are intentionally NOT written in this repo — they live only in the private goal notes. Live site stays on github.io for now.

- Version 0.3.3 (package.json + footer badge).

| Stage | Status | Result |
|---|---|---|
| typecheck | done | `tsc --noEmit` exit 0. |
| tests | done | `npm test` 82/82. |
| build | done | `next build` exit 0, static export (default basePath `/jastip`; asset URLs `/jastip/_next/static/...` confirmed). Custom-domain build `JASTIP_BASE_PATH=""` also exit 0, root-relative assets, zero `/jastip` references. |
| smoke test | done | Playwright vs built export under /jastip at 390px, exit 0: **31/31 pass** (`~/workspace/jastip-v033-smoke.mjs` — the v0.3.2 suite with visibility checks) + 360px overflow/nav sanity. Frame probes: animation replays (opacity curve above); remaining first-frame gaps are raster-bound on this VM (no longtasks), also present for modal open/close. Root build smoke (`/tmp/root-smoke2.mjs`): orders render at `/`, Invoice tab shows #INV1, Beranda hidden, zero failed requests, zero console errors. |
| push | done | Direct push to main (authorized): commit 93e9894, deploy workflow run 47007692914 completed success. Live site verified: https://babelvonbritton.github.io/jastip/ serves v0.3.3 (HTTP 200). |

## v0.4.0 — Omzet screen port (2026-12-03)

### What
- Port of the old app's Omzet screen (`screen-profit`): three views — **Profit**
  (Invoice Ini / Per Batch / Per Bulan / Semua), **Operasional** (Per Bulan /
  Per Batch, 7 biaya ops dengan toggle Rp/¥, Fee 15% per batch), **Mutasi**
  (range chips Bulan Ini / Bulan Lalu / 3 Bulan / Semua Waktu, month nav,
  search + filter arah, Export CSV, proof lightbox) — replacing the Omzet
  PlaceholderScreen in BerandaShell. Header keeps the shared BackupBar +
  trash count, like the old header.
- Pure money math in `src/lib/omzet/profit.ts`, unit-tested in
  `tests/omzet-profit.test.ts` (18 tests): `profitOfInv` (profit kurs =
  sell−modal per order + flat Shipping JP-ID + ongkirNet; manual-price
  invoices contribute to tManualPrice only), `_buildBatchMap` (key =
  inv.batch || '#INV'+invNo, month desc then key desc), monthly aggregates
  reuse the batch map, `buildOpsResult` (profit = omzet − totalOps, fee =
  batch ? round(profit×0.15) : 0, net = profit − fee), mutation ledger
  (order + ongkir payments, sorted by `at`, REFUND already negative,
  range bounds month/3months/all, CSV with 11 columns).
- Ops persist via `OrdersStore.saveOps` / `saveOpsMode` into meta
  (`meta.ops` / `meta.opsBatch` / `meta._opsMode`), debounced 250ms per
  group so overlapping Dexie writes can't clobber each other.
- Seed anchors verified end-to-end: #INV1 Total ¥ ¥2.100, Net Profit
  Rp9.300 (profit kurs Rp9.300 = Rp4.800 B-401 + Rp4.500 B-402); batch
  "Batch 1 - Maret 2025" net Rp9.300; ops Per Batch Fee Rp1.395, Net
  Rp7.905; Mutasi Semua Waktu 2 entries, Total Masuk Rp400.000.
- No native select/date/time pickers in the new module (grep clean);
  invoice picker is the SearchableSelect; table headers are
  `whitespace-nowrap` inside the scrollable table, like the old `.ptbl`.
- Modern Web Guidance: components reuse the v0.2.0/v0.3.0 patterns
  (screen layout, pill buttons, popover pickers, sentinel pagination);
  no new guide IDs recorded for this slice — do not fabricate them.
- Known gap carried over: JPG export uses the same handler as PNG but
  only the PNG download path was tested in the invoices slice; the
  batch JPG button was smoke-checked for presence only, not its
  download.

### Stage table
| Stage | Status | Evidence |
| typecheck | done | `tsc --noEmit` exit 0. |
| tests | done | `vitest run` 100/100 (82 existing + 18 omzet-profit). |
| build | done | `next build` exit 0, static export. |
| smoke test | done | Playwright vs built export under /jastip at 390px, exit 0: **35/35 pass** (`~/workspace/jastip-v040-smoke.mjs`): all three views switch, each Profit subtab with seed-anchored numbers, batch CSV download (B-401 row + TOTAL 9300), ops edit updates summary and persists across reload, ops Per Batch Fee 15% / Net Rp7.905, Mutasi range chips + search + filter + CSV (`mutasi-semua.csv`, Sarah + 200000), 0px horizontal overflow, zero console/page errors; 360px sanity pass. Screenshots `~/workspace/jastip-v0-4-0-{profit,batch,ops,mutasi}-390.png` visually verified (profit, ops, mutasi). One test bug fixed during the run: a nested `#modul-omzet` locator that matched nothing (test, not app). One app fix from visual review: table headers no longer wrap (`whitespace-nowrap`, scrollable table like the old `.ptbl`). |
| push | done | Direct push to main (authorized): commit 9a0cd74, deploy workflow run 47009494280 completed success. Live site verified: https://babelvonbritton.github.io/jastip/ serves v0.4.0 (HTTP 200). |

## v0.4.1 — Old-format invoice print/export paper + rounded-rect buttons (2026-12-03)

Rein's feedback (with screenshots): the on-screen preview is fine as-is, but the print/PNG/JPG output must follow the old app's invoice paper format; the print-bar buttons sit too tight to the top edge; the Beranda button row feels too stacked/messy; not everything has to be oval — square-ish or rounded corners are fine, the current button design feels too absurd.

**Print paper (new `src/features/invoices/InvoicePrintPaper.tsx`).** The old paper from v18.16.9 (`buildInvoicePreview` + `.ip-*` CSS L801–901) is now a separate component rendered off-screen next to the unchanged on-screen `#invoice-paper`, inside a laid-out wrapper (`position:absolute; left:-9999px; width:680px`, `aria-hidden`) so html2canvas captures it directly. It reuses the data `InvoicePreview` already computes (`invoiceTotals`, `weightGroups`, `buildPaymentLedger`, the images map, `logoData`, `settings`) — no new money math. Old look, exact values: paper bg #fffcf5, header border-bottom 3px #b45309, logo 150px, shop name sans 2.1rem extrabold #431407, "INVOICE" Georgia serif 1.4rem, #INV amber chip (#fef3c7 / #7c2d12) + frozen/partial-freeze badges, info strip (bg #fdfbfb, not boxes) with Total Barang / Total Shipping JP-ID / Total Tagihan / Dibayar + Sisa / weight groups, yellow thead (#fef3c7, #431407), 51px thumbs, totals block 240px with 2px #b45309 grand borders, pale-green ledger thead (#d1fae5 / #065f46), yellow note bar with bookmark icon, solid maroon footer bar (deliberate solid-color substitution for the old gradient, per the no-gradients rule). Hex theme tokens only — no oklch/color-mix utilities inside the paper (explicit rgba where alpha is needed), borders instead of rings, no shadow on the paper (old clone had none). PNG/JPG `capture()` now targets the print paper (scale 2, `backgroundColor '#ffffff'`, width 680) with the old filename `invoice-INV{invNo}-{buyerName spaces -> _}.{png|jpg}` (helper `invoiceFileName`, unit-tested). `window.print` shows only the print paper: `@media print` in `globals.css` now targets `#invoice-print-paper` and pulls its wrapper back on-page (static, `!important` over the inline off-screen style), squaring the paper's rounded corners.

**Buttons.** Print bar (`printBtn`): `rounded-full` → `rounded-[10px]`, same colors/sizes/press states; "← Kembali" rides the same const; the bar container gained `mt-3` (12px breathing room above). Beranda (`pillBtn` renamed `actionBtn`): `rounded-full` → `rounded-[10px]` — main view tabs, pay tabs, bulk-action buttons. Status subtabs now ride the old `.subtabs/.stab` track: paper-bg (#faf7f0) `rounded-[10px]` container with padding, single scrollable row, tabs `rounded-[7px]`, active tab white bg + shadow (maroon text). Bulk-action bar: `flex-wrap` → a single horizontally scrollable row (`flex-nowrap` + `overflow-x-auto`, buttons `shrink-0`). BackupBar Export ZIP: `rounded-full` → `rounded-[10px]` (round trash icon button untouched). Scope kept to these buttons only — modal primaries, Omzet chips and round icon buttons unchanged.

- Version 0.4.1 (package.json + footer badge).

| Stage | Status | Result |
|---|---|---|
| typecheck | done | `tsc --noEmit` exit 0. |
| tests | done | `npm test` 104/104 (100 existing + 4 new: 3 print-paper render tests with seed #INV1 anchors + filename helper). Three first-run failures were test bugs (CSS-uppercase "INVOICE" vs DOM text, "−Rp400.000" vs "Rp400.000", duplicated B-401/LUNAS text in table + ledger) — fixed in the tests, not the app. |
| build | done | `next build` exit 0, static export. |
| smoke test | done | Playwright vs built export under /jastip at 390px, exit 0: **27/27 pass** (`~/workspace/jastip-v041-smoke.mjs`) + 360px sanity. Print paper verified off-screen at 680px (yellow thead rgb(254,243,199), solid maroon footer rgb(124,45,18), yellow note bar, #INV chip, strip Rp273.000 / Rp400.000 / Rp-127.000, long date + batch); PNG downloads as invoice-INV1-Sarah.png and JPG as invoice-INV1-Sarah.jpg; print media shows ONLY the print paper (preview, nav, print bar hidden); print-bar buttons 10px radius with 12px margin-top; bulk bar one row with 2 checked (all 6 buttons share one top); main tabs 10px, subtabs 7px, active subtab white, Export ZIP 10px; 0px overflow; zero console/page errors. The actual exported PNG was saved and visually verified against the reference (`~/workspace/jastip-v0-4-1-exported-png.png`): header, strip, yellow table header, totals, ledger, note bar, maroon footer all match the old format. (The smoke's element screenshot of the off-screen paper captured the viewport instead — Playwright scrolls into view first — so the downloaded PNG is the verification artifact, not that file.) |
| push | done | Direct push to main (authorized): commit be35664, deploy workflow run 47013412956 completed success. Live site verified: https://babelvonbritton.github.io/jastip/ serves v0.4.1 (HTTP 200). |

## v0.4.2 — Old-app SVG icons back on buttons and sub-menus (2026-12-03)

Rein's report: buttons are mostly full text — the old Jastip's SVG icons were not carried over, not even on sub-menus like "Pesanan".

**Source of truth.** The old app's `Icons` object (v18.16.9 L2917–3025, Feather-style: viewBox 0 0 24 24, fill none, stroke currentColor, stroke-width 2, round caps/joins, 18px default). New shared module `src/components/icons.tsx` (`AppIcon`, one source for all buttons) copies the exact old paths — nothing invented. Full key list verified: home, invoice, chart, cog, plus, close, edit, trash, eye, search, back, moreVertical, save, upload, download, printer, image, camera, phone, refresh, package, cart, clipboard, user, trending, layers, calendar, bookmark, tag, gift, payment, truck, logistics, currency, clock, history, shop, folder, db, mail, pin, ok, check, warn, err, info, copy, moon, sun, chevDown, arrowDown, balance, empty, alert.

**Icon map used** (all exact old SVGs; sizes: 14px in the small action buttons, 18px on the print bar, 20px nav tabs / 18px FAB menu / 22px FAB):
- Main view tabs (old L1550–1552): Pesanan = package, Customer = user, Produk = cart.
- Omzet view tabs (old L1816–1818): Profit = trending-up, Operasional = layers, Mutasi = currency (dollar-sign). Ops mode toggle (old buildOpsContent): Per Bulan = calendar, Per Batch = package.
- Print bar (old L1793–1796): Cetak/PDF = printer, PNG = image, JPG = camera, Salin WA = phone, Kembali = back SVG (the "←" text character is gone — no text arrows left anywhere).
- BackupBar: save icon on the "Terakhir backup:" label (as in the old bar) and on Export ZIP (as on the old Settings export button, L1984).
- Invoice list: "Total Sisa Tagihan" Salin = mail icon (old L1766, 14px); invoice card Bayar Ongkir = truck (old L9013).
- Order card: Bayar = payment, Edit = edit (old L7567–7568). The "↻ Ulang" button keeps its "↻" text glyph deliberately — the old app itself uses the character there (L7569, L5185), so there is no SVG to restore.
- Bulk-action bar (no equivalent in the old app — closest matches from the old set): Invoice = invoice (file-text, the old desktop Invoice button), Arsip = save (the old frozen/archive badge), Status = tag, CSV = download, Hapus = trash (reused), Batal = close.
- BottomNav: FAB menu verified already correct (package / cart / clipboard / user, old L2161–2164) and now driven by the shared module; fixed two drifted nav icons found by exact path comparison — Omzet chart bars were 12→10 / 18→4 / 6→16, restored to the old 18→10 / 12→4 / 6→14, and the cog arcs used large-arc-flag 1 where the old uses 0.
- Verified already matching, untouched: search-row Filter (funnel) and Hitung (calculator) buttons use the same custom inline SVGs as the old app (L1574–1578).
- Deliberately text-only (old app has no icons there): the 11 status subtabs, the pay filter, the Profit subtabs (Invoice Ini / Per Batch / Per Bulan / Semua), the Mutasi range/direction chips.

- Version 0.4.2 (package.json + footer badge).

| Stage | Status | Result |
|---|---|---|
| typecheck | done | `tsc --noEmit` exit 0. |
| tests | done | `npm test` 109/109 (104 existing + 5 new in tests/icons.test.tsx: every used icon renders an svg; main view tabs + Omzet view tabs + ops toggle each render an svg; status/pay/profit subtabs stay text-only; InvoiceCard Ubah Status + Bayar Ongkir render svgs; invoice-list Salin renders the mail svg). Two test notes: the Salin check runs in jsdom, not the browser — seed #INV1 is overpaid so the Belum Lunas summary never renders (unpaidTotal = 0); the first run of the profit-subtab assertion failed because ProfitView renders its subtabs only when an invoice exists, so the test data carries one seed-like invoice + order. |
| build | done | `next build` exit 0, static export. |
| smoke test | done | Playwright vs built export at 390px, exit 0: **38/38 pass** (`~/workspace/jastip-v042-smoke.mjs`) — every icon asserted by exact old-path substring (main tabs, bulk bar ×6 + still one row, FAB menu ×4, Omzet tabs + ops toggle, nav chart bar heights, Ubah Status, print bar ×5, no "←" left, 0px overflow, zero console/page errors) + 360px sanity (0 overflow, 3 main-tab svgs, 4 nav buttons, no errors). Screenshots visually verified: `~/workspace/jastip-v0-4-2-{beranda,omzet,preview,bulk-bar}-390.png`. |
| push | done | Direct push to main (authorized): commit 6f12b69, deploy workflow run 47015341096 completed success. Live site verified: https://babelvonbritton.github.io/jastip/ serves v0.4.2 (HTTP 200). |

## v0.4.3 — Hidden strip scrollbars + centered print text (2026-12-03)

Rein's two reports, both measured rather than guessed.

**1. Status-filter scrollbar (Rein's report).** The Beranda status strip showed its own grey scrollbar every time Beranda opened, fading only after the strip was first scrolled. Fix: a shared `.no-scrollbar` utility in `globals.css` (`scrollbar-width: none` + `::-webkit-scrollbar { display: none }`), applied to the status subtab strip and the bulk-action bar in `OrdersScreen.tsx` (both horizontal swipe strips). The pay-filter row and the Omzet view tabs don't scroll (flex-1 buttons, no overflow) so they needed nothing; the Omzet data-table wrappers keep their scrollbar on purpose — it signals the table scrolls.

**2. Print text sitting low (Rein's report).** Measured in the v0.4.1 exported PNG with `~/workspace/jastip-measure-print.py`: thead +5.2, row1 +7.2, row2 +7.5 CSS px LOW — while the browser renders the same cells centered. Root cause, found in html2canvas 1.4.1's own source (`FontMetrics.parseMetrics`): it measures each font's baseline with a 1px test `<img>` aligned to the text baseline — but Tailwind's preflight makes `img { display: block }`, so the test image lands as a block below the text instead of on the baseline, and the measured baseline comes out ~0.55em too deep. That error is then added to every text run's range-rect top, so ALL exported text sits low. Line-height, vertical-align, flex wrappers and font family were all ruled out first in a harness (`/tmp/harness/harness.html`, same built CSS + same html2canvas): every variant stayed +5.2/+7.2/+7.7 in html2canvas while the browser stayed centered, and changing only the font moved the offset by < 1px. Fix: one rule in `globals.css` — `img { display: inline; }` — which restores the true baseline. No layout, values or colours changed in the paper; the on-screen preview is untouched. App images keep their layout: logo/photo imgs live in flex containers (blockified anyway) or fill their table-cell line box exactly — verified with a real photo attached to order #7 via the Edit modal (card thumb, on-screen paper thumb and exported 51px photo all render correctly; JPG export also verified). The same fix also corrects every other html2canvas export in the app (e.g. the Omzet batch JPG).

- Before/after (exported #INV1 PNG, `jastip-measure-print.py`): thead +5.2 → +0.2, row1 +7.2 → +1.5, row2 +7.5 → +1.8 CSS px. The residual ~1.5px is html2canvas's own +1px baseline fudge (the `+ 2` in parseMetrics minus the 1px test image), inside the < 2px target.
- Version 0.4.3 (package.json + footer badge).

| Stage | Status | Result |
|---|---|---|
| typecheck | done | `tsc --noEmit` exit 0. |
| tests | done | `npm test` 109/109. |
| build | done | `next build` exit 0, static export. |
| smoke test | done | Playwright vs built export at 390px, exit 0: **15/15 pass** (`~/workspace/jastip-v043-smoke.mjs`) — status strip scrollbar-width none + still scrolls (later tab scrolls into view), bulk bar one row + scrollable + scrollbar hidden, PNG downloads as invoice-INV1-Sarah.png with every row |offset| < 2 CSS px (measured in-script), JPG downloads as invoice-INV1-Sarah.jpg, 0px overflow at 390px and 360px, zero console/page errors. Screenshots visually verified: `~/workspace/jastip-v0-4-3-beranda-390.png` (strip scrolled to the end, no grey bar), `~/workspace/jastip-v0-4-3-preview-390.png` (preview unchanged), `~/workspace/jastip-v0-4-3-exported-png.png` (measured export). |
| push | done | Direct push to main (authorized): commit d27bdbe, deploy workflow run 47016999987 completed success. Live site verified: https://babelvonbritton.github.io/jastip/ serves v0.4.3 (HTTP 200). |

## v0.4.4 — Stale order-card photo after edit (2026-12-03)

Rein's report: after attaching a photo to an order via Edit and saving, the Beranda card kept showing the empty-photo placeholder until reload. The photo itself saved fine (preview/export showed it).

**Root cause (traced, not guessed).** `OrderCard.tsx` lazy-loads the photo once via IntersectionObserver, gated by `imgLoaded`: after the first load `imgLoaded` stays true and `imgSrc` stays "" (empty), so the effect early-returns forever. The edit-save path writes the photo into the separate images store (`store.saveOrder` → orders repo `put` stores the order LEAN with `img: ''` and `images.put(img, order.id)`), and the parent refresh (`BerandaShell.refresh` → `store.load()`) hands the card a fresh order object with `img` still '' — so the new photo was never in the prop and nothing re-fetched it.

**Fix (minimal, in `OrderCard.tsx`).** A `lastOrderRef` tracks the order object identity; when the parent hands the card a fresh object (same id, new identity — only a reload does that, since filter/search/sort reuse the same objects) and the card had already loaded, reset `imgLoaded`/`imgSrc` so the lazy loader re-fetches from the images store. No card remount (lightbox/status-log state kept), no refetch storm (untouched cards keep their cached result; only already-loaded cards refetch once, as local IndexedDB gets). The lightbox reads the same `imgSrc`, so it shows the new photo too. A deleted photo cannot come back: its delete clears the images store, so the re-fetch still returns ''.

**Also fixed (found by the smoke test, same photo flow).** Picking the SAME file twice in a row (e.g. the same product photo for another order) did nothing: the modal's file input kept its value across opens, so `onChange` never fired. `OrderFormModal.tsx` now clears `fileRef.current.value` in the form (re)initialize effect.

- Version 0.4.4 (package.json + footer badge).

| Stage | Status | Result |
|---|---|---|
| typecheck | done | `tsc --noEmit` exit 0. |
| tests | done | `npm test` 111/111 (109 existing + 2 new in `tests/order-card-photo.test.tsx`: re-fetch on fresh order object shows the photo; re-fetch with no photo shows the placeholder again). |
| build | done | `next build` exit 0, static export. |
| smoke test | done | Playwright vs built export at 390px, exit 0: **13/13 pass** (`~/workspace/jastip-v044-smoke.mjs`) — attach photo to #7 via Edit → thumb shows a real `<img>` with no reload; lightbox shows the same photo; delete photo → placeholder returns with no reload; attach to #8 → reload at 390x360 → no img before scrolling into view (lazy), img loads after scrolling; 0px overflow, zero console/page errors. Two smoke-script fixes were test bugs, not app bugs (confirm-dialog selector needed the `#oi-7` scope — both cards render a matching hidden dialog; the `#oi-8 img` count is 2 once loaded because the always-mounted lightbox dialog holds a second img). Screenshots visually verified: `~/workspace/jastip-v0-4-4-{before,after-photo,after-delete}-390.png` (red test photo as the #7 thumb, placeholder back after delete). |
| push | pending | |
