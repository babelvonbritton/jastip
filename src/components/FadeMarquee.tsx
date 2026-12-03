"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { marqueeDuration, MARQUEE_MIN_OVERFLOW_PX } from "@/lib/marquee";

// One marquee plays at a time across the whole app (old app: one
// .td-mq-play per #profit-content via event delegation). The provider
// owns the active id; a tap on an item activates it, a tap elsewhere
// (or on the same item) stops it. Desktop hover is pure CSS under
// @media(hover:hover) — no JS — exactly like the old app.
const MarqueeContext = createContext<{
  activeId: string | null;
  activate: (id: string | null) => void;
}>({ activeId: null, activate: () => {} });

export function MarqueeProvider({ children }: { children: ReactNode }) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const activate = useCallback((id: string | null) => setActiveId(id), []);
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if ((event.target as HTMLElement | null)?.closest?.("[data-fm]")) return;
      setActiveId(null);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);
  return (
    <MarqueeContext.Provider value={{ activeId, activate }}>
      {children}
    </MarqueeContext.Provider>
  );
}

// Shared canvas for measuring text width. The old app's
// initTableMarquee measures with canvas.measureText() because in a
// table with fixed layout + overflow hidden the browser does not
// track overflow — td.scrollWidth always equals td.clientWidth.
let measureCtx: CanvasRenderingContext2D | null | undefined;
function getMeasureCtx(): CanvasRenderingContext2D | null {
  if (measureCtx === undefined) {
    const canvas =
      typeof document !== "undefined" ? document.createElement("canvas") : null;
    measureCtx = canvas?.getContext("2d") ?? null;
  }
  return measureCtx;
}

// A truncated line with a fade at its end; the text scrolls
// (marquee) only while this item is tapped (touch) or hovered
// (desktop) — never all at once. The fade mask applies only when
// the text actually overflows. The inner content may hold inline
// badges and a block sub-line (e.g. "+Shipping JP-ID …" under the
// code): like the old app, the whole inner scrolls as one unit and
// the width is measured from its full text.
export function FadeMarquee({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  const id = useId();
  const { activeId, activate } = useContext(MarqueeContext);
  const outerRef = useRef<HTMLSpanElement | null>(null);
  const innerRef = useRef<HTMLSpanElement | null>(null);
  const [overflow, setOverflow] = useState(0);

  const measure = useCallback(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner) return;
    const ctx = getMeasureCtx();
    if (!ctx) {
      setOverflow(0);
      return;
    }
    const cs = getComputedStyle(inner);
    ctx.font = `${cs.fontStyle} ${cs.fontVariant} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const textW = ctx.measureText(inner.textContent ?? "").width;
    const next =
      textW - outer.clientWidth > MARQUEE_MIN_OVERFLOW_PX
        ? Math.ceil(textW - outer.clientWidth)
        : 0;
    setOverflow((prev) => (prev === next ? prev : next));
  }, []);

  useLayoutEffect(() => {
    measure();
    const outer = outerRef.current;
    if (!outer || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(outer);
    return () => ro.disconnect();
  }, [measure, children]);

  // Fonts can load after first paint; re-measure once they settle
  // so the fade isn't based on a fallback font's metrics.
  useEffect(() => {
    let on = true;
    document.fonts?.ready
      .then(() => {
        if (on) measure();
      })
      .catch(() => {});
    return () => {
      on = false;
    };
  }, [measure]);

  const playing = activeId === id;
  const overflowing = overflow > 0;

  function onTap(event: React.MouseEvent) {
    if (!overflowing) return;
    // Desktop hover is CSS-only; the tap toggle is for touch.
    // matchMedia is missing in jsdom — treat that as touch, never
    // throw on tap.
    if (
      typeof window.matchMedia === "function" &&
      window.matchMedia("(hover: hover)").matches
    )
      return;
    // The item may sit inside another clickable (e.g. a batch card
    // header): the tap scrolls the text, it must not also toggle
    // the parent. Short text falls through to the parent as usual.
    event.stopPropagation();
    activate(playing ? null : id);
  }

  return (
    <span
      ref={outerRef}
      data-fm
      onClick={onTap}
      className={`fm${overflowing ? " fm-overflow" : ""}${playing ? " fm-play" : ""}${
        className ? ` ${className}` : ""
      }`}
      style={
        overflowing
          ? ({
              "--fm-ov": `${-overflow}px`,
              "--fm-dur": `${marqueeDuration(overflow).toFixed(1)}s`,
            } as CSSProperties)
          : undefined
      }
    >
      <span ref={innerRef} className="fm-inner">
        {children}
      </span>
    </span>
  );
}
