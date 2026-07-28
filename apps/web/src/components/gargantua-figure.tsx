'use client';

import { useEffect, useRef, useState } from 'react';

import type { GargantuaSettings } from '@voynote/canvas';

/**
 * Chapter 03's figure: the wastebasket, ray-traced.
 *
 * This was a CSS approximation — an orange radial gradient with a black circle
 * over it. It read as a clip-art eclipse next to a hero that renders the real
 * thing forty ray-march steps deep, and the gap between the two was the most
 * obviously fake pixel on the page. So this is now the same `GargantuaLayer`
 * the board uses: the same geodesic integration, the same photon ring, the same
 * bloom. Nothing here is a picture *of* the feature.
 *
 * ### Why it can afford to be
 *
 * The original objection to WebGL down here was cost, and it was a fair one:
 * this is the most expensive shader in the project and it sits below the fold
 * on a page most visitors will scroll past. Three things settle it.
 *
 * - **The module is not in the page's JavaScript.** The shader loads on first
 *   sight of the figure, not on page load, so a visitor who never scrolls this
 *   far never downloads it.
 * - **It only runs while you are looking at it.** An `IntersectionObserver`
 *   starts the loop on entry and stops it on exit, and leaving the section
 *   disposes the GL context outright rather than parking it.
 * - **It runs at 30fps and at most 2× density,** the same clamps the board
 *   uses, because the disc turns slowly and nobody has ever noticed.
 *
 * Idle cost, once you have scrolled past, is therefore zero — the same
 * standard the canvas holds itself to.
 *
 * ### Reduced motion, and no WebGL
 *
 * `prefers-reduced-motion` draws one frame and stops: still the real hole,
 * simply not turning. Without WebGL2 the CSS silhouette below stands in, which
 * is what the Canvas2D renderer does on the board for the same reason.
 */

/**
 * The grade, which is not the board's.
 *
 * The board's Gargantua is graded from the author's saved BlackHolock settings,
 * and those sit at 8° — very nearly edge-on, which is the film's shot. Edge-on
 * is right on the board, where the hole is furniture at the far end of a wide
 * space. In a small figure it collapses to a bright horizontal bar. Tilted to
 * 17° the disc opens into a ring and the lensed image of its own far side rises
 * over the top of the shadow, which is the thing worth showing: it is the part
 * no gradient can fake.
 */
const FIGURE_GRADE: GargantuaSettings = {
  discBrightness: 2.3,
  discSpeed: 3.1,
  inclination: 17,
  doppler: 0.42,
  /* Denser than the board's sky, because here the lensing *is* the subject:
     these are the stars that bend into arcs around the shadow. */
  starDensity: 1.35,
  accent: '#FF5733',
  bloom: 0.32,
  intensity: 1,
};

/** Frames per second. The board's clamp, for the board's reason. */
const FRAME_MS = 32;
/** Shadow radius as a fraction of the shorter side of the figure. */
const RADIUS_RATIO = 0.15;

export function GargantuaFigure({ caption }: { caption: string }) {
  const box = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  /** Set when WebGL2 is missing, so the silhouette takes over. */
  const [unsupported, setUnsupported] = useState(false);

  useEffect(() => {
    const host = box.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;

    let cancelled = false;
    let handle = 0;
    /** Held so the observer's exit branch can tear down what entry built. */
    let layer: { supported: boolean; render: RenderFn; dispose: () => void } | null = null;

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const start = performance.now();

    const draw = (now: number) => {
      if (!layer) return;

      const width = host.clientWidth;
      const height = host.clientHeight;
      if (width < 2 || height < 2) return;

      const radius = Math.min(width, height) * RADIUS_RATIO;

      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;

      layer.render(width, height, Math.min(window.devicePixelRatio || 1, 2), {
        centerX: width / 2,
        centerY: height / 2,
        radius,
        time: (now - start) / 1000,
        // The board raises this while a note is being dragged in. Nothing is
        // being dragged into a picture.
        armed: false,
        reduceMotion,
        settings: FIGURE_GRADE,
      });
    };

    let lastDraw = 0;
    const loop = (now: number) => {
      handle = requestAnimationFrame(loop);
      if (now - lastDraw < FRAME_MS) return;
      lastDraw = now;
      draw(now);
    };

    /** Build the layer the first time the figure is seen, not before. */
    const wake = async () => {
      if (layer || cancelled) return;

      // Dynamic, so the shader is not in the landing page's bundle. A visitor
      // who never reaches chapter three never pays for it.
      const { GargantuaLayer } = await import('@voynote/canvas');
      if (cancelled) return;

      const created = new GargantuaLayer(canvas);
      if (!created.supported) {
        created.dispose();
        setUnsupported(true);
        return;
      }

      layer = created;
      if (reduceMotion) {
        // One frame, and then nothing: the hole, held still.
        draw(performance.now());
        return;
      }
      handle = requestAnimationFrame(loop);
    };

    const sleep = () => {
      cancelAnimationFrame(handle);
      handle = 0;
      layer?.dispose();
      layer = null;
    };

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) void wake();
        else sleep();
      },
      // A little early, so the disc is already turning by the time the figure
      // is properly on screen rather than lighting up under the reader's eyes.
      { rootMargin: '200px' },
    );
    observer.observe(host);

    return () => {
      cancelled = true;
      observer.disconnect();
      sleep();
    };
  }, []);

  return (
    <figure className="relative overflow-hidden rounded-xl bg-void">
      <div ref={box} className="relative aspect-[4/3] w-full">
        {/*
          A backdrop of far stars, in CSS.

          The shader carries its own sky, but only within about five shadow
          radii — that is the field it can plausibly bend, and painting stars
          out to the corners it does not lens would be a lie of exactly the kind
          this figure exists to avoid. So the distant field is drawn behind it,
          static, and the shader's own stars take over where the bending starts.
        */}
        <div
          className="absolute inset-0 opacity-70"
          style={{
            backgroundImage: [
              'radial-gradient(1.4px 1.4px at 12% 24%, rgba(255,255,255,0.85), transparent 100%)',
              'radial-gradient(1px 1px at 27% 71%, rgba(255,255,255,0.55), transparent 100%)',
              'radial-gradient(1.2px 1.2px at 44% 14%, rgba(255,255,255,0.7), transparent 100%)',
              'radial-gradient(1px 1px at 63% 83%, rgba(255,255,255,0.5), transparent 100%)',
              'radial-gradient(1.6px 1.6px at 79% 32%, rgba(255,255,255,0.9), transparent 100%)',
              'radial-gradient(1px 1px at 88% 62%, rgba(255,255,255,0.45), transparent 100%)',
              'radial-gradient(1.1px 1.1px at 34% 45%, rgba(255,255,255,0.4), transparent 100%)',
              'radial-gradient(1px 1px at 8% 88%, rgba(255,255,255,0.5), transparent 100%)',
              'radial-gradient(1.3px 1.3px at 92% 12%, rgba(255,255,255,0.6), transparent 100%)',
              'radial-gradient(ellipse 70% 55% at 50% 50%, rgba(60,40,110,0.22), transparent 70%)',
            ].join(','),
          }}
          aria-hidden="true"
        />

        {unsupported ? <GargantuaSilhouette /> : null}

        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="absolute inset-0 h-full w-full"
          style={{ display: unsupported ? 'none' : 'block' }}
        />

        {/*
          A note on its way in, drawn as a streak rather than as a card: this
          close it is already being pulled apart, which is the whole joke of
          deleting things this way.
        */}
        <div
          className="absolute left-[14%] top-[21%] h-px w-[24%] origin-left rotate-[24deg]"
          style={{
            background:
              'linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.7) 100%)',
          }}
          aria-hidden="true"
        />
        <span
          className="absolute left-[14%] top-[21%] h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white"
          style={{ boxShadow: '0 0 10px 2px rgba(255,255,255,0.6)' }}
          aria-hidden="true"
        />

        {/* Vignette. The figure has no frame of its own; this gives it edges
            without drawing a border around a photograph of space. */}
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 78% 78% at 50% 50%, transparent 55%, rgba(0,0,0,0.65) 100%)',
          }}
          aria-hidden="true"
        />
      </div>

      <figcaption className="absolute bottom-3 left-0 right-0 text-center font-mono text-[11px] tracking-[0.08em] text-white/45">
        {caption}
      </figcaption>
    </figure>
  );
}

/** The signature of `GargantuaLayer.render`, without importing the value. */
type RenderFn = (
  cssWidth: number,
  cssHeight: number,
  dpr: number,
  frame: {
    centerX: number;
    centerY: number;
    radius: number;
    time: number;
    armed: boolean;
    reduceMotion: boolean;
    settings: GargantuaSettings;
  },
) => void;

/* ------------------------------------------------------------------ */
/* Fallback                                                            */
/* ------------------------------------------------------------------ */

/**
 * The CSS stand-in, for browsers without WebGL2.
 *
 * Not a good black hole and not trying to be — it is the right *silhouette*, so
 * the sentence beside it still has a picture, and that is the entire job.
 */
function GargantuaSilhouette() {
  return (
    <div className="absolute inset-0" aria-hidden="true">
      <div
        className="absolute left-1/2 top-1/2 h-[46%] w-[92%] -translate-x-1/2 -translate-y-1/2 rounded-[50%]"
        style={{
          background:
            'radial-gradient(closest-side, transparent 38%, rgba(255,190,120,0.35) 48%, rgba(255,236,200,0.95) 56%, rgba(255,150,70,0.5) 68%, rgba(180,50,20,0.18) 84%, transparent 100%)',
        }}
      />
      <div
        className="absolute left-1/2 top-1/2 h-[30%] w-[30%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-void"
        style={{
          boxShadow: '0 0 0 1.5px rgba(255,240,215,0.85), 0 0 34px 6px rgba(255,170,90,0.28)',
        }}
      />
    </div>
  );
}
