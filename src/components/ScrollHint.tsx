import { useCallback, useEffect, useRef, useState } from "react";
import { scrollEdgeState, type ScrollEdges } from "@/lib/scroll-edges";
import { AppIcon } from "@/components/icons";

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

// Menampilkan fade tepi area geser horizontal, dengan panah opsional.
function Fade({
  side,
  fadeTo,
  visible,
  testId,
  arrows,
}: {
  side: "left" | "right";
  fadeTo: string;
  visible: boolean;
  testId: string;
  arrows: boolean;
}) {
  const stop = arrows ? "65%" : "82%";
  const gradient =
    side === "right"
      ? `linear-gradient(to right, transparent, ${fadeTo} ${stop})`
      : `linear-gradient(to left, transparent, ${fadeTo} ${stop})`;
  return (
    <div
      aria-hidden="true"
      data-testid={testId}
      className={`pointer-events-none absolute inset-y-0 ${
        side === "right" ? "right-0 justify-end" : "left-0 justify-start"
      } flex ${arrows ? "w-11" : "w-14"} items-center transition-opacity duration-200 ${
        visible ? "opacity-100" : "opacity-0"
      }`}
      style={{ background: gradient }}
    >
      {arrows ? (
        <span className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-maroon text-white shadow">
          <AppIcon name={side === "right" ? "chevron-right" : "chevron-left"} size={13} />
        </span>
      ) : null}
    </div>
  );
}

export function ScrollHint({
  fadeTo,
  atStart,
  atEnd,
  flush = false,
  arrows = true,
}: {
  fadeTo: string;
  atStart: boolean;
  atEnd: boolean;
  flush?: boolean;
  arrows?: boolean;
}) {
  const inset = flush ? "inset-0" : "inset-y-1 inset-x-1";
  return (
    <div aria-hidden="true" className={`no-print pointer-events-none absolute ${inset}`}>
      <Fade side="left" fadeTo={fadeTo} visible={!atStart} testId="scroll-hint-left" arrows={arrows} />
      <Fade side="right" fadeTo={fadeTo} visible={!atEnd} testId="scroll-hint-right" arrows={arrows} />
    </div>
  );
}
