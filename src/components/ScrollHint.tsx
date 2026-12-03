// One shared scroll affordance for the horizontal strips (status
// subtabs, bulk-action bar): a fade + maroon chevron at each end
// that still has content. Both strips use this same component — the
// v0.4.5 mockup hid the chevron with .strip-only selectors, so the
// bulk bar's chevron never disappeared; a shared implementation
// cannot repeat that split. The fades are pointer-events-none, so
// they never block taps on the tabs or buttons underneath.
import { useCallback, useEffect, useRef, useState } from "react";
import { scrollEdgeState, type ScrollEdges } from "@/lib/scroll-edges";
import { AppIcon } from "@/components/icons";

// Tracks one scroll container's edges. A callback ref (not an
// effect-on-mount) owns the listeners, because both strips mount and
// unmount — the bulk bar appears only while something is selected,
// the strip only while the orders view is active — and a mount-only
// effect would never re-register after a remount.
export function useScrollEdges() {
  const [edges, setEdges] = useState<ScrollEdges>({ atStart: true, atEnd: true });
  const cleanupRef = useRef<(() => void) | null>(null);
  const scrollRef = useCallback((el: HTMLDivElement | null) => {
    cleanupRef.current?.();
    cleanupRef.current = null;
    if (!el) return;
    const update = () => {
      const next = scrollEdgeState(el);
      setEdges((prev) =>
        prev.atStart === next.atStart && prev.atEnd === next.atEnd ? prev : next,
      );
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    const ro =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    ro?.observe(el);
    const mo =
      typeof MutationObserver !== "undefined"
        ? new MutationObserver(update)
        : null;
    mo?.observe(el, { childList: true, subtree: true });
    cleanupRef.current = () => {
      el.removeEventListener("scroll", update);
      ro?.disconnect();
      mo?.disconnect();
    };
  }, []);
  useEffect(() => () => cleanupRef.current?.(), []);
  return { scrollRef, atStart: edges.atStart, atEnd: edges.atEnd };
}

function Fade({
  side,
  fadeTo,
  visible,
  testId,
}: {
  side: "left" | "right";
  fadeTo: string;
  visible: boolean;
  testId: string;
}) {
  const gradient =
    side === "right"
      ? `linear-gradient(to right, transparent, ${fadeTo} 65%)`
      : `linear-gradient(to left, transparent, ${fadeTo} 65%)`;
  return (
    <div
      aria-hidden="true"
      data-testid={testId}
      className={`pointer-events-none absolute inset-y-0 ${
        side === "right" ? "right-0 justify-end" : "left-0 justify-start"
      } flex w-11 items-center transition-opacity duration-200 ${
        visible ? "opacity-100" : "opacity-0"
      }`}
      style={{ background: gradient }}
    >
      <span className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-maroon text-white shadow">
        <AppIcon name={side === "right" ? "chevron-right" : "chevron-left"} size={13} />
      </span>
    </div>
  );
}

// Renders inside the strip's relative wrapper, over the scroll
// element's edges — as a SIBLING of the scroll element, never a
// child of it: an absolutely-positioned descendant of a scroller
// scrolls with its content, so a hint inside the scroller drifts
// mid-table once scrolled (v0.10.1, Omzet Per Batch). `fadeTo` is
// the strip's own background colour (CSS var, so it stays tied to
// the token); `flush` puts the fades at the container's outer edge
// (bulk bar), otherwise they sit inside the strip's padding like
// the mockup.
export function ScrollHint({
  fadeTo,
  atStart,
  atEnd,
  flush = false,
}: {
  fadeTo: string;
  atStart: boolean;
  atEnd: boolean;
  flush?: boolean;
}) {
  const inset = flush ? "inset-0" : "inset-y-1 inset-x-1";
  return (
    <div aria-hidden="true" className={`pointer-events-none absolute ${inset}`}>
      <Fade side="left" fadeTo={fadeTo} visible={!atStart} testId="scroll-hint-left" />
      <Fade side="right" fadeTo={fadeTo} visible={!atEnd} testId="scroll-hint-right" />
    </div>
  );
}
