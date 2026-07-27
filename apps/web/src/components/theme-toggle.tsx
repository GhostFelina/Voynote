'use client';

import { THEMES, useTheme, type Theme } from './theme-provider';

/**
 * Theme picker.
 *
 * A segmented control rather than a cycling button. A single button that
 * rotates through four options makes you press it up to three times and read
 * the result each time to find out where you are; a segmented control shows
 * the current state and every alternative at once, and reaches any of them in
 * one press.
 *
 * Rendered as radio inputs so it is a single tab stop with arrow-key movement
 * between options, which is what a keyboard user expects from a group of
 * mutually exclusive choices.
 */
export function ThemeToggle({ label }: { label: string }) {
  const { theme, setTheme } = useTheme();

  const icons: Record<Theme, React.ReactNode> = {
    system: <IconSystem />,
    oled: <IconOled />,
    dark: <IconDark />,
    light: <IconLight />,
  };

  const names: Record<Theme, string> = {
    system: 'System',
    oled: 'OLED',
    dark: 'Dark',
    light: 'Light',
  };

  return (
    <fieldset className="inline-flex items-center rounded-full border border-line p-0.5">
      <legend className="sr-only">{label}</legend>
      {THEMES.map((option) => {
        const active = theme === option;
        return (
          <label
            key={option}
            title={names[option]}
            className={`relative flex h-7 w-7 cursor-pointer items-center justify-center rounded-full transition-colors ${
              active ? 'bg-overlay text-ink' : 'text-ink-dim hover:text-ink-soft'
            }`}
          >
            <input
              type="radio"
              name="voynote-theme"
              value={option}
              checked={active}
              onChange={() => setTheme(option)}
              className="sr-only"
            />
            {icons[option]}
            <span className="sr-only">{names[option]}</span>
          </label>
        );
      })}
    </fieldset>
  );
}

/* ------------------------------------------------------------------ */
/* Icons — inline, so this ships no icon library.                      */
/* ------------------------------------------------------------------ */

const stroke = {
  stroke: 'currentColor',
  strokeWidth: 1.4,
  fill: 'none',
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

function Svg({ children }: { children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" aria-hidden="true">
      {children}
    </svg>
  );
}

/** A display: follow whatever the operating system says. */
function IconSystem() {
  return (
    <Svg>
      <rect x="2" y="3" width="12" height="8" rx="1.4" {...stroke} />
      <path d="M6 13.5h4" {...stroke} />
    </Svg>
  );
}

/** A filled circle: true black, everything off. */
function IconOled() {
  return (
    <Svg>
      <circle cx="8" cy="8" r="5.4" fill="currentColor" />
      <circle cx="8" cy="8" r="5.4" {...stroke} opacity="0.5" />
    </Svg>
  );
}

/** A crescent: dark, but not absolute. */
function IconDark() {
  return (
    <Svg>
      <path d="M13 9.6A5.6 5.6 0 0 1 6.4 3a5.6 5.6 0 1 0 6.6 6.6Z" {...stroke} />
    </Svg>
  );
}

/** A sun. */
function IconLight() {
  return (
    <Svg>
      <circle cx="8" cy="8" r="3" {...stroke} />
      <path d="M8 1.6v1.6M8 12.8v1.6M1.6 8h1.6M12.8 8h1.6M3.5 3.5l1.1 1.1M11.4 11.4l1.1 1.1M12.5 3.5l-1.1 1.1M4.6 11.4l-1.1 1.1" {...stroke} />
    </Svg>
  );
}
