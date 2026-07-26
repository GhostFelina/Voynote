import type { Metadata } from 'next';

import { DemoWorkbench } from '~/components/demo-workbench';
import { alternates, getTranslator, localeParams } from '~/lib/i18n';

/**
 * Public canvas playground.
 *
 * A server component that hands pre-translated strings down to one client
 * island. The alternative — translating inside the client component — would
 * ship all ten catalogues to the browser; this way only the dozen strings the
 * toolbar actually shows cross the boundary.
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
  const { t } = getTranslator(locale);

  return {
    title: t('landing', 'featureGraphTitle'),
    description: t('landing', 'featureGraphBody'),
    alternates: alternates('/demo'),
  };
}

export default async function DemoPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const { t, messages } = getTranslator(locale);

  return (
    <DemoWorkbench
      ariaLabel={t('a11y', 'canvasLabel')}
      strings={{
        zoomIn: t('canvas', 'zoomIn'),
        zoomOut: t('canvas', 'zoomOut'),
        fit: t('canvas', 'fitToScreen'),
        physics: t('board', 'physics'),
        background: t('board', 'background'),
        backgroundVoid: t('board', 'backgroundVoid'),
        backgroundGrid: t('board', 'backgroundGrid'),
        backgroundDots: t('board', 'backgroundDots'),
        backgroundNebula: t('board', 'backgroundNebula'),
        neurons: t('canvas', 'statsNeurons'),
        hint: `${t('canvas', 'emptyBody')} ${t('canvas', 'connecting')}`,
        addNote: t('canvas', 'toolNote'),
        reset: t('common', 'retry'),
        galaxyView: t('canvas', 'galaxyView'),
        newGalaxy: t('canvas', 'newGalaxy'),

        // Templates rather than finished strings: `count`, `visible` and
        // `total` are only known in the browser, and shipping the translator
        // to the client would drag all ten catalogues along with it.
        selectionTemplate: messages.canvas.selection_other,
        drawnTemplate: messages.canvas.statsDrawn,
      }}
    />
  );
}
