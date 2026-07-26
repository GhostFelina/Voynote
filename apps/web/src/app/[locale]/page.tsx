import Link from 'next/link';

import { HeroBoard } from '~/components/hero-board';
import { getTranslator, siteUrl } from '~/lib/i18n';

/**
 * Landing page.
 *
 * Fully static in all ten locales (see `generateStaticParams` in the layout).
 * The only client JavaScript on this page is the hero canvas and the language
 * switcher; everything else is HTML the browser can paint before any script
 * has run.
 */

export default async function LandingPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const { t } = getTranslator(locale);

  const trustBadges = [
    t('landing', 'trustOffline'),
    t('landing', 'trustEncrypted'),
    t('landing', 'trustOpen'),
    t('landing', 'trustLanguages'),
  ];

  const features = [
    {
      title: t('landing', 'featureCanvasTitle'),
      body: t('landing', 'featureCanvasBody'),
      accent: 'var(--color-neuron-violet)',
      icon: <IconCanvas />,
      wide: true,
    },
    {
      title: t('landing', 'featureGraphTitle'),
      body: t('landing', 'featureGraphBody'),
      accent: 'var(--color-neuron-cyan)',
      icon: <IconGraph />,
    },
    {
      title: t('landing', 'featureLinkTitle'),
      body: t('landing', 'featureLinkBody'),
      accent: 'var(--color-neuron-indigo)',
      icon: <IconLink />,
    },
    {
      title: t('landing', 'featureSearchTitle'),
      body: t('landing', 'featureSearchBody'),
      accent: 'var(--color-neuron-teal)',
      icon: <IconSearch />,
    },
    {
      title: t('landing', 'featureRemindTitle'),
      body: t('landing', 'featureRemindBody'),
      accent: 'var(--color-neuron-amber)',
      icon: <IconBell />,
    },
    {
      title: t('landing', 'featureSecureTitle'),
      body: t('landing', 'featureSecureBody'),
      accent: 'var(--color-neuron-magenta)',
      icon: <IconLock />,
    },
    {
      title: t('landing', 'featureCrossTitle'),
      body: t('landing', 'featureCrossBody'),
      accent: 'var(--color-neuron-rose)',
      icon: <IconDevices />,
    },
    {
      title: t('landing', 'featureExportTitle'),
      body: t('landing', 'featureExportBody'),
      accent: 'var(--color-neuron-lime)',
      icon: <IconExport />,
    },
  ];

  /**
   * Structured data.
   *
   * `SoftwareApplication` is what gets Voynote a rich result for "note taking
   * app" queries. The offer block is required for the price to show; omitting
   * it makes Google drop the whole card.
   */
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'Voynote',
    applicationCategory: 'ProductivityApplication',
    operatingSystem: 'Web, iOS, Android',
    description: t('landing', 'heroSubtitle'),
    url: `${siteUrl()}/${locale}`,
    inLanguage: locale,
    author: { '@type': 'Person', name: 'GhostFelina' },
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  };

  return (
    <>
      <script
        type="application/ld+json"
        // Serialised from a literal we control; no user input reaches this.
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      {/* ---------------------------------------------------------- */}
      {/* Hero                                                        */}
      {/* ---------------------------------------------------------- */}
      <section className="relative isolate overflow-hidden">
        {/*
          A wash behind the copy only. The board below carries the colour, so
          this stays subtle — its job is to keep the headline off pure black
          without becoming a visible shape.
        */}
        <div
          className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[70vh] bg-[radial-gradient(ellipse_70%_60%_at_50%_0%,rgba(124,92,255,0.09),transparent_70%)]"
          aria-hidden="true"
        />

        <div className="mx-auto flex max-w-4xl flex-col items-center px-5 pt-28 text-center">
          {/*
            A quiet badge. The pinging dot that usually goes here is a stock
            gesture — it draws the eye to the least important element on the
            page, and every template has one.
          */}
          <span className="inline-flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.18em] text-ink-dim">
            <span className="h-px w-6 bg-line-strong" aria-hidden="true" />
            {t('landing', 'heroBadge')}
            <span className="h-px w-6 bg-line-strong" aria-hidden="true" />
          </span>

          {/*
            Solid, not a gradient. A gradient headline reads as decoration and
            competes with the field behind it; the field is already doing the
            colour work, and the sentence should just be legible.
          */}
          <h1 className="mt-8 text-balance text-[clamp(2.5rem,7.2vw,4.75rem)] font-medium leading-[1.02] tracking-[-0.035em] text-ink">
            {t('landing', 'heroTitle')}
          </h1>

          <p className="mt-7 max-w-[46ch] text-pretty text-[clamp(1.02rem,1.6vw,1.18rem)] leading-[1.7] text-ink-soft">
            {t('landing', 'heroSubtitle')}
          </p>

          <div className="mt-11 flex flex-wrap items-center justify-center gap-3">
            <Link href={`/${locale}/sign-up`} className="btn-primary">
              {t('landing', 'heroCta')}
              <svg viewBox="0 0 16 16" className="h-4 w-4" aria-hidden="true">
                <path
                  d="M3 8h10M9 4l4 4-4 4"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  fill="none"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </Link>
            <Link href={`/${locale}/demo`} className="btn-ghost">
              {t('landing', 'heroCtaSecondary')}
            </Link>
          </div>

          <p className="mt-6 text-[13px] text-ink-dim">{t('landing', 'heroNote')}</p>
        </div>

        {/* ---------------------------------------------------------- */}
        {/* The product itself, running                                 */}
        {/* ---------------------------------------------------------- */}
        <div className="mx-auto mt-16 max-w-[1180px] px-5">
          <div className="relative">
            {/*
              A pool of light under the panel. Reads as the board emitting
              rather than as a drop shadow, which is what a dark UI needs
              instead of a shadow it cannot show.
            */}
            <div
              className="pointer-events-none absolute -inset-x-16 -top-8 bottom-0 -z-10 bg-[radial-gradient(ellipse_60%_50%_at_50%_50%,rgba(124,92,255,0.16),transparent_72%)] blur-2xl"
              aria-hidden="true"
            />

            <div className="relative overflow-hidden rounded-2xl border border-line-strong bg-void shadow-[0_40px_120px_-40px_rgba(0,0,0,0.9)]">
              {/* A window chrome bar. Frames the canvas as an application
                  surface rather than as a background image. */}
              <div className="flex items-center gap-3 border-b border-line bg-base/80 px-4 py-2.5">
                <span className="flex gap-1.5" aria-hidden="true">
                  <span className="h-2.5 w-2.5 rounded-full bg-line-strong" />
                  <span className="h-2.5 w-2.5 rounded-full bg-line-strong" />
                  <span className="h-2.5 w-2.5 rounded-full bg-line-strong" />
                </span>
                <span className="font-mono text-[11px] text-ink-dim">
                  voynote.app/board/first-board
                </span>
                {/* A live indicator, because it genuinely is live — this is the
                    real engine rendering, not a recording. */}
                <span className="ml-auto hidden items-center gap-1.5 text-[11px] text-ink-dim sm:flex">
                  <span className="h-1.5 w-1.5 rounded-full bg-ok" aria-hidden="true" />
                  {t('canvas', 'galaxyView')}
                </span>
              </div>

              <HeroBoard className="pointer-events-none aspect-[16/9] w-full" />

              {/* Fade the bottom edge into the page, so the panel does not end
                  in a hard line across the composition. */}
              <div
                className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-b from-transparent to-void"
                aria-hidden="true"
              />

              {/*
                The only interactive element over the canvas. The canvas itself
                is `pointer-events: none`, so this has to opt back in.
              */}
              <Link
                href={`/${locale}/demo`}
                className="glass pointer-events-auto absolute bottom-6 left-1/2 -translate-x-1/2 rounded-full px-5 py-2.5 text-[13px] font-medium text-ink transition-[translate,border-color] duration-300 hover:-translate-y-px hover:border-line-strong"
              >
                {t('landing', 'heroCtaSecondary')} →
              </Link>
            </div>
          </div>

          {/*
            Separated by hairlines rather than ticked off with green
            checkmarks. Checkmarks turn four honest facts into a sales list.
          */}
          <ul className="mt-14 flex flex-wrap items-center justify-center gap-y-3 text-[11px] uppercase tracking-[0.14em] text-ink-dim">
            {trustBadges.map((badge, index) => (
              <li key={badge} className="flex items-center">
                {index > 0 ? (
                  <span className="mx-4 h-3 w-px bg-line" aria-hidden="true" />
                ) : null}
                {badge}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ---------------------------------------------------------- */}
      {/* Features                                                    */}
      {/* ---------------------------------------------------------- */}
      <section id="features" className="mx-auto max-w-6xl scroll-mt-20 px-5 py-32">
        <div className="mx-auto max-w-2xl text-center">
          <h2 className="text-balance text-[clamp(1.85rem,3.6vw,2.6rem)] font-medium tracking-[-0.028em] text-ink">
            {t('landing', 'featuresTitle')}
          </h2>
          <p className="mx-auto mt-5 max-w-[52ch] text-pretty leading-[1.7] text-ink-soft">
            {t('landing', 'featuresSubtitle')}
          </p>
        </div>

        <div className="mt-16 grid gap-px overflow-hidden rounded-2xl border border-line bg-line md:grid-cols-2 lg:grid-cols-3">
          {/*
            One continuous grid separated by hairlines, rather than a scatter
            of rounded cards with hover lift. Cards-on-a-page is the default
            look of every generated landing page; a ruled grid reads as
            typeset.
          */}
          {features.map((feature) => (
            <article
              key={feature.title}
              className={`group bg-base p-7 transition-colors duration-300 hover:bg-raised ${
                feature.wide ? 'lg:col-span-2' : ''
              }`}
            >
              <div
                className="transition-transform duration-500 group-hover:-translate-y-px"
                style={{ color: feature.accent }}
              >
                {feature.icon}
              </div>
              <h3 className="mt-5 text-[15.5px] font-medium tracking-[-0.01em] text-ink">
                {feature.title}
              </h3>
              <p className="mt-2.5 text-[13.5px] leading-[1.65] text-ink-soft">{feature.body}</p>
            </article>
          ))}
        </div>
      </section>

      {/* ---------------------------------------------------------- */}
      {/* Call to action                                              */}
      {/* ---------------------------------------------------------- */}
      <section className="mx-auto max-w-3xl px-5 pb-24 pt-8 text-center">
        <div className="hairline mb-24" />
        <h2 className="text-balance text-[clamp(1.75rem,3.6vw,2.5rem)] font-medium tracking-[-0.028em] text-ink">
          {t('landing', 'ctaTitle')}
        </h2>
        <p className="mx-auto mt-5 max-w-[44ch] text-pretty leading-[1.7] text-ink-soft">
          {t('landing', 'ctaSubtitle')}
        </p>
        <Link href={`/${locale}/sign-up`} className="btn-primary mt-10">
          {t('landing', 'ctaButton')}
        </Link>
      </section>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Icons — inline so the page ships zero icon-library JavaScript.      */
/* ------------------------------------------------------------------ */

const stroke = {
  stroke: 'currentColor',
  strokeWidth: 1.4,
  fill: 'none',
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

function Svg({ children }: { children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" className="h-[22px] w-[22px]" aria-hidden="true">
      {children}
    </svg>
  );
}

function IconCanvas() {
  return (
    <Svg>
      <rect x="3" y="5" width="18" height="14" rx="2.5" {...stroke} />
      <path d="M3 10h18M9 5v14" {...stroke} opacity="0.5" />
    </Svg>
  );
}

function IconGraph() {
  return (
    <Svg>
      <circle cx="6" cy="7" r="2.4" {...stroke} />
      <circle cx="18" cy="10" r="2.4" {...stroke} />
      <circle cx="11" cy="18" r="2.4" {...stroke} />
      <path d="M8.2 8.1 15.7 9.4M16.6 12.2 12.6 15.9M9.4 15.9 7 9.4" {...stroke} opacity="0.6" />
    </Svg>
  );
}

function IconLink() {
  return (
    <Svg>
      <path d="M9.5 14.5 14.5 9.5" {...stroke} />
      <path d="M13 7l1.6-1.6a3.4 3.4 0 1 1 4.8 4.8L17.8 11.8" {...stroke} />
      <path d="M11 17l-1.6 1.6a3.4 3.4 0 1 1-4.8-4.8L6.2 12.2" {...stroke} />
    </Svg>
  );
}

function IconSearch() {
  return (
    <Svg>
      <circle cx="10.5" cy="10.5" r="5.5" {...stroke} />
      <path d="M14.6 14.6 19 19" {...stroke} />
    </Svg>
  );
}

function IconBell() {
  return (
    <Svg>
      <path d="M6.5 10a5.5 5.5 0 0 1 11 0c0 3.2.8 4.7 1.5 5.5H5c.7-.8 1.5-2.3 1.5-5.5Z" {...stroke} />
      <path d="M10 18.5a2 2 0 0 0 4 0" {...stroke} />
    </Svg>
  );
}

function IconLock() {
  return (
    <Svg>
      <rect x="5" y="10.5" width="14" height="9" rx="2.4" {...stroke} />
      <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" {...stroke} />
      <circle cx="12" cy="15" r="1.2" fill="currentColor" />
    </Svg>
  );
}

function IconDevices() {
  return (
    <Svg>
      <rect x="2.5" y="5.5" width="13" height="9" rx="1.8" {...stroke} />
      <rect x="15" y="9.5" width="6.5" height="10" rx="1.6" {...stroke} />
      <path d="M6 18h5" {...stroke} opacity="0.6" />
    </Svg>
  );
}

function IconExport() {
  return (
    <Svg>
      <path d="M12 15V4M12 4 8.5 7.5M12 4l3.5 3.5" {...stroke} />
      <path d="M5 14v4.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V14" {...stroke} />
    </Svg>
  );
}
