"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AppIcon } from "@/components/icons";
import {
  DOUBLE_TAP_ZOOM,
  MIN_ZOOM,
  clampPan,
  clampZoom,
  fitSize,
  zoomAtPoint,
  zoomStep,
  type Point,
} from "@/lib/lightbox";

export default function Lightbox({
  src,
  alt,
  open,
  onClose,
}: {
  src: string | null;
  alt: string;
  open: boolean;
  onClose: () => void;
}) {
  const [scale, setScale] = useState(1);
  const [translate, setTranslate] = useState<Point>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const closingIntent = useRef(false);
  const naturalRef = useRef({ w: 0, h: 0 });
  const imgSizeRef = useRef({ w: 0, h: 0 });
  const pointers = useRef(new Map<number, Point>());
  const pinchRef = useRef<{ dist: number; scale: number; translate: Point; mid: Point } | null>(null);
  const dragRef = useRef<{ start: Point; startT: Point; moved: boolean } | null>(null);
  const lastTapRef = useRef<{ t: number; at: Point } | null>(null);
  const viewRef = useRef({ scale, translate });
  viewRef.current = { scale, translate };

  // Zoom/pan reset whenever the image changes or the viewer closes.
  useEffect(() => {
    setScale(1);
    setTranslate({ x: 0, y: 0 });
    setDragging(false);
    pointers.current.clear();
    pinchRef.current = null;
    dragRef.current = null;
    lastTapRef.current = null;
  }, [src, open]);

  useEffect(() => {
    setReducedMotion(
      typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    );
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      closingIntent.current = false;
      dialog.showModal();
    } else if (!open && dialog.open) {
      closingIntent.current = true;
      dialog.close();
    }
  }, [open, src]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const onCancel = (event: Event) => {
      event.preventDefault();
      onCloseRef.current();
    };
    const onCloseEvent = () => {
      if (!closingIntent.current) onCloseRef.current();
    };
    dialog.addEventListener("cancel", onCancel);
    dialog.addEventListener("close", onCloseEvent);
    return () => {
      dialog.removeEventListener("cancel", onCancel);
      dialog.removeEventListener("close", onCloseEvent);
    };
  }, [src]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  const recomputeSize = useCallback(() => {
    const n = naturalRef.current;
    if (!n.w || !n.h) return;
    imgSizeRef.current = fitSize(n.w, n.h, window.innerWidth, window.innerHeight);
    const vp = { w: window.innerWidth, h: window.innerHeight };
    setTranslate((t) => clampPan(t, viewRef.current.scale, imgSizeRef.current, vp));
  }, []);

  // A rotation while open refits the image and re-clamps the pan.
  useEffect(() => {
    if (!open) return;
    window.addEventListener("resize", recomputeSize);
    return () => window.removeEventListener("resize", recomputeSize);
  }, [open, recomputeSize]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!open || !stage) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const vp = { w: window.innerWidth, h: window.innerHeight };
      const { scale: s, translate: t } = viewRef.current;
      const next = clampZoom(s * Math.exp(-e.deltaY * 0.002));
      if (next === s) return;
      const focal = { x: e.clientX - vp.w / 2, y: e.clientY - vp.h / 2 };
      setScale(next);
      setTranslate(clampPan(zoomAtPoint(s, next, focal, t), next, imgSizeRef.current, vp));
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [open ]);

  function zoomByStep(dir: 1 | -1) {
    const vp = { w: window.innerWidth, h: window.innerHeight };
    const { scale: s, translate: t } = viewRef.current;
    const next = zoomStep(s, dir);
    if (next === s) return;
    setScale(next);
    setTranslate(clampPan(zoomAtPoint(s, next, { x: 0, y: 0 }, t), next, imgSizeRef.current, vp));
  }

  function toggleZoomAt(at: Point) {
    const vp = { w: window.innerWidth, h: window.innerHeight };
    const { scale: s, translate: t } = viewRef.current;
    if (s > 1) {
      setScale(MIN_ZOOM);
      setTranslate({ x: 0, y: 0 });
      return;
    }
    const next = DOUBLE_TAP_ZOOM;
    const focal = { x: at.x - vp.w / 2, y: at.y - vp.h / 2 };
    setScale(next);
    setTranslate(clampPan(zoomAtPoint(s, next, focal, t), next, imgSizeRef.current, vp));
  }

  function tapInsideImage(at: Point): boolean {
    const vp = { w: window.innerWidth, h: window.innerHeight };
    const { scale: s, translate: t } = viewRef.current;
    const size = imgSizeRef.current;
    const cx = vp.w / 2 + t.x;
    const cy = vp.h / 2 + t.y;
    return Math.abs(at.x - cx) <= (size.w * s) / 2 && Math.abs(at.y - cy) <= (size.h * s) / 2;
  }

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinchRef.current = {
        dist: Math.hypot(b.x - a.x, b.y - a.y),
        scale: viewRef.current.scale,
        translate: viewRef.current.translate,
        mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      };
      dragRef.current = null;
      return;
    }
    if (pointers.current.size === 1) {
      dragRef.current = {
        start: { x: e.clientX, y: e.clientY },
        startT: viewRef.current.translate,
        moved: false,
      };
    }
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const vp = { w: window.innerWidth, h: window.innerHeight };
    if (pinchRef.current && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const p = pinchRef.current;
      if (dist <= 0) return;
      const next = clampZoom(p.scale * (dist / p.dist));
      const focal = { x: mid.x - vp.w / 2, y: mid.y - vp.h / 2 };
      setDragging(true);
      setScale(next);
      setTranslate(clampPan(zoomAtPoint(p.scale, next, focal, p.translate), next, imgSizeRef.current, vp));
      return;
    }
    const d = dragRef.current;
    if (d && viewRef.current.scale > 1) {
      const dx = e.clientX - d.start.x;
      const dy = e.clientY - d.start.y;
      if (Math.abs(dx) + Math.abs(dy) > 6) {
        d.moved = true;
        setDragging(true);
      }
      if (d.moved) {
        setTranslate(
          clampPan(
            { x: d.startT.x + dx, y: d.startT.y + dy },
            viewRef.current.scale,
            imgSizeRef.current,
            vp,
          ),
        );
      }
    }
  }

  function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    const wasPinch = pinchRef.current !== null;
    pointers.current.delete(e.pointerId);
    if (wasPinch) {
      pinchRef.current = null;
      setDragging(false);
      return;
    }
    const d = dragRef.current;
    dragRef.current = null;
    setDragging(false);
    if (!d || d.moved) return;
    const at = { x: e.clientX, y: e.clientY };
    const now = Date.now();
    const last = lastTapRef.current;
    if (last && now - last.t < 300 && Math.hypot(at.x - last.at.x, at.y - last.at.y) < 14) {
      lastTapRef.current = null;
      toggleZoomAt(at);
      return;
    }
    lastTapRef.current = { t: now, at };
    if (!tapInsideImage(at)) onClose();
  }

  function onPointerCancel(e: React.PointerEvent<HTMLDivElement>) {
    pointers.current.delete(e.pointerId);
    pinchRef.current = null;
    dragRef.current = null;
    setDragging(false);
  }

  if (!src) return null;

  const ctrlBtn =
    "flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/15 text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-95 disabled:opacity-40";
  return (
    <dialog
      ref={dialogRef}
      aria-label={alt}
      data-testid="lightbox"
      onClick={(e) => e.stopPropagation()}
      className="lightbox-dialog fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none border-0 bg-black/85 p-0"
    >
      <div
        ref={stageRef}
        className="absolute inset-0 touch-none select-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
      >
        <div className="flex h-full w-full items-center justify-center overflow-hidden">
          <div
            style={{
              transform: `translate(${translate.x}px, ${translate.y}px) scale(${scale})`,
              transition:
                dragging || reducedMotion ? "none" : "transform 150ms ease-out",
            }}
          >
            <img
              src={src}
              alt={alt}
              draggable={false}
              onLoad={(e) => {
                const img = e.currentTarget;
                naturalRef.current = { w: img.naturalWidth, h: img.naturalHeight };
                imgSizeRef.current = fitSize(
                  img.naturalWidth,
                  img.naturalHeight,
                  window.innerWidth,
                  window.innerHeight,
                );
              }}
              className="max-h-[82vh] max-w-[92vw] rounded-xl object-contain"
            />
          </div>
        </div>
      </div>
      <button
        type="button"
        aria-label="Tutup"
        autoFocus
        onClick={onClose}
        className="absolute right-3 top-3 z-10 flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white motion-safe:transition-all motion-safe:duration-150 motion-safe:active:scale-95"
      >
        <AppIcon name="close" size={20} />
      </button>
      <div className="absolute bottom-5 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1 rounded-full bg-white/15 p-1 text-white">
        <button
          type="button"
          aria-label="Perkecil"
          disabled={scale <= MIN_ZOOM}
          onClick={() => zoomByStep(-1)}
          className={ctrlBtn}
        >
          <AppIcon name="minus" size={20} />
        </button>
        <span aria-live="polite" className="min-w-14 text-center text-sm font-bold tabular-nums">
          {Math.round(scale * 100)}%
        </span>
        <button
          type="button"
          aria-label="Perbesar"
          disabled={scale >= 4}
          onClick={() => zoomByStep(1)}
          className={ctrlBtn}
        >
          <AppIcon name="plus" size={20} />
        </button>
      </div>
    </dialog>
  );
}
