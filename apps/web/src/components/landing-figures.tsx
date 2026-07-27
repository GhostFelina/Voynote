import { stellarForAge } from '@voynote/core';

/**
 * The figures that carry the landing page's chapters.
 *
 * Each one *is* the feature rather than an icon standing in for it: the ageing
 * strip is the real `stellarForAge` sequence, the hole is drawn the way the
 * renderer draws it. An icon of a clock next to the words "notes age" asks the
 * reader to take it on trust; showing the actual gradient does not.
 *
 * All static — no canvas, no WebGL, no client JavaScript. These sit far down a
 * marketing page that most visitors will scroll past, and a page that spins up
 * three render loops to illustrate itself has misunderstood which part matters.
 */

/* ------------------------------------------------------------------ */
/* Ageing                                                              */
/* ------------------------------------------------------------------ */

/** Days back from now, spanning the sequence from newly written to abandoned. */
const AGE_STEPS = [0, 4, 16, 48, 130, 260, 560];

/**
 * The stellar sequence, sampled from the same function the canvas uses.
 *
 * Deliberately computed rather than hard-coded: if the palette is ever
 * retuned, this figure retunes with it instead of quietly becoming a lie.
 */
export function AgeingFigure({ labels }: { labels: [string, string] }) {
  const now = Date.now();
  const DAY = 24 * 60 * 60 * 1000;

  return (
    <figure className="relative w-full">
      <div className="flex items-end justify-between gap-2 px-2">
        {AGE_STEPS.map((days) => {
          const { color, decay, swell } = stellarForAge(now - days * DAY, now);
          const size = 10 * swell;

          return (
            <div key={days} className="flex flex-1 flex-col items-center gap-6">
              {/* The star, sized and dimmed exactly as the renderer would. */}
              <span
                className="rounded-full"
                style={{
                  width: size,
                  height: size,
                  background: color,
                  opacity: 1 - decay * 0.42,
                  boxShadow: `0 0 ${size * 2.4}px ${size * 0.5}px ${color}66`,
                }}
                aria-hidden="true"
              />
              {/* A tick, so the row reads as a scale rather than as decoration. */}
              <span className="h-3 w-px bg-line" aria-hidden="true" />
            </div>
          );
        })}
      </div>

      <div className="mt-3 flex items-center justify-between px-2 text-[11px] uppercase tracking-[0.14em] text-ink-dim">
        <span>{labels[0]}</span>
        <span>{labels[1]}</span>
      </div>
    </figure>
  );
}

/* ------------------------------------------------------------------ */
/* Gargantua                                                           */
/* ------------------------------------------------------------------ */

/**
 * The wastebasket, in CSS.
 *
 * A flattened bright annulus with a hard black disc over it and a note falling
 * in. Not the ray-traced version — that needs WebGL and a frame loop — but the
 * same silhouette, which is what the reader has to recognise.
 */
export function GargantuaFigure({ caption }: { caption: string }) {
  return (
    <figure className="relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden">
      <div className="relative h-full w-full">
        {/* Accretion disc: a wide, flat ring of hot light. */}
        <div
          className="absolute left-1/2 top-1/2 h-[46%] w-[92%] -translate-x-1/2 -translate-y-1/2 rounded-[50%]"
          style={{
            background:
              'radial-gradient(closest-side, transparent 38%, rgba(255,190,120,0.35) 48%, rgba(255,236,200,0.95) 56%, rgba(255,150,70,0.5) 68%, rgba(180,50,20,0.18) 84%, transparent 100%)',
            filter: 'blur(0.5px)',
          }}
          aria-hidden="true"
        />

        {/* The shadow. Opaque, and it must sit over the disc's near side. */}
        <div
          className="absolute left-1/2 top-1/2 h-[30%] w-[30%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-void"
          style={{ boxShadow: '0 0 0 1.5px rgba(255,240,215,0.85), 0 0 34px 6px rgba(255,170,90,0.28)' }}
          aria-hidden="true"
        />

        {/*
          A note on its way in, drawn as a streak rather than a card: at this
          distance from the hole it is already being pulled apart, which is the
          whole joke of deleting things this way.
        */}
        <div
          className="absolute left-[16%] top-[24%] h-px w-[26%] origin-left rotate-[22deg]"
          style={{
            background: 'linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.75) 100%)',
          }}
          aria-hidden="true"
        />
        <span
          className="absolute left-[16%] top-[24%] h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white"
          style={{ boxShadow: '0 0 10px 2px rgba(255,255,255,0.6)' }}
          aria-hidden="true"
        />
      </div>

      <figcaption className="absolute bottom-0 left-0 right-0 text-center font-mono text-[11px] text-ink-dim">
        {caption}
      </figcaption>
    </figure>
  );
}

/* ------------------------------------------------------------------ */
/* Zoom                                                                */
/* ------------------------------------------------------------------ */

/**
 * The same board at three distances.
 *
 * Three panels rather than an animation, because the point being made is a
 * *comparison* — far out you see shape, close in you see a sentence — and a
 * comparison you have to hold in memory across an animation is a comparison
 * most readers will not make.
 */
export function ZoomFigure({ steps }: { steps: [string, string, string] }) {
  return (
    <figure className="grid w-full gap-3 sm:grid-cols-3">
      {/* --- far: regions ------------------------------------------ */}
      <ZoomPanel label={steps[0]}>
        <div className="relative h-full w-full">
          {[
            { x: 26, y: 34, s: 30, c: '#7C5CFF' },
            { x: 66, y: 28, s: 22, c: '#22D3EE' },
            { x: 48, y: 68, s: 26, c: '#FB7185' },
          ].map((blob) => (
            <span
              key={`${blob.x}-${blob.y}`}
              className="absolute -translate-x-1/2 -translate-y-1/2 rounded-[50%]"
              style={{
                left: `${blob.x}%`,
                top: `${blob.y}%`,
                width: blob.s,
                height: blob.s * 0.8,
                background: `radial-gradient(closest-side, ${blob.c}cc, ${blob.c}22, transparent)`,
              }}
              aria-hidden="true"
            />
          ))}
        </div>
      </ZoomPanel>

      {/* --- mid: individual stars and their links ------------------ */}
      <ZoomPanel label={steps[1]}>
        <svg viewBox="0 0 120 90" className="h-full w-full" aria-hidden="true">
          <g stroke="rgba(255,255,255,0.22)" strokeWidth="0.6" fill="none">
            <path d="M30 30 L60 46 L92 34 M60 46 L54 70 M60 46 L86 66" />
          </g>
          {[
            [30, 30, 2.1],
            [60, 46, 3],
            [92, 34, 1.8],
            [54, 70, 1.6],
            [86, 66, 1.7],
          ].map(([cx, cy, r]) => (
            <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} fill="#fff" />
          ))}
        </svg>
      </ZoomPanel>

      {/* --- near: the words --------------------------------------- */}
      <ZoomPanel label={steps[2]}>
        <div className="flex h-full w-full flex-col justify-center gap-1.5 px-1">
          <span className="h-1.5 w-3/4 rounded-full bg-ink/70" aria-hidden="true" />
          <span className="h-1 w-full rounded-full bg-ink/25" aria-hidden="true" />
          <span className="h-1 w-5/6 rounded-full bg-ink/25" aria-hidden="true" />
          <span className="h-1 w-2/3 rounded-full bg-ink/25" aria-hidden="true" />
        </div>
      </ZoomPanel>
    </figure>
  );
}

function ZoomPanel({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-line bg-void/60 p-3">
      <div className="h-24">{children}</div>
      <p className="mt-3 text-[11px] uppercase tracking-[0.14em] text-ink-dim">{label}</p>
    </div>
  );
}
