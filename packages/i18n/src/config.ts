/**
 * Locale configuration.
 *
 * English is the source locale: every other file is typed against `en`, so
 * adding a key without translating it is a compile error rather than a
 * `missing_key` string leaking into production. `scripts/i18n-check.mjs`
 * enforces the same rule in CI for anyone editing JSON by hand.
 */

export const LOCALES = ['en', 'es', 'tr', 'de', 'zh', 'ko', 'ja', 'it', 'ru', 'pt'] as const;

export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = 'en';

export interface LocaleMeta {
  /** BCP 47 tag used for `<html lang>`, `Intl`, and hreflang. */
  tag: string;
  /** Name in the language itself — never translated. */
  nativeName: string;
  /** English name, for the settings list when the UI is in English. */
  englishName: string;
  dir: 'ltr' | 'rtl';
  flag: string;
  /** Default currency for pricing pages in this market. */
  currency: string;
  /** Locale used for `Intl.DateTimeFormat` / `NumberFormat`. */
  intl: string;
}

export const LOCALE_META: Record<Locale, LocaleMeta> = {
  en: {
    tag: 'en',
    nativeName: 'English',
    englishName: 'English',
    dir: 'ltr',
    flag: '🇬🇧',
    currency: 'USD',
    intl: 'en-US',
  },
  es: {
    tag: 'es',
    nativeName: 'Español',
    englishName: 'Spanish',
    dir: 'ltr',
    flag: '🇪🇸',
    currency: 'EUR',
    intl: 'es-ES',
  },
  tr: {
    tag: 'tr',
    nativeName: 'Türkçe',
    englishName: 'Turkish',
    dir: 'ltr',
    flag: '🇹🇷',
    currency: 'TRY',
    intl: 'tr-TR',
  },
  de: {
    tag: 'de',
    nativeName: 'Deutsch',
    englishName: 'German',
    dir: 'ltr',
    flag: '🇩🇪',
    currency: 'EUR',
    intl: 'de-DE',
  },
  zh: {
    tag: 'zh-Hans',
    nativeName: '简体中文',
    englishName: 'Chinese (Simplified)',
    dir: 'ltr',
    flag: '🇨🇳',
    currency: 'CNY',
    intl: 'zh-CN',
  },
  ko: {
    tag: 'ko',
    nativeName: '한국어',
    englishName: 'Korean',
    dir: 'ltr',
    flag: '🇰🇷',
    currency: 'KRW',
    intl: 'ko-KR',
  },
  ja: {
    tag: 'ja',
    nativeName: '日本語',
    englishName: 'Japanese',
    dir: 'ltr',
    flag: '🇯🇵',
    currency: 'JPY',
    intl: 'ja-JP',
  },
  it: {
    tag: 'it',
    nativeName: 'Italiano',
    englishName: 'Italian',
    dir: 'ltr',
    flag: '🇮🇹',
    currency: 'EUR',
    intl: 'it-IT',
  },
  ru: {
    tag: 'ru',
    nativeName: 'Русский',
    englishName: 'Russian',
    dir: 'ltr',
    flag: '🇷🇺',
    currency: 'RUB',
    intl: 'ru-RU',
  },
  pt: {
    tag: 'pt',
    nativeName: 'Português',
    englishName: 'Portuguese',
    dir: 'ltr',
    flag: '🇵🇹',
    currency: 'EUR',
    intl: 'pt-PT',
  },
};

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

/**
 * Best-effort locale from an `Accept-Language` header or device setting.
 *
 * Matches on the primary subtag, so `pt-BR`, `zh-TW` and `en-AU` all resolve
 * rather than silently falling back to English.
 */
export function resolveLocale(candidates: readonly string[] | string | null | undefined): Locale {
  if (!candidates) return DEFAULT_LOCALE;

  const list = typeof candidates === 'string' ? parseAcceptLanguage(candidates) : [...candidates];

  for (const candidate of list) {
    const normalized = candidate.trim().toLowerCase();
    if (isLocale(normalized)) return normalized;
    const primary = normalized.split(/[-_]/)[0];
    if (isLocale(primary)) return primary;
  }

  return DEFAULT_LOCALE;
}

/** Parse `Accept-Language` into tags ordered by descending q-value. */
export function parseAcceptLanguage(header: string): string[] {
  return header
    .split(',')
    .map((part) => {
      const [tag, ...params] = part.trim().split(';');
      const q = params.find((p) => p.trim().startsWith('q='));
      return { tag: (tag ?? '').trim(), q: q ? Number.parseFloat(q.split('=')[1] ?? '0') : 1 };
    })
    .filter((entry) => entry.tag.length > 0 && !Number.isNaN(entry.q))
    .sort((a, b) => b.q - a.q)
    .map((entry) => entry.tag);
}
