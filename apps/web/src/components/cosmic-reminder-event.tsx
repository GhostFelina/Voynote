'use client';

import Image from 'next/image';

import type { CosmicEventKind } from './note-creation-flow';

const EVENT_COPY: Record<CosmicEventKind, { eyebrow: string; title: string }> = {
  'neutron-collision': { eyebrow: 'Kilonova', title: 'Two neutron stars have met' },
  'galaxy-collision': { eyebrow: 'Deep time', title: 'Two galaxies are converging' },
  supernova: { eyebrow: 'Stellar event', title: 'A star has gone supernova' },
};

const TURKISH_EVENT_COPY: typeof EVENT_COPY = {
  'neutron-collision': { eyebrow: 'Kilonova', title: 'İki nötron yıldızı buluştu' },
  'galaxy-collision': { eyebrow: 'Derin zaman', title: 'İki galaksi birleşiyor' },
  supernova: { eyebrow: 'Yıldız olayı', title: 'Bir yıldız süpernovaya dönüştü' },
};

export function CosmicReminderEvent({
  kind,
  noteTitle,
  locale = 'en',
  onDismiss,
}: {
  kind: CosmicEventKind;
  noteTitle: string;
  locale?: string;
  onDismiss: () => void;
}) {
  const copy = locale === 'tr' ? TURKISH_EVENT_COPY[kind] : EVENT_COPY[kind];
  const reached = locale === 'tr' ? 'hatırlatıcı zamanı geldi' : 'reminder reached';
  const dismiss = locale === 'tr' ? 'Evrene dön' : 'Return to the universe';
  const imageSrc =
    kind === 'galaxy-collision'
      ? '/images/cosmic/galaxy-merger.webp'
      : '/images/cosmic/supernova-remnant.webp';
  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-label={noteTitle}
      className={`cosmic-event cosmic-event--${kind} fixed inset-0 z-[100] overflow-hidden bg-[#02030a]/92`}
    >
      <Image
        src={imageSrc}
        alt=""
        fill
        priority
        sizes="100vw"
        className="cosmic-event__image object-cover"
      />
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_bottom,rgba(2,3,10,.15),rgba(2,3,10,.5)_65%,rgba(2,3,10,.9))]" />
      <div className="relative z-10 flex h-full items-end justify-center p-8 pb-16 text-center sm:items-center sm:pb-8">
        <div className="max-w-xl">
          <p className="mb-3 font-mono text-[11px] tracking-[0.28em] text-cyan-200 uppercase">
            {copy.eyebrow} · {reached}
          </p>
          <h2 className="text-4xl font-semibold tracking-[-0.04em] text-white sm:text-6xl">
            {copy.title}
          </h2>
          <p className="mt-5 text-base text-white/65 sm:text-lg">{noteTitle}</p>
          <button
            type="button"
            autoFocus
            onClick={onDismiss}
            className="mt-8 rounded-full border border-white/20 bg-white/10 px-6 py-2.5 text-sm font-medium text-white backdrop-blur transition hover:bg-white/20"
          >
            {dismiss}
          </button>
        </div>
      </div>
    </div>
  );
}
