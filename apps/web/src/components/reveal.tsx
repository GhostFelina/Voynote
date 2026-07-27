'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Reveal on scroll.
 *
 * The single technique that separates a page which *scrolls* from a page which
 * is *read*: content arrives as you reach it rather than being already there,
 * so each section gets a beat of attention instead of competing with the three
 * below it. Apple has built its product pages on this for a decade.
 *
 * Three rules keep it from becoming the irritating version:
 *
 *  1. **Once.** Elements do not re-hide when scrolled back past. Content that
 *     disappears when you scroll up is content you cannot re-read.
 *  2. **Short and small.** 16px of rise over 700ms. Anything longer, or further,
 *     stops reading as arrival and starts reading as an animation you are
 *     waiting for.
 *  3. **Never a blocker.** The reveal is decoration on top of a page that is
 *     already complete, and it must never be what decides whether the page can
 *     be read. So: the markup ships visible and JavaScript hides it (scripts
 *     blocked gives the whole page, not a blank one); anything already on
 *     screen is never hidden at all; and a two-second deadline shows everything
 *     regardless of what the observer thinks. An animation that plays late is a
 *     cosmetic defect. An article that never appears is not — and the first
 *     version of this file had exactly that bug.
 */
export function Reveal({
  children,
  delay = 0,
  className,
}: {
  children: React.ReactNode;
  /** Stagger, in milliseconds, for items revealed as a group. */
  delay?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [shown, setShown] = useState(false);
  /** Until the effect runs we render as plain content — see rule 3. */
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || typeof IntersectionObserver === 'undefined') {
      setShown(true);
      return;
    }

    /*
     * Anything already on screen is shown without arming at all.
     *
     * Arming first and waiting for the observer to confirm what is plainly
     * already visible is how this breaks: the callback is not guaranteed to be
     * delivered promptly — a background tab, a restored scroll position, a
     * throttled frame loop — and until it arrives the content is hidden. The
     * first screenful is the screenful that must never be blank.
     */
    const rect = element.getBoundingClientRect();
    if (rect.top < window.innerHeight * 0.95) {
      setShown(true);
      return;
    }

    setArmed(true);

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          setShown(true);
          observer.disconnect();
        }
      },
      // A little inside the viewport, so the movement happens where the eye
      // already is rather than at the very edge of the screen.
      { rootMargin: '0px 0px -12% 0px', threshold: 0.05 },
    );

    observer.observe(element);

    /*
     * A deadline, and it is not optional.
     *
     * Hiding content with JavaScript means every path where the reveal fails to
     * fire is a path where the reader gets a blank page. There are more of those
     * than one expects, so after two seconds everything shows regardless of what
     * the observer thinks. An animation that occasionally plays late is a
     * cosmetic defect; an article that never appears is not.
     */
    const deadline = window.setTimeout(() => {
      setShown(true);
      observer.disconnect();
    }, 2000);

    return () => {
      observer.disconnect();
      window.clearTimeout(deadline);
    };
  }, []);

  return (
    <div
      ref={ref}
      className={className}
      style={
        armed
          ? {
              opacity: shown ? 1 : 0,
              transform: shown ? 'none' : 'translateY(16px)',
              transition: `opacity 700ms cubic-bezier(0.22,0.61,0.36,1) ${delay}ms, transform 700ms cubic-bezier(0.22,0.61,0.36,1) ${delay}ms`,
            }
          : undefined
      }
    >
      {children}
    </div>
  );
}
