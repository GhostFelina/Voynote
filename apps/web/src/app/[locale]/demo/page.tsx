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

export default async function WorkspacePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const { t, messages } = getTranslator(locale);

  return (
    <Workspace
      locale={locale}
      strings={{
        // --- canvas ---------------------------------------------
        canvasLabel: t('a11y', 'canvasLabel'),
        zoomIn: t('canvas', 'zoomIn'),
        zoomOut: t('canvas', 'zoomOut'),
        fit: t('canvas', 'fitToScreen'),
        galaxyView: t('canvas', 'galaxyView'),
        universeView: t('canvas', 'universeView'),
        resizePanel: t('canvas', 'resizePanel'),
        trashHint: t('canvas', 'trashHint'),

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

        // --- actions and customisation --------------------------
        search: t('common', 'search'),
        rename: t('common', 'rename'),
        done: t('common', 'done'),
        colour: t('note', 'color'),
        brightness: t('canvas', 'brightness'),
        style: t('note', 'style'),
        core: t('canvas', 'core'),
        coreBlackhole: t('canvas', 'coreBlackhole'),
        coreSun: t('canvas', 'coreSun'),
        corePulsar: t('canvas', 'corePulsar'),
        coreBinary: t('canvas', 'coreBinary'),
        connections: t('canvas', 'connections'),
        moveToGalaxy: t('canvas', 'moveToGalaxy'),
        deleteGalaxy: t('canvas', 'deleteGalaxy'),
        customise: t('canvas', 'customise'),
        allNotes: t('canvas', 'allNotes'),
        zoomTo: t('canvas', 'zoomTo'),
        openNote: t('note', 'openNote'),
        pin: t('note', 'pin'),
        unpin: t('note', 'unpin'),
        delete: t('common', 'delete'),
        swallowed: t('canvas', 'swallowed'),
        restore: t('canvas', 'restore'),
        emptyTrash: t('canvas', 'emptyTrash'),

        // --- canvas controls ------------------------------------
        glow: t('canvas', 'glow'),
        stars: t('canvas', 'stars'),
        axons: t('canvas', 'axons'),
        ownColour: t('canvas', 'ownColour'),
        centre: t('canvas', 'centre'),
        galaxies: t('canvas', 'galaxies'),
        gargantua: t('canvas', 'gargantua'),
        discSpeed: t('canvas', 'discSpeed'),
        inclination: t('canvas', 'inclination'),
        doppler: t('canvas', 'doppler'),
        starDensity: t('canvas', 'starDensity'),
        lensing: t('canvas', 'lensing'),
        reset: t('canvas', 'reset'),

        // --- creating a body or a region ------------------------
        // The two pickers need every name for everything they can make, so
        // this is where the ten catalogues stop and the two dozen strings the
        // dialogs actually show cross into the client.
        chooseBody: t('canvas', 'chooseBody'),
        chooseGalaxy: t('canvas', 'chooseGalaxy'),
        create: t('common', 'create'),
        cancel: t('common', 'cancel'),
        random: t('canvas', 'random'),
        name: t('canvas', 'galaxyName'),
        shape: t('canvas', 'shape'),
        familyWorld: t('canvas', 'familyWorld'),
        familyStar: t('canvas', 'familyStar'),
        familyFragment: t('canvas', 'familyFragment'),
        sizeRelative: t('canvas', 'sizeRelative'),
        bodyNames: {
          terran: t('canvas', 'bodyTerran'),
          gasGiant: t('canvas', 'bodyGasGiant'),
          ringed: t('canvas', 'bodyRinged'),
          iceGiant: t('canvas', 'bodyIceGiant'),
          lava: t('canvas', 'bodyLava'),
          desert: t('canvas', 'bodyDesert'),
          barren: t('canvas', 'bodyBarren'),
          star: t('canvas', 'bodyStar'),
          comet: t('canvas', 'bodyComet'),
          meteor: t('canvas', 'bodyMeteor'),
          asteroid: t('canvas', 'bodyAsteroid'),
        },
        shapeNames: {
          spiral: t('canvas', 'shapeSpiral'),
          elliptical: t('canvas', 'shapeElliptical'),
          cluster: t('canvas', 'shapeCluster'),
          nebula: t('canvas', 'shapeNebula'),
        },
        coreNames: {
          blackhole: t('canvas', 'coreBlackhole'),
          sun: t('canvas', 'coreSun'),
          pulsar: t('canvas', 'corePulsar'),
          binary: t('canvas', 'coreBinary'),
        },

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
