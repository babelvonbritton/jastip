# Arsip (v0.11.0)

Port of the old app's archiving (v18.16.9): Settings cards "Arsip
Pesanan Lama" + "Bersihkan Foto Lama" (L2044–2090), the orders bulk
bar "Arsip" button (L1677, `archiveSelectedOrders` L7741–7900), and
`DataManager.archiveOldOrders` / `_scanOldPhotos` / `cleanupOldPhotos`
(L13391–13650).

## Where the old UI went

The old app had no dedicated archive list — archiving lived in
Settings cards and the bulk bar. The rebuild gives it its own screen
(`ArchiveView.tsx`, opened from the Beranda module list like Sampah)
so the archived list and "Batalkan Arsip" are one tap away; the two
Settings cards live here instead of in Settings (their badges and
confirms are ported in behavior).

## The flag-based deviation (deliberate, recorded)

The old app archived by FREEZE-AND-DELETE: snapshot each order into
its invoice's `frozenItems` (full money + payments snapshot), then
delete the order record. That archive is irreversible ("Tindakan ini
tidak dapat dibatalkan") and its progress overlay existed because
freeze + delete was slow and multi-staged.

The rebuild archives by FLAG (`Order.archived` + `archivedAt`):

- An archived order stays in the orders table, hidden from every
  active list (Beranda via `applyOrderFilters`, customer badges +
  profile, product counts, invoice-form checklist, Kalkulator picker,
  invoice bulk-status modal, bulk status, buyer-delete warning).
- Invoice totals, profit and Mutasi keep it — the record is still
  linked to its invoice, so no frozen snapshot is needed and no
  money math changes.
- Photos survive archiving. Only the separate "Bersihkan Foto Lama"
  deletes them (order photos + payment proofs on orders older than
  6 months, `hasProof` reset on the record — like the old app).
- "Batalkan Arsip" clears the flag, so archiving is reversible.
  The old app's archive could not be undone; the v0.11.0 brief
  explicitly asks for archive/unarchive actions.
- No progress overlay: archiving old orders is one `bulkPut`, not a
  staged freeze + delete.
- No Dexie index on `archived`: IndexedDB keys cannot be booleans
  (`where("archived").equals(true)` throws DataError — verified
  2026-12-03 against fake-indexeddb), so `listArchivedOrders`
  filters the full table in memory like the other list screens.
  Schema stays v12.

## Rules

- Archive cutoff: orders older than 1 year (`archiveCutoff`,
  `src/lib/archive.ts`). Photo cutoff: orders older than 6 months
  (`photoCleanupCutoff`).
- The bulk-bar Arsip button archives the selected orders only; the
  screen's "Arsipkan Pesanan Lama" archives everything older than
  1 year. Both confirm first; the archive-old confirm carries the
  old app's backup warning.
- `saveOrder` preserves the flags on edit (an edit rebuilds the
  order object from scratch).
- The invoice preview (screen + print paper) marks archived rows
  with the same opacity + "Arsip" badge as legacy `_archived` rows.
