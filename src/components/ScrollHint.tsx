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
