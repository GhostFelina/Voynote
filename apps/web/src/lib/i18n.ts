import { notFound } from 'next/navigation';

import {
  DEFAULT_LOCALE,
  LOCALES,
  LOCALE_META,
  createTranslator,
  isLocale,
  type Locale,
  type Translator,
} from '@voynote/i18n';

/**
 * Server-side i18n helpers.
 *
 * The catalogue is a plain object, so `getTranslator` is synchronous and free —
 * no async loading, no suspense boundary, no flash of untranslated content.
 */

/** Generate the ten static params every localised route needs. */
export function localeParams(): Array<{ locale: Locale }> {
  return LOCALES.map((locale) => ({ locale }));
}

/**
 * Validate a route param and return a bound translator.
 *
 * An unknown locale 404s rather than silently falling back to English: a URL
 * like `/fr/pricing` does not exist yet, and pretending otherwise would let
 * search engines index ten thousand duplicate pages.
 */
export function getTranslator(locale: string): Translator {
  if (!isLocale(locale)) notFound();
  return createTranslator(locale);
}

/** Absolute site origin, correct in dev, on preview and in production. */
export function siteUrl(): string {
  if (process.env.NEXT_PUBLIC_SITE_URL) return process.env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, '');
  if (process.env.VERCEL_ENV === 'production' && process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return 'http://localhost:3000';
}

/**
 * `hreflang` alternates for a path.
 *
 * Google needs every localised variant listed on every variant, plus an
 * `x-default`. Getting this wrong is the most common way a multilingual site
 * ends up competing with itself in search results.
 */
export function alternates(path = ''): {
  canonical: string;
  languages: Record<string, string>;
} {
  const base = siteUrl();
  const clean = path.startsWith('/') ? path : `/${path}`;
  const suffix = clean === '/' ? '' : clean;

  const languages: Record<string, string> = {};
  for (const locale of LOCALES) {
    languages[LOCALE_META[locale].tag] = `${base}/${locale}${suffix}`;
  }
  languages['x-default'] = `${base}/${DEFAULT_LOCALE}${suffix}`;

  return { canonical: `${base}${suffix}`, languages };
}

export { LOCALES, LOCALE_META, DEFAULT_LOCALE, type Locale };
