import Link from 'next/link';

import { HeroBoard } from '~/components/hero-board';
import { AgeingFigure, GargantuaFigure, ZoomFigure } from '~/components/landing-figures';
import { Reveal } from '~/components/reveal';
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

  /**
   * The capabilities that are not one of the three chapters.
   *
   * Deliberately without icons. An icon beside a two-word label adds no
   * information and costs a column of alignment; the reason every template has
   * them is that they fill space, which is not a reason.
   */
  const rest = [
    { title: t('landing', 'featureGraphTitle'), body: t('landing', 'featureGraphBody') },
    { title: t('landing', 'featureSecureTitle'), body: t('landing', 'featureSecureBody') },
    { title: t('landing', 'featureLinkTitle'), body: t('landing', 'featureLinkBody') },
    { title: t('landing', 'featureSearchTitle'), body: t('landing', 'featureSearchBody') },
    { title: t('landing', 'featureRemindTitle'), body: t('landing', 'featureRemindBody') },
    { title: t('landing', 'featureCrossTitle'), body: t('landing', 'featureCrossBody') },
    { title: t('landing', 'featureExportTitle'), body: t('landing', 'featureExportBody') },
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
      {/* Chapters                                                    */}
      {/* ---------------------------------------------------------- */}
      {/*
        Three long sections, not a grid of eight cards.

        The icon grid is the shape every generated landing page converges on,
        and it fails for a specific reason: eight equal boxes say that eight
        things are equally important, which is never true, and an icon of a
        clock next to the words "notes age" asks the reader to take the claim
        on trust. A chapter can make one claim at a time and then *show* it —
        the ageing strip below is the real `stellarForAge` sequence, not an
        illustration of it.
      */}
      <section id="features" className="scroll-mt-20">
        <Chapter
          index="01"
          title={t('landing', 'featureCanvasTitle')}
          body={t('landing', 'featureCanvasBody')}
          figure={
            <ZoomFigure
              steps={[
                t('landing', 'zoomFar'),
                t('landing', 'zoomMid'),
                t('landing', 'zoomNear'),
              ]}
            />
          }
        />

        <Chapter
          index="02"
          reversed
          title={t('landing', 'chapterAgeTitle')}
          body={t('landing', 'chapterAgeBody')}
          figure={
            <AgeingFigure labels={[t('landing', 'ageFresh'), t('landing', 'ageCold')]} />
          }
        />

        <Chapter
          index="03"
          title={t('landing', 'chapterTrashTitle')}
          body={t('landing', 'chapterTrashBody')}
          figure={<GargantuaFigure caption={t('canvas', 'gargantua')} />}
        />
      </section>

      {/* ---------------------------------------------------------- */}
      {/* Everything else, typeset rather than tiled                   */}
      {/* ---------------------------------------------------------- */}
      {/*
        The remaining capabilities are real but secondary, and a reader who has
        got this far wants to scan them, not be sold them again. A two-column
        definition list separated by hairlines is how a spec sheet reads: dense,
        honest, and finishable.
      */}
      <section className="mx-auto max-w-5xl px-5 py-28">
        <Reveal>
          <h2 className="max-w-[18ch] text-balance text-[clamp(1.6rem,3vw,2.2rem)] font-medium tracking-[-0.028em] text-ink">
            {t('landing', 'featuresTitle')}
          </h2>
        </Reveal>

        <dl className="mt-14 grid gap-x-16 sm:grid-cols-2">
          {rest.map((feature, index) => (
            <Reveal key={feature.title} delay={index * 40}>
              <div className="border-t border-line py-6">
                <dt className="text-[15px] font-medium tracking-[-0.01em] text-ink">
                  {feature.title}
                </dt>
                <dd className="mt-2 text-[13.5px] leading-[1.7] text-ink-soft">{feature.body}</dd>
              </div>
            </Reveal>
          ))}
        </dl>
      </section>

      {/* ---------------------------------------------------------- */}
      {/* Call to action                                              */}
      {/* ---------------------------------------------------------- */}
      {/*
        A closing screen rather than a closing paragraph. The last thing on a
        product page is the only place a big sentence costs nothing — there is
        nothing below it to compete with — and a reader who has scrolled this
        far has earned a clear end rather than a footer creeping into view.
      */}
      <section className="relative isolate overflow-hidden px-5 pb-40 pt-24 text-center">
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-[60vh] bg-[radial-gradient(ellipse_60%_70%_at_50%_100%,rgba(124,92,255,0.13),transparent_72%)]"
          aria-hidden="true"
        />

        <Reveal className="mx-auto max-w-3xl">
          <h2 className="text-balance text-[clamp(2.1rem,5.2vw,3.6rem)] font-medium leading-[1.06] tracking-[-0.032em] text-ink">
            {t('landing', 'ctaTitle')}
          </h2>
          <p className="mx-auto mt-7 max-w-[44ch] text-pretty text-[15.5px] leading-[1.75] text-ink-soft">
            {t('landing', 'ctaSubtitle')}
          </p>
          <div className="mt-12 flex flex-wrap items-center justify-center gap-3">
            <Link href={`/${locale}/sign-up`} className="btn-primary">
              {t('landing', 'ctaButton')}
            </Link>
            <Link href={`/${locale}/demo`} className="btn-ghost">
              {t('landing', 'heroCtaSecondary')}
            </Link>
          </div>
        </Reveal>
      </section>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Chapter                                                             */
/* ------------------------------------------------------------------ */

/**
 * One claim, and the thing that demonstrates it.
 *
 * Two columns on desktop, alternating side so the eye is handed across the page
 * rather than running down a gutter. The number is not decoration: three
 * chapters read as a sequence when they are counted and as a list when they are
 * not, and a sequence is what invites you to reach the end.
 */
function Chapter({
  index,
  title,
  body,
  figure,
  reversed,
}: {
  index: string;
  title: string;
  body: string;
  figure: React.ReactNode;
  reversed?: boolean;
}) {
  return (
    <div className="mx-auto max-w-6xl px-5 py-16 sm:py-24">
      <div className="grid items-center gap-12 lg:grid-cols-2 lg:gap-20">
        <Reveal className={reversed ? 'lg:order-2' : undefined}>
          <span className="font-mono text-[11px] tracking-[0.2em] text-ink-dim">{index}</span>
          <h2 className="mt-5 max-w-[16ch] text-balance text-[clamp(1.9rem,4vw,3rem)] font-medium leading-[1.08] tracking-[-0.03em] text-ink">
            {title}
          </h2>
          <p className="mt-6 max-w-[46ch] text-pretty text-[15.5px] leading-[1.75] text-ink-soft">
            {body}
          </p>
        </Reveal>

        <Reveal delay={120} className={reversed ? 'lg:order-1' : undefined}>
          <div className="rounded-2xl border border-line bg-base/60 p-6 sm:p-8">{figure}</div>
        </Reveal>
      </div>
    </div>
  );
}
