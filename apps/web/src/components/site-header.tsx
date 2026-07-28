import Link from 'next/link';

import type { Locale } from '@voynote/i18n';

import { getTranslator } from '~/lib/i18n';

import { BrandMark } from './brand-mark';
import { LanguageSwitcher } from './language-switcher';

/**
 * Top navigation.
 *
 * A server component — the only interactive part is the language switcher,
 * which is its own client island. Keeping the header on the server means the
 * nav is in the initial HTML and does not shift after hydration.
 */
export function SiteHeader({ locale }: { locale: Locale }) {
  const { t } = getTranslator(locale);

  const links = [
    { href: `/${locale}#features`, label: t('nav', 'features') },
    { href: `/${locale}/legal/privacy`, label: t('legal', 'privacy') },
  ];

  return (
    <header className="border-line/60 bg-void/70 sticky top-0 z-50 border-b backdrop-blur-xl">
      <nav
        className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-3 sm:gap-4 sm:px-5"
        aria-label={t('nav', 'home')}
      >
        <Link
          href={`/${locale}`}
          className="flex min-w-0 shrink-0 items-center gap-2 transition-opacity hover:opacity-80 sm:gap-2.5"
        >
          <BrandMark className="h-7 w-7" />
          <span className="text-[15px] font-semibold tracking-tight">Voynote</span>
          <span className="border-line text-ink-dim hidden rounded-full border px-1.5 py-0.5 text-[10px] font-medium tracking-wider uppercase sm:inline-flex">
            {t('common', 'beta')}
          </span>
        </Link>

        <div className="text-ink-soft hidden items-center gap-7 text-sm md:flex">
          {links.map((link) => (
            <Link key={link.href} href={link.href} className="hover:text-ink transition-colors">
              {link.label}
            </Link>
          ))}
        </div>

        <div className="flex min-w-0 items-center gap-1 sm:gap-2">
          <LanguageSwitcher currentLocale={locale} label={t('nav', 'changeLanguage')} />
          <Link
            href={`/${locale}/sign-in`}
            className="text-ink-soft hover:text-ink hidden rounded-full px-3.5 py-2 text-sm transition-colors sm:block"
          >
            {t('nav', 'signIn')}
          </Link>
          <Link
            href={`/${locale}/sign-up`}
            className="bg-ink text-ink-inverse rounded-full px-3 py-2 text-[12px] leading-tight font-semibold transition-transform hover:-translate-y-px sm:px-4 sm:text-sm"
          >
            {t('nav', 'signUp')}
          </Link>
        </div>
      </nav>
    </header>
  );
}
