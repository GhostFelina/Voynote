'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useTransition } from 'react';

import { LOCALES, LOCALE_META, type Locale } from '@voynote/i18n';

/**
 * Language picker.
 *
 * A plain `<select>`, on purpose. A custom dropdown would need focus
 * management, roving tabindex and a mobile fallback to match what the platform
 * control already does — and on iOS the native wheel is a better experience
 * than any of them.
 *
 * Switching rewrites only the first path segment, so the visitor stays on the
 * page they were reading instead of being sent back to the home page.
 */
export function LanguageSwitcher({
  currentLocale,
  label,
}: {
  currentLocale: Locale;
  label: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [isPending, startTransition] = useTransition();

  function change(next: string): void {
    if (next === currentLocale) return;

    const segments = pathname.split('/');
    segments[1] = next;
    const target = segments.join('/') || `/${next}`;

    // Persist the choice so the middleware honours it on a bare-path visit.
    document.cookie = `voynote_locale=${next}; path=/; max-age=31536000; samesite=lax`;

    startTransition(() => {
      router.push(target);
      router.refresh();
    });
  }

  return (
    <label className="relative inline-flex items-center">
      <span className="sr-only">{label}</span>
      <select
        value={currentLocale}
        onChange={(event) => change(event.target.value)}
        disabled={isPending}
        className="border-line text-ink-soft hover:border-line-strong hover:text-ink max-w-[92px] cursor-pointer appearance-none truncate rounded-full border bg-transparent py-2 pr-6 pl-2.5 text-[12px] transition-colors focus:outline-none disabled:opacity-50 sm:max-w-none sm:pr-7 sm:pl-3 sm:text-sm"
      >
        {LOCALES.map((locale) => (
          <option key={locale} value={locale} className="bg-overlay text-ink">
            {LOCALE_META[locale].flag} {LOCALE_META[locale].nativeName}
          </option>
        ))}
      </select>
      <svg
        viewBox="0 0 12 12"
        className="text-ink-dim pointer-events-none absolute right-2.5 h-3 w-3"
        aria-hidden="true"
      >
        <path d="M2 4.5 6 8.5 10 4.5" stroke="currentColor" strokeWidth="1.4" fill="none" />
      </svg>
    </label>
  );
}
