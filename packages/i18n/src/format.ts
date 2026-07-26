/**
 * Translation lookup and formatting.
 *
 * Deliberately tiny — no i18next, no ICU parser, no runtime locale loading.
 * The whole message catalogue is a plain object graph, so it tree-shakes,
 * type-checks, and costs nothing at startup. That matters most on the phone,
 * where an i18n runtime is otherwise one of the larger things in the bundle.
 *
 * Plurals go through `Intl.PluralRules` rather than a hand-written `n === 1`,
 * because Russian has four categories and Arabic six; hardcoding two would be
 * wrong in exactly the locales users notice.
 */
import { DEFAULT_LOCALE, LOCALE_META, type Locale } from './config';
import type { Messages } from './locales/en';

export type MessageGroup = keyof Messages;
export type MessageKey<G extends MessageGroup> = keyof Messages[G] & string;

export type Vars = Record<string, string | number>;

const PLACEHOLDER = /\{(\w+)\}/g;

/** Cache `Intl.PluralRules` per locale — constructing them is not free. */
const pluralRules = new Map<string, Intl.PluralRules>();

function getPluralRules(locale: Locale): Intl.PluralRules {
  const tag = LOCALE_META[locale].intl;
  let rules = pluralRules.get(tag);
  if (!rules) {
    rules = new Intl.PluralRules(tag);
    pluralRules.set(tag, rules);
  }
  return rules;
}

/**
 * Substitute `{name}` placeholders.
 *
 * Unknown placeholders are left intact rather than replaced with `undefined`,
 * so a missing variable shows up as a visible `{name}` in review instead of
 * quietly reading as English prose with a hole in it.
 */
export function interpolate(template: string, vars?: Vars): string {
  if (!vars) return template;
  return template.replace(PLACEHOLDER, (match, name: string) => {
    const value = vars[name];
    return value === undefined ? match : String(value);
  });
}

/**
 * Resolve a message, applying pluralisation when `vars.count` is present.
 *
 * Lookup order for a plural: `key_<category>` → `key_other` → `key`. The
 * fallback chain means a locale that only defines `_one`/`_other` still works
 * when `Intl` asks for `_few`.
 */
export function translate<G extends MessageGroup>(
  messages: Messages,
  locale: Locale,
  group: G,
  key: MessageKey<G>,
  vars?: Vars,
): string {
  const bucket = messages[group] as Record<string, string | undefined>;

  let template = bucket[key];

  if (vars && typeof vars.count === 'number') {
    const category = getPluralRules(locale).select(vars.count);
    template = bucket[`${key}_${category}`] ?? bucket[`${key}_other`] ?? template;
  }

  if (template === undefined) {
    // Should be unreachable: `Messages` makes every key mandatory at compile
    // time. Surfacing the path beats rendering an empty string if it ever is.
    return `${String(group)}.${key}`;
  }

  return interpolate(template, vars);
}

/* ------------------------------------------------------------------ */
/* Dates, numbers, durations                                           */
/* ------------------------------------------------------------------ */

const dateFormatters = new Map<string, Intl.DateTimeFormat>();

function getDateFormatter(locale: Locale, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const tag = LOCALE_META[locale].intl;
  const cacheKey = `${tag}:${JSON.stringify(options)}`;
  let formatter = dateFormatters.get(cacheKey);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(tag, options);
    dateFormatters.set(cacheKey, formatter);
  }
  return formatter;
}

export function formatDate(
  value: Date | string | number,
  locale: Locale = DEFAULT_LOCALE,
  options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' },
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return getDateFormatter(locale, options).format(date);
}

export function formatDateTime(
  value: Date | string | number,
  locale: Locale = DEFAULT_LOCALE,
): string {
  return formatDate(value, locale, { dateStyle: 'medium', timeStyle: 'short' });
}

export function formatNumber(
  value: number,
  locale: Locale = DEFAULT_LOCALE,
  options?: Intl.NumberFormatOptions,
): string {
  return new Intl.NumberFormat(LOCALE_META[locale].intl, options).format(value);
}

/**
 * Human-readable file size, e.g. `1,4 MB` in German.
 *
 * Uses binary steps but decimal names, which is what every consumer OS shows
 * and therefore what users expect to see.
 */
export function formatBytes(bytes: number, locale: Locale = DEFAULT_LOCALE): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  const digits = unit === 0 ? 0 : value < 10 ? 1 : 0;
  return `${formatNumber(value, locale, { maximumFractionDigits: digits })} ${units[unit]}`;
}

const relativeFormatters = new Map<string, Intl.RelativeTimeFormat>();

/**
 * Relative time ("3 hours ago", "in 2 days").
 *
 * Uses `Intl.RelativeTimeFormat` with `numeric: 'auto'` so locales that have a
 * word for "yesterday" use it instead of "1 day ago".
 */
export function formatRelativeTime(
  value: Date | string | number,
  locale: Locale = DEFAULT_LOCALE,
  now: Date = new Date(),
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';

  const tag = LOCALE_META[locale].intl;
  let formatter = relativeFormatters.get(tag);
  if (!formatter) {
    formatter = new Intl.RelativeTimeFormat(tag, { numeric: 'auto' });
    relativeFormatters.set(tag, formatter);
  }

  const deltaSeconds = Math.round((date.getTime() - now.getTime()) / 1000);
  const abs = Math.abs(deltaSeconds);

  const steps: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ['second', 60],
    ['minute', 3600],
    ['hour', 86_400],
    ['day', 604_800],
    ['week', 2_629_800],
    ['month', 31_557_600],
  ];

  for (const [unit, limit] of steps) {
    if (abs < limit) {
      const divisor = limit / (unit === 'second' ? 60 : unit === 'minute' ? 60 : unit === 'hour' ? 24 : unit === 'day' ? 7 : unit === 'week' ? 4.348 : 12);
      return formatter.format(Math.round(deltaSeconds / divisor), unit);
    }
  }

  return formatter.format(Math.round(deltaSeconds / 31_557_600), 'year');
}

/**
 * Duration as a compact human string, e.g. "2h 15m".
 *
 * Used by the reminder UI where "in 2 hours and 15 minutes" is too long for the
 * space and a bare number is meaningless.
 */
export function formatDuration(milliseconds: number, locale: Locale = DEFAULT_LOCALE): string {
  const totalMinutes = Math.max(0, Math.round(Math.abs(milliseconds) / 60_000));
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;

  const parts: string[] = [];
  if (days > 0) parts.push(`${formatNumber(days, locale)}d`);
  if (hours > 0) parts.push(`${formatNumber(hours, locale)}h`);
  if (minutes > 0 && days === 0) parts.push(`${formatNumber(minutes, locale)}m`);

  return parts.length > 0 ? parts.join(' ') : `0m`;
}
