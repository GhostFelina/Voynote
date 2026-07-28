'use client';

import { useState } from 'react';
import Image from 'next/image';

import { CosmicReminderEvent } from './cosmic-reminder-event';
import type { CosmicEventKind } from './note-creation-flow';

const EVENTS: Array<{ kind: CosmicEventKind; src: string }> = [
  { kind: 'neutron-collision', src: '/images/cosmic/supernova-remnant.webp' },
  { kind: 'galaxy-collision', src: '/images/cosmic/galaxy-merger.webp' },
  { kind: 'supernova', src: '/images/cosmic/supernova-remnant.webp' },
];

export function CosmicReminderShowcase({ locale }: { locale: string }) {
  const [selected, setSelected] = useState<CosmicEventKind>('neutron-collision');
  const [playing, setPlaying] = useState(false);
  const tr = locale === 'tr';
  const names: Record<CosmicEventKind, string> = tr
    ? {
        'neutron-collision': 'Nötron çarpışması',
        'galaxy-collision': 'Galaksi birleşmesi',
        supernova: 'Süpernova',
      }
    : {
        'neutron-collision': 'Neutron collision',
        'galaxy-collision': 'Galaxy merger',
        supernova: 'Supernova',
      };
  const selectedEvent = EVENTS.find((event) => event.kind === selected)!;

  return (
    <>
      <div className="relative w-full max-w-4xl overflow-hidden rounded-[2rem] border border-white/10 bg-[#050713] shadow-2xl shadow-violet-950/25">
        <div className="relative min-h-[28rem] overflow-hidden sm:min-h-[32rem]">
          <Image
            key={selectedEvent.kind}
            src={selectedEvent.src}
            alt=""
            fill
            sizes="(max-width: 768px) 100vw, 896px"
            className="object-cover"
          />
          <div className="absolute inset-0 bg-[linear-gradient(to_bottom,rgba(2,3,10,.12),rgba(2,3,10,.32)_40%,rgba(2,3,10,.96)_100%)]" />
          <div className="absolute inset-x-0 bottom-0 z-10 flex flex-col items-center px-5 pb-9 text-center sm:px-10 sm:pb-11">
            <p className="text-2xl font-semibold tracking-[-0.03em] text-white sm:text-3xl">
              {names[selected]}
            </p>
            <p className="mt-3 max-w-md text-sm leading-6 text-white/65">
              {tr
                ? 'Hatırlatıcınız bir bildirim değil, yaşayan evrende hatırlanacak bir ana dönüşür.'
                : 'Your reminder becomes a moment in a living universe, not another notification.'}
            </p>
            <button
              type="button"
              onClick={() => setPlaying(true)}
              className="mt-6 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-black transition hover:bg-white/85"
            >
              {tr ? 'Kozmik olayı deneyimle' : 'Experience the cosmic event'}
            </button>
          </div>
        </div>
        <div className="relative grid grid-cols-3 gap-2 border-t border-white/10 bg-black/55 p-3 sm:p-4">
          {EVENTS.map((event) => (
            <button
              key={event.kind}
              type="button"
              onClick={() => setSelected(event.kind)}
              aria-pressed={selected === event.kind}
              className={`group relative min-h-24 overflow-hidden rounded-xl border text-left transition sm:min-h-28 ${
                selected === event.kind
                  ? 'border-white/45 text-white'
                  : 'border-white/10 text-white/60 hover:border-white/25 hover:text-white'
              }`}
            >
              <Image
                src={event.src}
                alt=""
                fill
                sizes="220px"
                className="object-cover opacity-65 transition group-hover:opacity-85"
              />
              <span className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/25 to-transparent" />
              <span className="absolute inset-x-2.5 bottom-2.5 text-[10px] leading-tight font-medium sm:text-[11px]">
                {names[event.kind]}
              </span>
            </button>
          ))}
        </div>
      </div>

      {playing ? (
        <CosmicReminderEvent
          kind={selected}
          locale={locale}
          noteTitle={tr ? 'Hatırlatıcı notunuz şimdi hazır.' : 'Your reminder note is ready.'}
          onDismiss={() => setPlaying(false)}
        />
      ) : null}
    </>
  );
}
