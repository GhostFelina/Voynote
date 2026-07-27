'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

/**
 * Theme.
 *
 * Four choices, not two. "Dark" and "OLED black" are genuinely different
 * products: OLED is `#000000`, which switches the pixels off on an OLED panel
 * and is what makes the neurons look like they are floating in space, while
 * plain dark is a near-black that is easier on an LCD and less harsh in a lit
 * room. Collapsing them would mean picking one and being wrong for half the
 * users.
 *
 * ### Why this is not `next-themes`
 *
 * The library is good, but the whole job is: read a cookie, set an attribute,
 * listen to a media query. Fifty lines here beats a dependency whose main
 * value is solving the flash-of-wrong-theme problem — which we solve at the
 * source, in a blocking inline script emitted by the server.
 */

export const THEMES = ['system', 'oled', 'dark', 'light'] as const;
export type Theme = (typeof THEMES)[number];

/** What the theme actually resolves to once `system` is evaluated. */
export type ResolvedTheme = 'oled' | 'dark' | 'light';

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
  try {
    var stored = document.cookie.match(/(?:^|; )${STORAGE_KEY}=([^;]*)/);
    var theme = stored ? decodeURIComponent(stored[1]) : 'system';
    if (theme === 'system' || !theme) {
      theme = window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'oled';
    }
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme === 'light' ? 'light' : 'dark';
  } catch (e) {
    document.documentElement.dataset.theme = 'oled';
  }
})();
`.trim();

function systemTheme(): ResolvedTheme {
  if (typeof window === 'undefined') return 'oled';
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'oled';
}

function resolve(theme: Theme): ResolvedTheme {
  return theme === 'system' ? systemTheme() : theme;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  // Initialise from the DOM, which the blocking script has already set. Reading
  // the cookie again here would be a second source of truth that could disagree.
  const [theme, setThemeState] = useState<Theme>('system');
  const [resolved, setResolved] = useState<ResolvedTheme>('oled');

  useEffect(() => {
    const cookie = document.cookie.match(new RegExp(`(?:^|; )${STORAGE_KEY}=([^;]*)`));
    const stored = cookie ? decodeURIComponent(cookie[1]!) : 'system';
    const next = isTheme(stored) ? stored : 'system';
    setThemeState(next);
    setResolved(resolve(next));
  }, []);

  // Follow the OS while the choice is `system`. People switch at sunset, and a
  // page open across that boundary should follow.
  useEffect(() => {
    if (theme !== 'system') return;
    const query = window.matchMedia('(prefers-color-scheme: light)');
    const apply = () => {
      const next = systemTheme();
      setResolved(next);
      document.documentElement.dataset.theme = next;
      document.documentElement.style.colorScheme = next === 'light' ? 'light' : 'dark';
    };
    query.addEventListener('change', apply);
    return () => query.removeEventListener('change', apply);
  }, [theme]);

  const setTheme = useCallback((next: Theme) => {
    const applied = resolve(next);
    setThemeState(next);
    setResolved(applied);

    document.documentElement.dataset.theme = applied;
    document.documentElement.style.colorScheme = applied === 'light' ? 'light' : 'dark';

    // A cookie rather than localStorage, so the server-rendered HTML can carry
    // the right theme on the very first request from a returning visitor.
    // `SameSite=Lax` and no `HttpOnly`: it is a display preference, not a
    // credential, and the client needs to read it.
    document.cookie = `${STORAGE_KEY}=${next}; path=/; max-age=31536000; samesite=lax`;
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({ theme, resolved, setTheme }),
    [theme, resolved, setTheme],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('useTheme must be used inside <ThemeProvider>.');
  return context;
}
