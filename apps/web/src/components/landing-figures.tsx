import { mix, stellarForAge } from '@voynote/core';

/**
 * The figures that carry the landing page's chapters.
 *
 * Each one *is* the feature rather than an icon standing in for it: the ageing
 * strip is the real `stellarForAge` sequence, sampled at seven ages. An icon of
 * a clock next to the words "notes age" asks the reader to take it on trust;
 * showing the actual gradient does not.
 *
 * These two are static — no canvas, no client JavaScript. They are pictures of
 * a dark surface, so they are drawn on one: a figure that inverts with the site
 * theme would be showing a board that does not exist. The third figure, the
 * hole, is the real shader and lives in `gargantua-figure.tsx`, because a
 * gradient could not have told that particular truth.
 */

/* ------------------------------------------------------------------ */
/* Ageing                                                              */
/* ------------------------------------------------------------------ */

/** Days back from now, spanning the sequence from newly written to abandoned. */
const AGE_STEPS = [0, 4, 16, 48, 130, 260, 560];

/**
 * The stellar sequence, sampled from the same function the canvas uses.
 *
 * Deliberately computed rather than hard-coded: if the palette is ever retuned,
 * this figure retunes with it instead of quietly becoming a lie.
 *
 * ### Drawn the way the renderer draws it
 *
 * Not "a coloured dot with a soft shadow" — the same three quantities in the
 * same relationships as `drawStars`. The core is `point` across and white mixed
 * `decay * 0.7` toward the age colour, because a dying star's core is the last
 * part to cool. The halo is `point * (3.4 + decay * 1.8)`: it *swells* as it
 * fades, which is the red giant. And the whole star carries `1 - decay * 0.42`
 * opacity on top of that, so the last one in the row is genuinely hard to see.
 *
 * The tight-halo rule matters most. A wide soft glow at low alpha reads as a
 * smudge and a narrow one at high alpha reads as a star, for the same total
 * light — copying the numbers rather than eyeballing them is the difference
 * between this looking like the product and looking like a diagram of it.
 */
export function AgeingFigure({ labels }: { labels: [string, string] }) {
  const now = Date.now();
  const DAY = 24 * 60 * 60 * 1000;

  return (
    <figure className="relative w-full">
      <div className="relative overflow-hidden rounded-xl bg-void">
        <StarBackdrop />

        <div className="relative flex h-40 items-center justify-between px-4 sm:px-6">
          {AGE_STEPS.map((days) => {
            const { color, decay, swell } = stellarForAge(now - days * DAY, now);

            /* The renderer's own quantities, at figure scale. */
            const point = 4.4 * swell;
            const halo = point * (3.4 + decay * 1.8);
            const core = mix('#FFFFFF', color, decay * 0.7);
            const life = 1 - decay * 0.42;

            return (
              <div
                key={days}
                className="relative flex flex-1 items-center justify-center"
                aria-hidden="true"
              >
                {/* Halo. Additive light in the renderer; here, a tight radial
                    that falls off well before it meets its neighbour. */}
                <span
                  className="absolute rounded-full"
                  style={{
                    width: halo * 2,
                    height: halo * 2,
                    background: `radial-gradient(closest-side, ${color}d9, ${color}40 42%, transparent 72%)`,
                    opacity: life * 0.85,
                  }}
                />
                {/* Core. */}
                <span
                  className="relative rounded-full"
                  style={{
                    width: point * 2,
                    height: point * 2,
                    background: core,
                    opacity: life,
                  }}
                />
              </div>
            );
          })}
        </div>

        {/* The axis. A scale, not a decoration — without it the row is seven
            pretty dots rather than one quantity changing. */}
        <div className="relative flex items-end justify-between px-4 pb-4 sm:px-6">
          {AGE_STEPS.map((days, index) => (
            <div key={days} className="flex flex-1 justify-center" aria-hidden="true">
              <span
                className="w-px bg-white/25"
                style={{ height: index === 0 || index === AGE_STEPS.length - 1 ? 10 : 5 }}
              />
            </div>
          ))}
          <div className="absolute inset-x-4 bottom-4 h-px bg-white/10 sm:inset-x-6" />
        </div>
      </div>

      <figcaption className="mt-3 flex items-center justify-between text-[11px] uppercase tracking-[0.14em] text-ink-dim">
        <span>{labels[0]}</span>
        <span>{labels[1]}</span>
      </figcaption>
    </figure>
  );
}

/* ------------------------------------------------------------------ */
/* Backdrop                                                            */
/* ------------------------------------------------------------------ */

/**
 * The far sky, shared by the static figures.
 *
 * Fixed positions rather than random ones: these are server-rendered, and a
 * random field would differ between the server's HTML and the client's,
 * which React would then tear down and rebuild for no visible gain.
 */
function StarBackdrop({ className }: { className?: string }) {
  return (
    <div
      className={`pointer-events-none absolute inset-0 ${className ?? ''}`}
      style={{
        backgroundImage: [
          'radial-gradient(1.2px 1.2px at 9% 22%, rgba(255,255,255,0.7), transparent 100%)',
          'radial-gradient(1px 1px at 23% 76%, rgba(255,255,255,0.45), transparent 100%)',
          'radial-gradient(1.4px 1.4px at 41% 12%, rgba(255,255,255,0.6), transparent 100%)',
          'radial-gradient(1px 1px at 57% 88%, rgba(255,255,255,0.4), transparent 100%)',
          'radial-gradient(1.2px 1.2px at 72% 28%, rgba(255,255,255,0.55), transparent 100%)',
          'radial-gradient(1px 1px at 86% 66%, rgba(255,255,255,0.38), transparent 100%)',
          'radial-gradient(1.3px 1.3px at 95% 18%, rgba(255,255,255,0.5), transparent 100%)',
          'radial-gradient(ellipse 80% 70% at 50% 50%, rgba(58,44,110,0.28), transparent 72%)',
        ].join(','),
      }}
      aria-hidden="true"
    />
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
