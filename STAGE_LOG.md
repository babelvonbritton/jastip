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

## Notes
- Remote HEAD: repo is empty (verified 2026-12-02 via `gh repo view`: isEmpty true, no commits). Nothing to compare against; this scaffold is the first commit content.
- Modern Web Guidance: retrieved `html` + `accessibility` guides before writing the shell.
- Direct push is authorized for this project (Rein, 2026-12-02); the v0.1.0 deploy is proven live (runs 46928077536 + 46928587079, both success).
