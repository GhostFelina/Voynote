/**
 * @voynote/i18n — every string the product says, in ten languages.
 *
 * The catalogue is imported statically. That is a deliberate trade: it costs a
 * little more in the initial bundle than lazy-loading JSON over the network,
 * and buys a UI that is never briefly wrong, never flashes English, and works
 * with no connection at all — which is a hard requirement for the mobile app.
 */
import de from './locales/de';
import en, { type Messages } from './locales/en';
import es from './locales/es';
import it from './locales/it';
import ja from './locales/ja';
import ko from './locales/ko';
import pt from './locales/pt';
import ru from './locales/ru';
import tr from './locales/tr';
import zh from './locales/zh';

import { DEFAULT_LOCALE, LOCALE_META, type Locale } from './config';
import {
  type MessageGroup,
  type MessageKey,
  type Vars,
  formatBytes,
  formatDate,
  formatDateTime,
  formatDuration,
  formatNumber,
  formatRelativeTime,
  translate,
} from './format';

export * from './config';
export * from './format';
export type { Messages } from './locales/en';

/** Every catalogue, keyed by locale. `en` is the source of truth. */
export const MESSAGES: Record<Locale, Messages> = {
  en: en as Messages,
  es,
  tr,
  de,
  zh,
  ko,
  ja,
  it,
  ru,
  pt,
};

export function getMessages(locale: Locale): Messages {
  return MESSAGES[locale] ?? MESSAGES[DEFAULT_LOCALE];
}

/**
 * A bound translator for one locale.
 *
 * `t('landing', 'heroTitle')` is fully typed: an unknown group or key is a
 * compile error, not a missing string at runtime.
 */
export interface Translator {
  locale: Locale;
  t: <G extends MessageGroup>(group: G, key: MessageKey<G>, vars?: Vars) => string;
  /** Direct access, for passing whole groups into components. */
  messages: Messages;
  formatDate: (value: Date | string | number, options?: Intl.DateTimeFormatOptions) => string;
  formatDateTime: (value: Date | string | number) => string;
  formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string;
  formatBytes: (bytes: number) => string;
  formatRelativeTime: (value: Date | string | number, now?: Date) => string;
  formatDuration: (milliseconds: number) => string;
  meta: (typeof LOCALE_META)[Locale];
}

export function createTranslator(locale: Locale): Translator {
  const messages = getMessages(locale);
  return {
    locale,
    messages,
    meta: LOCALE_META[locale],
    t: (group, key, vars) => translate(messages, locale, group, key, vars),
    formatDate: (value, options) => formatDate(value, locale, options),
    formatDateTime: (value) => formatDateTime(value, locale),
    formatNumber: (value, options) => formatNumber(value, locale, options),
    formatBytes: (bytes) => formatBytes(bytes, locale),
    formatRelativeTime: (value, now) => formatRelativeTime(value, locale, now),
    formatDuration: (ms) => formatDuration(ms, locale),
  };
}
