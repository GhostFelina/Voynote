import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { LOCALE_META } from '@voynote/i18n';

import { SiteFooter } from '~/components/site-footer';
import { THEME_SCRIPT, ThemeProvider } from '~/components/theme-provider';
import { SiteHeader } from '~/components/site-header';
import { alternates, getTranslator, localeParams, siteUrl } from '~/lib/i18n';

/**
 * Localised document shell.
 *
 * `generateStaticParams` pre-renders all ten locales at build time, so the
 * landing page is static HTML on the edge in every language — no per-request
 * translation work, and the first paint is identical for a visitor in Seoul and
 * one in Lisbon.
 */

export function generateStaticParams() {
  return localeParams();
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const { t, meta } = getTranslator(locale);

  const title = `${t('common', 'appName')} — ${t('common', 'tagline')}`;
  const description = t('landing', 'heroSubtitle');

  return {
    title: {
      default: title,
      template: `%s · ${t('common', 'appName')}`,
    },
    description,
    alternates: alternates(),
    keywords: [
      'note taking',
      'mind map',
      'knowledge graph',
      'infinite canvas',
      'second brain',
      'zettelkasten',
      'visual notes',
    ],
    openGraph: {
      type: 'website',
      siteName: 'Voynote',
      title,
      description,
      locale: meta.intl.replace('-', '_'),
      url: `${siteUrl()}/${locale}`,
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
    },
    robots: {
      index: true,
      follow: true,
      googleBot: { index: true, follow: true, 'max-image-preview': 'large' },
    },
  };
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const translator = getTranslator(locale);
  const meta = LOCALE_META[translator.locale];

  return (
    <html lang={meta.tag} dir={meta.dir} suppressHydrationWarning>
      <head>
        {/*
          Blocking, before first paint. Any theme applied after hydration
          produces a visible flash of the wrong one, and white-then-black in a
          product built around a dark canvas reads as a broken site.
          The content is a constant in our own source; no user input reaches it.
        */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-dvh bg-void text-ink antialiased">
        <ThemeProvider>
          <a href="#main" className="skip-link">
            {translator.t('nav', 'skipToContent')}
          </a>
          <SiteHeader locale={translator.locale} />
          <main id="main">{children}</main>
          <SiteFooter locale={translator.locale} />
        </ThemeProvider>
      </body>
    </html>
  );
}
