import Link from 'next/link';

import type { Locale } from '@voynote/i18n';

import { getTranslator } from '~/lib/i18n';

import { BrandMark } from './brand-mark';
import { LanguageSwitcher } from './language-switcher';
import { ThemeToggle } from './theme-toggle';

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
    <header className="sticky top-0 z-50 border-b border-line/60 bg-void/70 backdrop-blur-xl">
      <nav
        className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5"
        aria-label={t('nav', 'home')}
      >
        <Link
          href={`/${locale}`}
          className="flex items-center gap-2.5 transition-opacity hover:opacity-80"
        >
          <BrandMark className="h-7 w-7" />
          <span className="text-[15px] font-semibold tracking-tight">Voynote</span>
          <span className="rounded-full border border-line px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-ink-dim">
            {t('common', 'beta')}
          </span>
        </Link>

        <div className="hidden items-center gap-7 text-sm text-ink-soft md:flex">
          {links.map((link) => (
            <Link key={link.href} href={link.href} className="transition-colors hover:text-ink">
              {link.label}
            </Link>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="hidden sm:block">
            <ThemeToggle label={t('settings', 'theme')} />
          </div>
          <LanguageSwitcher currentLocale={locale} label={t('nav', 'changeLanguage')} />
          <Link
            href={`/${locale}/sign-in`}
            className="hidden rounded-full px-3.5 py-2 text-sm text-ink-soft transition-colors hover:text-ink sm:block"
          >
            {t('nav', 'signIn')}
          </Link>
          <Link
            href={`/${locale}/sign-up`}
            className="rounded-full bg-ink px-4 py-2 text-sm font-semibold text-ink-inverse transition-transform hover:-translate-y-px"
          >
            {t('nav', 'signUp')}
          </Link>
        </div>
      </nav>
    </header>
  );
}
