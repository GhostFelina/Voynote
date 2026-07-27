import type { Metadata } from 'next';

import { Workspace } from '~/components/workspace';
import { alternates, getTranslator, localeParams } from '~/lib/i18n';

/**
 * The workspace, open to anyone.
 *
 * A server component that hands pre-translated strings down to one client
 * island. Translating inside the client component would ship all ten message
 * catalogues to the browser; this way only the two dozen strings the interface
 * actually shows cross the boundary.
 *
 * Everything runs locally — no account, no network, no persistence. Somebody
 * should be able to feel how the canvas behaves before deciding whether to
 * sign up.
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

export default async function WorkspacePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const { t, messages } = getTranslator(locale);

  return (
    <Workspace
      strings={{
        // --- canvas ---------------------------------------------
        canvasLabel: t('a11y', 'canvasLabel'),
        zoomIn: t('canvas', 'zoomIn'),
        zoomOut: t('canvas', 'zoomOut'),
        fit: t('canvas', 'fitToScreen'),
        galaxyView: t('canvas', 'galaxyView'),

        // --- panel ----------------------------------------------
        notes: t('canvas', 'galaxies'),
        newNote: t('note', 'newNote'),
        newGalaxy: t('canvas', 'newGalaxy'),
        untitled: t('note', 'untitled'),
        titlePlaceholder: t('note', 'titlePlaceholder'),
        bodyPlaceholder: t('note', 'bodyPlaceholder'),
        deleteNote: t('note', 'deleteTitle'),
        back: t('common', 'back'),
        emptyTitle: t('canvas', 'emptyTitle'),
        emptyBody: t('canvas', 'emptyBody'),
        tags: t('note', 'tags'),
        addTag: t('note', 'addTag'),

        // Templates rather than finished strings: the counts are only known in
        // the browser, and shipping the translator to the client would drag all
        // ten catalogues along with it.
        noteCountTemplate: messages.board.noteCount_other,
        wordCountTemplate: messages.note.wordCount_other,
        drawnTemplate: messages.canvas.statsDrawn,
      }}
    />
  );
}
