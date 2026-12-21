"use client";

import { AppIcon, type IconName } from "./icons";

// Centered empty state: icon, title, and optional sub-line. The
// icon carries mx-auto because Tailwind preflight makes svg
// display:block, so text-center alone leaves it at the left edge
// while the text centers (the Customer/Produk bug, v1.6.6).
export default function EmptyState({
  icon,
  iconSize = 32,
  title,
  sub,
  card = false,
}: {
  icon?: IconName;
  iconSize?: number;
  title: string;
  sub?: string;
  card?: boolean;
}) {
  return (
    <div
      className={
        card
          ? "rounded-xl border border-line bg-cream px-4 py-10 text-center shadow-sm"
          : "py-10 text-center text-muted"
      }
    >
      {icon ? (
        <p aria-hidden="true">
          <AppIcon name={icon} size={iconSize} className={card ? "mx-auto text-muted" : "mx-auto"} />
        </p>
      ) : null}
      <p className={`${icon ? "mt-2 " : ""}font-bold ${card ? "text-maroon-deep" : "text-ink2"}`}>
        {title}
      </p>
      {sub ? <p className={`mt-1 text-sm${card ? " text-muted" : ""}`}>{sub}</p> : null}
    </div>
  );
}
