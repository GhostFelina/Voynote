'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Appearance settings that survive a reload.
 *
 * The board's grade — how bright the disc burns, how loud the links are, what
 * colour the accent is — was being thrown away on every refresh. That is a
 * particular kind of insult: the settings panel invites you to spend a minute
 * tuning a thing, and then the tuning has the lifespan of a tab.
 *
 * ### Why `localStorage` and not a cookie
 *
 * The theme is a cookie, deliberately, because the server renders the first
 * paint and has to know which one to send (see `theme-provider.tsx`). None of
 * this reaches the server: it grades a canvas that does not exist until after
 * hydration. Sending it up on every request would be paying for nothing.
 *
 * ### Why the values load in an effect rather than in `useState`
 *
 * Reading storage during the first render would make the client's HTML
 * disagree with the server's — the sliders are real DOM with real positions,
 * and React would tear the tree apart to fix it. So the first paint is always
 * the defaults, and the stored grade lands immediately after. On a canvas that
 * fades in over its first frames this is not perceptible.
 *
 * ### Why the stored value is checked rather than trusted
 *
 * It is a string in a place the user can edit, left there by a version that may
 * be older than this one. Anything whose shape does not match the default for
 * that key is dropped and the default kept — one bad key cannot take the panel
 * with it, and a key we no longer have is simply ignored.
 */

/**
 * Storage prefix, versioned.
 *
 * Bumped to v2 when the Gargantua grade changed shape: `bloom` had defaulted to
 * 0.15, and under that setting the hole renders as nothing at all (see
 * `DEFAULT_GARGANTUA`). Changing the default alone fixes nothing for anyone who
 * has already loaded the board once — a stored value wins over a default, which
 * is the entire point of storing it, so every existing session would have kept
 * the broken grade forever with no way to discover why.
 *
 * Bumping the prefix retires those grades in one step. Losing a slider position
 * is a small cost; an invisible black hole that no amount of reloading fixes is
 * not a small cost.
 */
const PREFIX = 'voynote.appearance.v3.';

/**
 * `T` is `object` rather than `Record<string, string | number | boolean | null>`
 * because the settings arrive as interfaces, and an interface has no implicit
 * index signature — `FieldSettings` would not satisfy that constraint however
 * primitive its fields are. The shape is enforced at the value level instead,
 * by `isValid`, which is where it has to be enforced anyway: the stored string
 * carries no types with it.
 */

/**
 * Is `value` an acceptable replacement for `fallback`?
 *
 * `null` defaults are the interesting case: `linkColor` starts as null and
 * means "every connection keeps its own colour", so a string is a legitimate
 * value for it even though the default is not one.
 */
function isValid(value: unknown, fallback: unknown): boolean {
  if (typeof fallback === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (typeof fallback === 'boolean') return typeof value === 'boolean';
  if (typeof fallback === 'string') return typeof value === 'string';
  // A null default: the field is nullable, so accept null or a string.
  return value === null || typeof value === 'string';
}

function read<T extends object>(slot: string, defaults: T): T {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(PREFIX + slot);
  } catch {
    // Storage can be denied outright — private windows, blocked third-party
    // contexts. Not an error worth showing anyone; the defaults are fine.
    return defaults;
  }
  if (!raw) return defaults;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return defaults;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return defaults;

  const stored = parsed as Record<string, unknown>;
  const merged = { ...defaults };
  for (const key of Object.keys(defaults) as Array<keyof T & string>) {
    const value = stored[key];
    if (value !== undefined && isValid(value, defaults[key])) {
      merged[key as keyof T] = value as T[keyof T];
    }
  }
  return merged;
}

/**
 * State that reloads with the page.
 *
 * The returned patcher takes a partial, matching how the panel edits a single
 * slider at a time, and `reset` puts the slot back to its defaults *and*
 * forgets it — so reset means reset, not "store the defaults explicitly".
 */
export function usePersistentAppearance<T extends object>(
  slot: string,
  defaults: T,
): [T, (patch: Partial<T>) => void, () => void] {
  const [settings, setSettings] = useState<T>(defaults);

  // Nothing is written before the stored value has been read, or the mount
  // pass would save the defaults over what it was about to load.
  const hydrated = useRef(false);

  useEffect(() => {
    setSettings(read(slot, defaults));
    hydrated.current = true;
    // Deliberately once: `defaults` is a module constant and the slot never
    // changes for a given call site.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!hydrated.current) return;
    try {
      window.localStorage.setItem(PREFIX + slot, JSON.stringify(settings));
    } catch {
      // Denied, or the quota is full. The session still works; it just will
      // not be remembered.
    }
  }, [slot, settings]);

  const patch = useCallback((next: Partial<T>) => {
    setSettings((current) => ({ ...current, ...next }));
  }, []);

  const reset = useCallback(() => {
    setSettings(defaults);
    try {
      window.localStorage.removeItem(PREFIX + slot);
    } catch {
      // As above.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slot]);

  return [settings, patch, reset];
}
