import Link from 'next/link';

import type { Locale } from '@voynote/i18n';

import { getTranslator } from '~/lib/i18n';

import { BrandMark } from './brand-mark';

/**
 * Footer.
 *
 * Also the site's legal surface: every policy the product is required to
 * publish is one click from every page, which is what GDPR art. 13 and the
 * KVKK disclosure obligation actually ask for — not a link buried in settings.
 */
export function SiteFooter({ locale }: { locale: Locale }) {
  const { t } = getTranslator(locale);
  const year = new Date().getFullYear();

  const columns = [
    {
      title: t('landing', 'footerProduct'),
      links: [
        { href: `/${locale}#features`, label: t('nav', 'features') },
        { href: `/${locale}/sign-up`, label: t('nav', 'signUp') },
      ],
    },
    {
      title: t('landing', 'footerLegal'),
      links: [
        { href: `/${locale}/legal/privacy`, label: t('legal', 'privacy') },
        { href: `/${locale}/legal/terms`, label: t('legal', 'terms') },
        { href: `/${locale}/legal/cookies`, label: t('legal', 'cookies') },
        { href: `/${locale}/legal/kvkk`, label: t('legal', 'kvkk') },
        { href: `/${locale}/legal/security`, label: t('legal', 'security') },
        { href: `/${locale}/legal/licenses`, label: t('legal', 'licenses') },
      ],
    },
    {
      title: t('landing', 'footerCompany'),
      links: [{ href: 'https://github.com/GhostFelina/Voynote', label: 'GitHub', external: true }],
    },
  ];

  return (
    <footer className="mt-32 border-t border-line/60">
      <div className="mx-auto max-w-6xl px-5 py-14">
        <div className="grid gap-10 sm:grid-cols-2 md:grid-cols-4">
          <div className="md:col-span-1">
            <div className="flex items-center gap-2.5">
              <BrandMark className="h-7 w-7" />
              <span className="font-semibold tracking-tight">Voynote</span>
            </div>
            <p className="mt-3 max-w-[24ch] text-sm leading-relaxed text-ink-dim">
              {t('common', 'tagline')}
            </p>
          </div>

          {columns.map((column) => (
            <div key={column.title}>
              <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-dim">
                {column.title}
              </h2>
              <ul className="mt-4 space-y-2.5 text-sm">
                {column.links.map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      className="text-ink-soft transition-colors hover:text-ink"
                      {...('external' in link && link.external
                        ? { target: '_blank', rel: 'noreferrer noopener' }
                        : {})}
                    >
                      {link.label}
                      {'external' in link && link.external ? (
                        <span className="sr-only"> ({t('a11y', 'externalLink')})</span>
                      ) : null}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="hairline my-10" />

        <div className="flex flex-col items-start justify-between gap-3 text-xs text-ink-dim sm:flex-row sm:items-center">
          <p>{t('landing', 'footerRights', { year })}</p>
          <p>{t('common', 'poweredBy')}</p>
        </div>
      </div>
    </footer>
  );
}
