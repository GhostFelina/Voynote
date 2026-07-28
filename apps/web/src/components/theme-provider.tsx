'use client';

import { createContext, useContext, useMemo, type ReactNode } from 'react';

/**
 * Theme.
 *
 * Voynote has one visual environment: OLED black. Space is not a decoration
 * around the product; it is the product's information architecture, so a page
 * theme that can turn the universe into paper is not a valid state.
 *
 * ### Why this is not `next-themes`
 *
 * The library is good, but the whole job is: read a cookie, set an attribute,
 * listen to a media query. Fifty lines here beats a dependency whose main
 * value is solving the flash-of-wrong-theme problem — which we solve at the
 * source, in a blocking inline script emitted by the server.
 */

export const THEMES = ['oled'] as const;
export type Theme = (typeof THEMES)[number];

/** What the theme actually resolves to once `system` is evaluated. */
export type ResolvedTheme = 'oled';

const STORAGE_KEY = 'voynote_theme';

interface ThemeContextValue {
  theme: Theme;
  resolved: ResolvedTheme;
  setTheme: (theme: Theme) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function isTheme(value: unknown): value is Theme {
  return typeof value === 'string' && (THEMES as readonly string[]).includes(value);
}

/**
 * The script that runs before first paint.
 *
 * This has to be inline and blocking in `<head>`. Any theme applied after
 * hydration produces a flash of the wrong theme — and going from a white page
 * to a black one, in a product whose entire point is a dark canvas, is the
 * kind of flash people describe as "the site is broken".
 *
 * Written as a string because it must exist in the HTML before React does.
 */
export const THEME_SCRIPT = `
(function () {
  document.documentElement.dataset.theme = 'oled';
  document.documentElement.style.colorScheme = 'dark';
  document.cookie = '${STORAGE_KEY}=oled; path=/; max-age=31536000; samesite=lax';
})();
`.trim();

export function ThemeProvider({ children }: { children: ReactNode }) {
  const value = useMemo<ThemeContextValue>(
    () => ({ theme: 'oled', resolved: 'oled', setTheme: () => undefined }),
    [],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('useTheme must be used inside <ThemeProvider>.');
  return context;
}
