// Setting screen (old goScreen('settings'), screen-settings): shop
// profile, dark mode, storage, default kurs, data export, the visual
// ZIP restore (v0.9.0) and the error log (v0.9.0) and the danger
// zone — plus the Privacy + Terms pages, which are new in v0.8.0
// and do not exist in the old app. The backup bar lives on Beranda
// (and Invoice/Omzet), NOT here. The archive card and the
// photo-cleanup card from the old screen live on the Arsip screen
// (v0.11.0); the integrity check is still not ported.
"use client";

import { useEffect, useRef, useState } from "react";
import { version as APP_VERSION } from "../../../package.json";
import { DEXIE_SCHEMA_VERSION } from "@/lib/db/index";
import { downloadBlob } from "@/components/BackupBar";
import { useAppUpdate } from "@/components/AppUpdateProvider";
import Modal from "@/components/Modal";
import { AppIcon, type IconName } from "@/components/icons";
import { toast } from "@/lib/toast";
import { applyDarkMode, formatKursDiff } from "@/lib/settings";
import { compressImage, ORDER_PHOTO_MAX_BYTES } from "@/lib/orders/images";
import type { OrdersData, OrdersStore } from "@/lib/orders/store";
import { PRIVACY_PAGE, TERMS_PAGE, type LegalPage } from "./legal";
import RestoreSection from "./RestoreSection";
import ErrorLogSection from "./ErrorLogSection";
import SyncSection from "./SyncSection";

const inputCls =
  "min-h-11 w-full rounded-lg border border-line bg-cream px-3 py-2 text-sm text-ink outline-none motion-safe:transition-all motion-safe:duration-150 focus:border-maroon focus:shadow-[0_0_0_3px_rgba(124,45,18,0.15)]";
const labelCls = "mb-1 block text-xs font-semibold text-ink2";

// A section card. `action` puts one small control on the title
// row (right-aligned); a section with an action and no children is
// a single tight row, not a hollow card.
function Section({
  title,
  icon,
  children,
  dirty = false,
  action,
}: {
  title: string;
  icon: IconName;
  children?: React.ReactNode;
  dirty?: boolean;
  action?: React.ReactNode;
}) {
  const hasBody = children != null;
  return (
    <section className="mb-4 rounded-xl border border-line bg-cream p-4 shadow-sm">
      <h2
        className={`flex items-center gap-2 text-sm font-bold text-maroon-deep ${
          hasBody ? "mb-3" : ""
        }`}
      >
        <AppIcon name={icon} size={16} />
        {title}
        {dirty ? (
          <span
            aria-label="Ada perubahan belum tersimpan"
            title="Ada perubahan belum tersimpan"
            className="h-2 w-2 rounded-full bg-maroon"
          />
        ) : null}
        {action ? <span className="ml-auto flex shrink-0 items-center">{action}</span> : null}
      </h2>
      {children}
    </section>
  );
}

function LegalView({
  page,
  onBack,
}: {
  page: LegalPage;
  onBack: () => void;
}) {
  return (
    <section aria-labelledby="judul-legal">
      <header className="sticky top-0 z-40 -mx-4 border-b border-line bg-paper/95 px-4 py-2 backdrop-blur-sm">
        <button
          type="button"
          onClick={onBack}
          className="mb-1 inline-flex min-h-9 items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-maroon motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
        >
          <AppIcon name="back" size={14} />
          Kembali ke Setting
        </button>
        <h1
          id="judul-legal"
          className="font-serif text-lg font-bold leading-6 text-maroon-deep"
        >
          {page.title}
        </h1>
      </header>
      <div className="py-4">
        <p className="text-sm leading-relaxed text-ink2">{page.intro}</p>
        {page.sections.map((s) => (
          <div key={s.heading} className="mt-5">
            <h2 className="text-sm font-bold text-maroon-deep">{s.heading}</h2>
            <p className="mt-1 text-sm leading-relaxed text-ink2">{s.body}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

export default function SettingsView({
  data,
  store,
  onRefresh,
  onOpenArchive,
  onReplayTour,
}: {
  data: OrdersData;
  store: OrdersStore;
  onRefresh: () => Promise<unknown>;
  // Opens the Arsip screen (owned by the shell, like Sampah): the
  // old app kept its archive cards in Settings, so this is Arsip's
  // primary home now that the Beranda module list is gone (v0.12.0).
  onOpenArchive: () => void;
  // Replays the one-time Beranda tour (v1.3.0) from Pengaturan.
  onReplayTour?: () => void;
}) {
  const [view, setView] = useState<"main" | "privacy" | "terms">("main");
  // Update state (v1.0.4): the Settings entry is the persistent
  // place to update — it stays even after the banner is dismissed.
  const update = useAppUpdate();
  const [counts, setCounts] = useState<{
    orders: number;
    invoices: number;
    buyers: number;
    products: number;
    trash: number;
    archived: number;
  } | null>(null);
  const [storage, setStorage] = useState<{
    usedMB: number;
    dataMB: number;
    imgMB: number;
    percent: number;
    limitMB: number;
  } | null>(null);

  // ── Info Toko (dirty-dot + Simpan, like the old app) ──
  const settings = data.meta.settings;
  const [name, setName] = useState(settings.name);
  const [wa, setWa] = useState(settings.wa);
  const [city, setCity] = useState(settings.city);
  const [tag, setTag] = useState(settings.tag);
  const [logo, setLogo] = useState(data.meta.logoData || "");
  // Confirm before removing the shop logo from the profile (it only
  // takes effect when the profile is saved).
  const [logoConfirm, setLogoConfirm] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const profileDirty =
    name !== settings.name ||
    wa !== settings.wa ||
    city !== settings.city ||
    tag !== settings.tag ||
    logo !== (data.meta.logoData || "");

  // ── Kurs Default (auto-save, debounced) ──
  const [kj, setKj] = useState(String(settings.kursJual));
  const [kb, setKb] = useState(String(settings.kursBeli));
  const [savedKurs, setSavedKurs] = useState({
    jual: settings.kursJual,
    beli: settings.kursBeli,
  });
  const kjNum = Number(kj);
  const kbNum = Number(kb);
  const kursValid = Number.isFinite(kjNum) && Number.isFinite(kbNum) && kjNum > 0 && kbNum > 0;

  // ── Mode Gelap ──
  const [dark, setDark] = useState(settings.darkMode);

  // ── Halaman Awal (v1.3.0) ──
  const [halamanAwal, setHalamanAwal] = useState<"toko" | "beranda">(
    settings.halamanAwal === "beranda" ? "beranda" : "toko",
  );
  async function pickHalamanAwal(next: "toko" | "beranda") {
    setHalamanAwal(next);
    await store.saveSettings({ halamanAwal: next });
    toast(
      next === "beranda"
        ? "Aplikasi akan membuka Beranda"
        : "Aplikasi akan membuka Toko",
    );
    await onRefresh();
  }

  // ── Export ──
  const [csvExporting, setCsvExporting] = useState(false);
  const [zipExporting, setZipExporting] = useState(false);
  // Bumps whenever a restore attempt may have written to the error
  // log, so the Log Error section reloads without leaving Settings.
  const [logNonce, setLogNonce] = useState(0);

  // ── Zona bahaya ──
  const [dangerStep, setDangerStep] = useState<null | "first" | "second">(null);
  const [wiping, setWiping] = useState(false);

  async function loadStats() {
    const [c, s, archived] = await Promise.all([
      store.counts(),
      store.getStorageInfo(),
      store.listArchivedOrders(),
    ]);
    setCounts({ ...c, archived: archived.length });
    setStorage(s);
  }

  useEffect(() => {
    void loadStats();
    // Once on mount: the counts are a snapshot, refreshed after a wipe.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Kurs auto-save: the old app saves on every keystroke; the rebuild
  // waits 300ms so a half-typed value never becomes the new default.
  useEffect(() => {
    if (!kursValid) return;
    if (kjNum === savedKurs.jual && kbNum === savedKurs.beli) return;
    const t = window.setTimeout(() => {
      void (async () => {
        await store.saveSettings({ kursJual: kjNum, kursBeli: kbNum });
        setSavedKurs({ jual: kjNum, beli: kbNum });
        await onRefresh();
      })();
    }, 300);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kj, kb]);

  async function saveProfile() {
    if (!profileDirty || savingProfile) return;
    setSavingProfile(true);
    try {
      await store.saveSettings({ name, wa, city, tag });
      if (logo !== (data.meta.logoData || "")) await store.saveLogo(logo);
      setSavedFlash(true);
      window.setTimeout(() => setSavedFlash(false), 2000);
      await onRefresh();
    } finally {
      setSavingProfile(false);
    }
  }

  async function toggleDark() {
    const next = !dark;
    await store.saveSettings({ darkMode: next });
    applyDarkMode(next);
    setDark(next);
    toast(next ? "Mode gelap aktif" : "Mode terang aktif");
  }

  async function pickLogo(file: File | undefined) {
    if (!file) return;
    if (file.size > ORDER_PHOTO_MAX_BYTES) {
      toast("Foto maksimal 4 MB");
      return;
    }
    const dataUrl = await compressImage(file, 400, 0.9);
    if (!dataUrl) {
      toast("Gagal membaca foto");
      return;
    }
    setLogo(dataUrl);
  }

  async function exportCsv() {
    if (csvExporting) return;
    setCsvExporting(true);
    try {
      const { blob, filename } = await store.exportCsv();
      downloadBlob(blob, filename);
      toast(`CSV diexport! (${counts?.orders ?? data.orders.length} pesanan)`);
    } catch {
      toast("Gagal export CSV");
    } finally {
      setCsvExporting(false);
    }
  }

  // The same real legacy ZIP export as the Beranda backup bar
  // (Rein's 2026-12-03 14:26 WIB clarification): the button sits
  // above Export CSV in this section.
  async function exportZip() {
    if (zipExporting) return;
    setZipExporting(true);
    try {
      const { blob, filename } = await store.exportZip();
      downloadBlob(blob, filename);
      await store.markBackedUp();
      toast("Backup ZIP berhasil diexport!");
      await onRefresh();
    } catch {
      toast("Gagal export ZIP");
    } finally {
      setZipExporting(false);
    }
  }

  async function wipe(withBackup: boolean) {
    if (wiping) return;
    setWiping(true);
    try {
      if (withBackup) {
        const { blob, filename } = await store.exportZip();
        downloadBlob(blob, filename);
        await store.markBackedUp();
      }
      await store.clearAllData();
      toast("Semua data pesanan, invoice, customer & katalog produk dihapus.");
      setDangerStep(null);
      await onRefresh();
      await loadStats();
    } finally {
      setWiping(false);
    }
  }

  if (view === "privacy") {
    return <LegalView page={PRIVACY_PAGE} onBack={() => setView("main")} />;
  }
  if (view === "terms") {
    return <LegalView page={TERMS_PAGE} onBack={() => setView("main")} />;
  }

  const diff = savedKurs.jual - savedKurs.beli;
  const statItems = [
    { label: "Pesanan", value: counts?.orders ?? "…", icon: "package" as const },
    { label: "Invoice", value: counts?.invoices ?? "…", icon: "invoice" as const },
    { label: "Pelanggan", value: counts?.buyers ?? "…", icon: "user" as const },
    { label: "Produk", value: counts?.products ?? "…", icon: "cart" as const },
  ];

  return (
    <section aria-labelledby="judul-setting">
      <header className="sticky top-0 z-40 -mx-4 border-b border-line bg-paper/95 px-4 py-2 backdrop-blur-sm">
        <h1
          id="judul-setting"
          className="font-serif text-lg font-bold leading-6 text-maroon-deep"
        >
          Setting
        </h1>
        <p className="text-xs leading-4 text-muted">Toko &amp; Data</p>
      </header>

      <div className="pt-4">
        {/* Quick stats, from the full Dexie counts. */}
        <div className="mb-4 grid grid-cols-4 gap-2">
          {statItems.map((s) => (
            <div
              key={s.label}
              className="rounded-xl border border-line bg-cream p-2 text-center shadow-sm"
            >
              <AppIcon name={s.icon} size={16} className="mx-auto text-maroon" />
              <p className="mt-1 text-base font-bold leading-5 text-ink">{s.value}</p>
              <p className="text-[11px] leading-4 text-muted">{s.label}</p>
            </div>
          ))}
        </div>

        <Section
          title="Mode Gelap"
          icon="moon"
          action={
            <button
              type="button"
              role="switch"
              aria-checked={dark}
              aria-label="Mode Gelap"
              onClick={() => void toggleDark()}
              className={`relative h-8 w-14 shrink-0 rounded-full motion-safe:transition-colors motion-safe:duration-200 ${
                dark ? "bg-maroon" : "bg-line"
              }`}
            >
              <span
                className={`absolute top-1 flex h-6 w-6 items-center justify-center rounded-full bg-white text-maroon shadow motion-safe:transition-all motion-safe:duration-200 ${
                  dark ? "left-7" : "left-1"
                }`}
              >
                <AppIcon name={dark ? "moon" : "sun"} size={14} />
              </span>
            </button>
          }
        />

        <Section title="Halaman Awal" icon="home">
          <p className="mb-3 text-sm leading-relaxed text-ink2">
            Halaman yang pertama dibuka saat aplikasi dibuka.
          </p>
          <div className="flex gap-1.5" role="tablist" aria-label="Halaman awal">
            {(
              [
                { value: "toko", label: "Toko" },
                { value: "beranda", label: "Beranda" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={halamanAwal === tab.value}
                onClick={() => void pickHalamanAwal(tab.value)}
                className={`inline-flex min-h-11 flex-1 items-center justify-center rounded-[10px] px-3 py-2 text-sm font-bold motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] ${
                  halamanAwal === tab.value
                    ? "bg-maroon text-white shadow-sm"
                    : "bg-paper text-ink2 ring-1 ring-line"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          {onReplayTour ? (
            <button
              type="button"
              onClick={onReplayTour}
              className="mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-cream px-3 py-2 text-sm font-semibold text-ink motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
            >
              <AppIcon name="info" size={16} />
              Lihat panduan Beranda
            </button>
          ) : null}
        </Section>

        <SyncSection onRefresh={onRefresh} />

        <Section title="Info Toko" icon="user" dirty={profileDirty}>
          <div className="mb-3 flex items-center gap-3">
            <button
              type="button"
              aria-label="Upload logo toko"
              onClick={() => logoInputRef.current?.click()}
              className="flex h-[60px] w-[60px] shrink-0 items-center justify-center overflow-hidden rounded-xl border-2 border-dashed border-amber-brand bg-amber-pale text-amber-brand motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] hover:border-maroon"
            >
              {logo ? (
                <img src={logo} alt="Logo toko" className="h-full w-full object-cover" />
              ) : (
                <AppIcon name="image" size={20} />
              )}
            </button>
            <div className="flex flex-col gap-1">
              <button
                type="button"
                onClick={() => logoInputRef.current?.click()}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-line bg-cream px-3 py-1.5 text-xs font-semibold text-ink motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
              >
                <AppIcon name="camera" size={14} />
                {logo ? "Ganti Logo" : "Upload Logo"}
              </button>
              {logo ? (
                <button
                  type="button"
                  onClick={() => setLogoConfirm(true)}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-[#dc2626] motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
                >
                  <AppIcon name="trash" size={14} />
                  Hapus Logo
                </button>
              ) : null}
            </div>
            <input
              ref={logoInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              aria-label="Pilih logo toko"
              onChange={(e) => {
                void pickLogo(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </div>
          <div className="space-y-3">
            <div>
              <label className={labelCls} htmlFor="s-name">
                Nama Toko
              </label>
              <input
                id="s-name"
                className={inputCls}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Nama toko"
              />
            </div>
            <div>
              <label className={labelCls} htmlFor="s-wa">
                WhatsApp
              </label>
              <input
                id="s-wa"
                className={inputCls}
                value={wa}
                onChange={(e) => setWa(e.target.value)}
                placeholder="62812xxxx"
                inputMode="tel"
              />
            </div>
            <div>
              <label className={labelCls} htmlFor="s-city">
                Kota
              </label>
              <input
                id="s-city"
                className={inputCls}
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Kota"
              />
            </div>
            <div>
              <label className={labelCls} htmlFor="s-tag">
                Tagline
              </label>
              <input
                id="s-tag"
                className={inputCls}
                value={tag}
                onChange={(e) => setTag(e.target.value)}
                placeholder="Tagline toko"
              />
            </div>
          </div>
          <div className="mt-4 flex items-center gap-3">
            <button
              type="button"
              onClick={() => void saveProfile()}
              disabled={!profileDirty || savingProfile}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-maroon px-4 py-2 text-sm font-bold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] disabled:opacity-50"
            >
              <AppIcon name="save" size={16} />
              {savingProfile ? "Menyimpan..." : "Simpan"}
            </button>
            {savedFlash ? (
              <span className="text-sm font-semibold text-green-brand">Tersimpan</span>
            ) : null}
          </div>
          <p className="mt-3 text-xs leading-5 text-muted">
            Nama, WhatsApp, kota, dan logo dipakai di kertas invoice.
          </p>
        </Section>

        <Section title="Kapasitas Penyimpanan" icon="package">
          {storage ? (
            <>
              <div
                className="h-2.5 w-full overflow-hidden rounded-full bg-line"
                role="progressbar"
                aria-valuenow={Math.round(storage.percent)}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Kapasitas penyimpanan terpakai"
              >
                <div
                  className="h-full rounded-full bg-maroon motion-safe:transition-all motion-safe:duration-300"
                  style={{
                    width: `${storage.percent}%`,
                    backgroundColor: storage.percent > 80 ? "#ef4444" : undefined,
                  }}
                />
              </div>
              <p className="mt-2 text-sm text-ink2">
                Terpakai {storage.usedMB.toFixed(2)} MB dari {storage.limitMB} MB ·{" "}
                {storage.percent.toFixed(1)}%
              </p>
              <p className="mt-1 text-xs leading-5 text-muted">
                Data: {storage.dataMB.toFixed(2)} MB · Foto: {storage.imgMB.toFixed(2)}{" "}
                MB
              </p>
              <p className="mt-1 text-xs leading-5 text-muted">
                Limit: {storage.limitMB} MB
              </p>
            </>
          ) : (
            <p className="text-sm text-muted">Mengukur...</p>
          )}
        </Section>

        <Section title="Kurs Default" icon="currency">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls} htmlFor="s-kj">
                Kurs Jual (¥ → Rp)
              </label>
              <input
                id="s-kj"
                type="number"
                min={1}
                className={inputCls}
                value={kj}
                onChange={(e) => setKj(e.target.value)}
              />
            </div>
            <div>
              <label className={labelCls} htmlFor="s-kb">
                Kurs Beli Default (¥ → Rp)
              </label>
              <input
                id="s-kb"
                type="number"
                min={1}
                className={inputCls}
                value={kb}
                onChange={(e) => setKb(e.target.value)}
              />
            </div>
          </div>
          <p className="mt-3 text-sm">
            Selisih Kurs:{" "}
            <span className={`font-bold ${diff >= 0 ? "text-teal-brand" : "text-[#dc2626]"}`}>
              {formatKursDiff(savedKurs.jual, savedKurs.beli)}
            </span>
          </p>
          <p className="mt-1 text-xs leading-5 text-muted">
            Tersimpan otomatis; pesanan dan invoice baru memakai kurs ini.
          </p>
        </Section>

        <Section title="Backup &amp; Restore" icon="download">
          <div className="flex flex-col items-start gap-2">
            <button
              type="button"
              onClick={() => void exportZip()}
              disabled={zipExporting}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-cream px-3 py-2 text-sm font-semibold text-ink motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] disabled:opacity-60"
            >
              <AppIcon name="save" size={16} />
              {zipExporting ? "Mengexport..." : "Export ZIP"}
            </button>
            <button
              type="button"
              onClick={() => void exportCsv()}
              disabled={csvExporting}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-cream px-3 py-2 text-sm font-semibold text-ink motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] disabled:opacity-60"
            >
              <AppIcon name="download" size={16} />
              {csvExporting ? "Mengexport..." : "Export CSV"}
            </button>
          </div>
          <div className="mt-4 border-t border-line pt-4">
            <RestoreSection
              store={store}
              onRestored={async () => {
                await onRefresh();
                await loadStats();
              }}
              onLogChanged={() => setLogNonce((n) => n + 1)}
            />
          </div>
        </Section>

        {/* Arsip (old Settings archive cards, v18.16.9 L2024-2090):
            the old app kept archiving in Settings, so this section is
            Arsip's primary home — it opens the Arsip screen, where the
            archive-old + photo-cleanup cards live. */}
        <Section title="Arsip" icon="archive">
          <p className="text-sm leading-relaxed text-ink2">
            Pesanan terarsip tidak muncul di daftar aktif. Invoice, profit, dan
            customer tetap utuh, dan arsip bisa dikembalikan kapan saja.
          </p>
          <p className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-amber-pale px-2 py-1 text-xs font-bold text-maroon-deep">
            <AppIcon name="archive" size={14} />
            {counts === null
              ? "Menghitung..."
              : counts.archived > 0
                ? `${counts.archived} pesanan terarsip`
                : "Belum ada pesanan terarsip"}
          </p>
          <div className="mt-3">
            <button
              type="button"
              onClick={onOpenArchive}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-maroon px-4 py-2 text-sm font-bold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
            >
              <AppIcon name="archive" size={16} />
              Buka Arsip
            </button>
          </div>
        </Section>

        <section className="mb-4 rounded-xl border border-amber-brand bg-amber-pale p-4 shadow-sm">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-bold text-maroon-deep">
            <AppIcon name="warn" size={16} />
            Zona Bahaya
          </h2>
          <p className="text-sm leading-relaxed text-ink2">
            Hapus seluruh pesanan, invoice, dan data customer. Pengaturan toko
            dan kurs <strong>tidak ikut terhapus</strong>.
          </p>
          <button
            type="button"
            onClick={() => setDangerStep("first")}
            className="mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-[#dc2626] px-4 py-2 text-sm font-bold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            <AppIcon name="trash" size={16} />
            Hapus Pesanan, Invoice &amp; Customer
          </button>
        </section>

        <Section title="Informasi Aplikasi" icon="info">
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Versi</dt>
              <dd className="font-semibold text-ink">v{APP_VERSION}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Lisensi</dt>
              <dd className="font-semibold text-ink">Proprietary</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted">IDB Schema</dt>
              <dd className="font-semibold text-ink">v{DEXIE_SCHEMA_VERSION}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Data di Memori</dt>
              <dd className="text-right font-semibold text-ink">
                {counts
                  ? `${counts.orders} pesanan · ${counts.invoices} invoice · ${counts.buyers} pelanggan · ${counts.products} produk (semua)`
                  : "Memuat..."}
              </dd>
            </div>
          </dl>
          <div className="mt-4 border-t border-line pt-3" data-testid="update-settings">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-ink">Pembaruan Aplikasi</p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted">
                  {update.status === "available" && update.availableVersion
                    ? `v${update.availableVersion} tersedia — Anda memakai v${update.currentVersion}.`
                    : update.status === "checking"
                      ? "Memeriksa pembaruan…"
                      : update.status === "unknown"
                        ? "Tidak bisa memeriksa pembaruan. Coba lagi saat online."
                        : `Anda memakai versi terbaru (v${update.currentVersion}).`}
                </p>
                {update.status === "available" && update.notes ? (
                  <p className="mt-1 text-xs leading-relaxed text-ink2">{update.notes}</p>
                ) : null}
              </div>
              {update.status === "available" ? (
                <button
                  type="button"
                  onClick={update.applyUpdate}
                  className="inline-flex min-h-10 shrink-0 items-center rounded-lg bg-maroon px-4 py-2 text-sm font-bold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
                >
                  Perbarui
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void update.checkForUpdate(true)}
                  disabled={update.checking}
                  className="inline-flex min-h-10 shrink-0 items-center rounded-lg bg-cream px-4 py-2 text-sm font-bold text-ink2 ring-1 ring-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] disabled:opacity-60"
                >
                  {update.checking ? "Memeriksa…" : "Periksa Pembaruan"}
                </button>
              )}
            </div>
          </div>
          <div className="mt-4 space-y-1 border-t border-line pt-3">
            <button
              type="button"
              onClick={() => setView("privacy")}
              className="flex w-full items-center justify-between py-2 text-left text-sm font-semibold text-ink motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.99]"
            >
              <span className="flex items-center gap-2">
                <AppIcon name="info" size={16} className="text-maroon" />
                Kebijakan Privasi
              </span>
              <AppIcon name="chevron-right" size={16} className="text-muted" />
            </button>
            <button
              type="button"
              onClick={() => setView("terms")}
              className="flex w-full items-center justify-between py-2 text-left text-sm font-semibold text-ink motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.99]"
            >
              <span className="flex items-center gap-2">
                <AppIcon name="clipboard" size={16} className="text-maroon" />
                Syarat &amp; Ketentuan
              </span>
              <AppIcon name="chevron-right" size={16} className="text-muted" />
            </button>
          </div>
          <p className="mt-3 text-center text-xs text-muted">
            © {new Date().getFullYear()} Alzam A. Hak cipta dilindungi.
          </p>
        </Section>

        <Section title="Log Error" icon="warn">
          <ErrorLogSection store={store} refreshKey={logNonce} />
        </Section>
      </div>

      <Modal
        open={logoConfirm}
        onClose={() => setLogoConfirm(false)}
        title="Hapus Logo?"
      >
        <p className="text-sm leading-relaxed text-ink2">
          Logo toko akan dihapus dari profil saat perubahan disimpan — kertas
          invoice kembali tanpa logo. Logo bisa diunggah lagi kapan saja.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setLogoConfirm(false)}
            className="inline-flex min-h-11 items-center rounded-lg border border-line bg-cream px-4 py-2 text-sm font-semibold text-ink motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => {
              setLogo("");
              setLogoConfirm(false);
            }}
            className="inline-flex min-h-11 items-center rounded-lg bg-[#dc2626] px-4 py-2 text-sm font-bold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Hapus Logo
          </button>
        </div>
      </Modal>

      <Modal
        open={dangerStep === "first"}
        onClose={() => setDangerStep(null)}
        title="Hapus Semua Data?"
      >
        <p className="text-sm leading-relaxed text-ink2">
          Seluruh pesanan, invoice, dan data customer akan dihapus permanen.
          Pengaturan toko &amp; kurs tetap tersimpan.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setDangerStep(null)}
            className="inline-flex min-h-11 items-center rounded-lg border border-line bg-cream px-4 py-2 text-sm font-semibold text-ink motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => setDangerStep("second")}
            className="inline-flex min-h-11 items-center rounded-lg bg-[#dc2626] px-4 py-2 text-sm font-bold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
          >
            Lanjut
          </button>
        </div>
      </Modal>

      <Modal
        open={dangerStep === "second"}
        onClose={() => setDangerStep(null)}
        title="Hapus Permanen?"
      >
        <p className="text-sm leading-relaxed text-ink2">
          Tindakan ini tidak bisa dibatalkan. Sangat disarankan backup data
          terlebih dahulu sebelum melanjutkan.
        </p>
        <div className="mt-4 flex flex-col gap-2">
          <button
            type="button"
            onClick={() => void wipe(true)}
            disabled={wiping}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-maroon px-4 py-2 text-sm font-bold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] disabled:opacity-60"
          >
            <AppIcon name="save" size={16} />
            {wiping ? "Menghapus..." : "Backup & Lanjut Hapus"}
          </button>
          <button
            type="button"
            onClick={() => void wipe(false)}
            disabled={wiping}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-[#dc2626] px-4 py-2 text-sm font-bold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] disabled:opacity-60"
          >
            <AppIcon name="trash" size={16} />
            {wiping ? "Menghapus..." : "Hapus Tanpa Backup"}
          </button>
          <button
            type="button"
            onClick={() => setDangerStep(null)}
            disabled={wiping}
            className="inline-flex min-h-11 items-center justify-center rounded-lg border border-line bg-cream px-4 py-2 text-sm font-semibold text-ink motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98] disabled:opacity-60"
          >
            Batal
          </button>
        </div>
      </Modal>
    </section>
  );
}
