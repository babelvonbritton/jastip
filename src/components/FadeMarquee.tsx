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

let measureCtx: CanvasRenderingContext2D | null | undefined;
function getMeasureCtx(): CanvasRenderingContext2D | null {
  if (measureCtx === undefined) {
    const canvas =
      typeof document !== "undefined" ? document.createElement("canvas") : null;
    measureCtx = canvas?.getContext("2d") ?? null;
  }
  return measureCtx;
}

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
    if (
      typeof window.matchMedia === "function" &&
      window.matchMedia("(hover: hover)").matches
    )
      return;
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
