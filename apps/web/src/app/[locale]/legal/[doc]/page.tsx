import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { LOCALES, LOCALE_META } from '@voynote/i18n';

import { alternates, getTranslator } from '~/lib/i18n';
import { LEGAL_DOCUMENTS, isLegalDocument, loadLegalDocument } from '~/lib/legal';

/**
 * Legal document page.
 *
 * Statically generated for every locale × document pair, so all sixty pages are
 * plain HTML on the CDN. Legal text should be the fastest and most available
 * thing on a site, not something behind a loading spinner.
 */

export function generateStaticParams() {
  return LOCALES.flatMap((locale) => LEGAL_DOCUMENTS.map((doc) => ({ locale, doc })));
}

/**
 * Every valid combination is enumerated above, so anything else is a 404 rather
 * than a request-time render. This is what keeps the filesystem reads in
 * `loadLegalDocument` strictly at build time.
 */
export const dynamicParams = false;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; doc: string }>;
}): Promise<Metadata> {
  const { locale, doc } = await params;
  if (!isLegalDocument(doc)) return {};

  const { t } = getTranslator(locale);
  const content = await loadLegalDocument(doc, getTranslator(locale).locale);

  return {
    title: content?.title ?? t('nav', 'legal'),
    description: `${t('common', 'appName')} — ${content?.title ?? t('nav', 'legal')}`,
    alternates: alternates(`/legal/${doc}`),
    // Legal pages should be findable, but they are not what we want ranking for
    // product queries.
    robots: { index: true, follow: true },
  };
}

export default async function LegalPage({
  params,
}: {
  params: Promise<{ locale: string; doc: string }>;
}) {
  const { locale, doc } = await params;
  if (!isLegalDocument(doc)) notFound();

  const translator = getTranslator(locale);
  const content = await loadLegalDocument(doc, translator.locale);
  if (!content) notFound();

  const { t } = translator;

  return (
    <div className="mx-auto max-w-6xl px-5 py-14">
      <div className="grid gap-10 lg:grid-cols-[16rem_minmax(0,1fr)]">
        {/* ---------------------------------------------------------- */}
        {/* Sidebar                                                     */}
        {/* ---------------------------------------------------------- */}
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <nav aria-label={t('nav', 'legal')}>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-dim">
              {t('nav', 'legal')}
            </h2>
            <ul className="mt-4 space-y-1 text-sm">
              {LEGAL_DOCUMENTS.map((slug) => (
                <li key={slug}>
                  <Link
                    href={`/${locale}/legal/${slug}`}
                    aria-current={slug === doc ? 'page' : undefined}
                    className={`block rounded-lg px-3 py-2 transition-colors ${
                      slug === doc
                        ? 'bg-overlay text-ink'
                        : 'text-ink-soft hover:bg-raised hover:text-ink'
                    }`}
                  >
                    {t('legal', legalKeyFor(slug))}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          {content.headings.length > 2 ? (
            <nav className="mt-8 hidden lg:block" aria-label="Contents">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-dim">
                {t('common', 'more')}
              </h2>
              <ul className="mt-3 space-y-1.5 border-l border-line pl-3 text-[13px]">
                {content.headings.map((heading) => (
                  <li key={heading.id}>
                    <a
                      href={`#${heading.id}`}
                      className="block text-ink-dim transition-colors hover:text-ink"
                    >
                      {heading.text}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          ) : null}
        </aside>

        {/* ---------------------------------------------------------- */}
        {/* Document                                                    */}
        {/* ---------------------------------------------------------- */}
        <article className="min-w-0">
          {/*
            Honesty banner. Shown whenever the reader's language is not one we
            publish this document in — better to say "this is in English" than
            to quietly serve English and let them assume it was translated.
          */}
          {content.isFallback ? (
            <div className="mb-8 rounded-xl border border-line bg-raised/60 px-4 py-3 text-sm text-ink-soft">
              <p>
                This document is published in{' '}
                <strong className="text-ink">
                  {LOCALE_META[content.renderedLocale].nativeName}
                </strong>{' '}
                only. Legal texts are not machine-translated, because a policy
                nobody has reviewed in your language would be worse than an
                honest one in ours.{' '}
                <Link
                  href={`mailto:kopukfad@gmail.com?subject=Legal%20translation%20request%20(${locale})`}
                  className="text-neuron-violet underline underline-offset-4"
                >
                  Ask us for a translation
                </Link>
                .
              </p>
            </div>
          ) : null}

          {content.authoritativeLocale !== content.renderedLocale ? (
            <p className="mb-6 text-xs text-ink-dim">
              The{' '}
              <strong className="text-ink-soft">
                {LOCALE_META[content.authoritativeLocale].nativeName}
              </strong>{' '}
              version governs in case of any conflict.
            </p>
          ) : null}

          <div
            className="legal-prose"
            // The HTML comes from Markdown files in our own repository, rendered
            // at build time. There is no user input anywhere in this path.
            dangerouslySetInnerHTML={{ __html: content.html }}
          />

          <footer className="mt-14 border-t border-line pt-6 text-sm text-ink-dim">
            <p>
              {t('common', 'version', { version: content.version })} ·{' '}
              {t('legal', 'lastUpdated', {
                date: translator.formatDate(content.lastUpdated, { dateStyle: 'long' }),
              })}
            </p>
            <p className="mt-2">
              {t('legal', 'contactBody', { email: 'kopukfad@gmail.com' })}
            </p>
            <p className="mt-4">
              <a
                href={`https://github.com/GhostFelina/Voynote/blob/main/legal/${content.renderedLocale}/${doc}.md`}
                target="_blank"
                rel="noreferrer noopener"
                className="text-ink-soft underline underline-offset-4 transition-colors hover:text-ink"
              >
                View the source and its full history on GitHub
              </a>
            </p>
          </footer>
        </article>
      </div>
    </div>
  );
}

/** Map a document slug to its key in the `legal` message group. */
function legalKeyFor(slug: string) {
  switch (slug) {
    case 'privacy':
      return 'privacy' as const;
    case 'terms':
      return 'terms' as const;
    case 'cookies':
      return 'cookies' as const;
    case 'kvkk':
      return 'kvkk' as const;
    case 'security':
      return 'security' as const;
    default:
      return 'licenses' as const;
  }
}
