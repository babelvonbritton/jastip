"use client";

import { useAppUpdate } from "./AppUpdateProvider";
import { AppIcon } from "./icons";

export default function UpdateBanner() {
  const { availableVersion, notes, dismiss, applyUpdate } = useAppUpdate();
  if (!availableVersion) return null;
  return (
    <div
      role="status"
      data-testid="update-banner"
      className="mt-2 rounded-xl border border-amber-brand bg-amber-pale p-3"
    >
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-maroon text-white">
          <AppIcon name="refresh" size={15} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold leading-5 text-maroon-deep">
            Pembaruan tersedia — v{availableVersion}
          </p>
          {notes ? (
            <p className="mt-0.5 text-xs leading-relaxed text-ink2">{notes}</p>
          ) : null}
        </div>
      </div>
      <div className="mt-2.5 flex gap-2">
        <button
          type="button"
          onClick={applyUpdate}
          className="inline-flex min-h-10 flex-1 items-center justify-center rounded-lg bg-maroon px-4 py-2 text-sm font-bold text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
        >
          Perbarui
        </button>
        <button
          type="button"
          onClick={dismiss}
          className="inline-flex min-h-10 flex-1 items-center justify-center rounded-lg bg-cream px-4 py-2 text-sm font-bold text-ink2 ring-1 ring-line motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-[0.98]"
        >
          Nanti
        </button>
      </div>
    </div>
  );
}
