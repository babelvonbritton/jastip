"use client";

import { useMemo, type CSSProperties } from "react";
import { withBasePath } from "@/lib/basePath";

// Momiji leaf field for the Beranda dashboard: still leaves
// scattered at randomized-but-seeded positions (stable between
// renders, no wallpaper repeat) plus falling leaves in stratified
// lanes across the full width, corners included, drifting toward
// the center. Positive delays mean the fall starts empty and
// leaves appear gradually. Rendered only while Beranda is active.
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export default function MomijiField() {
  const { still, falling } = useMemo(() => {
    const rnd = mulberry32(20261214);
    const still = Array.from({ length: 26 }, () => ({
      size: 30 + rnd() * 46,
      left: rnd() * 96,
      top: rnd() * 96,
      opacity: 0.07 + rnd() * 0.11,
      rotate: Math.floor(rnd() * 360),
    }));
    const falling = Array.from({ length: 11 }, (_, j) => {
      const lane = (j + rnd() * 0.85) / 11;
      return {
        size: 30 + rnd() * 30,
        left: lane * 104 - 4,
        opacity: 0.45 + rnd() * 0.3,
        duration: 15 + rnd() * 10,
        delay: 0.3 + rnd() * 6,
        dx: (lane < 0.5 ? 1 : -1) * (6 + rnd() * 8),
      };
    });
    return { still, falling };
  }, []);
  const src = withBasePath("/momiji-leaf.png");
  return (
    <div className="momiji-field" aria-hidden="true">
      {still.map((leaf, i) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={`still-${i}`}
          src={src}
          alt=""
          style={{
            width: leaf.size,
            left: `${leaf.left}%`,
            top: `${leaf.top}%`,
            opacity: leaf.opacity,
            transform: `rotate(${leaf.rotate}deg)`,
          }}
        />
      ))}
      {falling.map((leaf, i) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={`fall-${i}`}
          src={src}
          alt=""
          className="momiji-fall"
          style={
            {
              width: leaf.size,
              left: `${leaf.left}%`,
              animationDuration: `${leaf.duration}s`,
              animationDelay: `${leaf.delay}s`,
              "--o": leaf.opacity,
              "--dx": `${leaf.dx}vw`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}
