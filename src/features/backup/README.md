# Backup dan Restore

Ekspor ZIP (level 9, termasuk foto) dan impor dengan merge/replace,
plus jalur salin-tempel teks base64. Format backup lama adalah kontrak
impor: satu entri `backup.json` berisi objek database utuh.

Jangkar lama: `DataManager.exportZIP`, `DataManager.importFromText`,
`updateBackupBar`.

Status: format lama sudah diimplementasi di v0.1.0
(`src/lib/backup/legacy.ts`, dengan unit test). UI ekspor/impor
menyusul pada slice ini.
