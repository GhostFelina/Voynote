'use client';

import { bodySeed } from '@voynote/core';

import { BodyOrb } from './celestial-preview';

export function HeroNoteJourney({ locale }: { locale: string }) {
  const tr = locale === 'tr';

  return (
    <div
      className="pointer-events-none absolute inset-0 hidden overflow-hidden lg:block"
      aria-hidden="true"
    >
      <div className="hero-note-journey__card absolute bottom-[14%] left-[6%] w-56 rounded-2xl border border-white/15 bg-black/55 p-4 text-left shadow-2xl shadow-black/40 backdrop-blur-xl">
        <div className="flex items-center justify-between font-mono text-[9px] tracking-[0.16em] text-white/40 uppercase">
          <span>{tr ? 'Yeni not' : 'New note'}</span>
          <span>Product</span>
        </div>
        <p className="mt-3 text-[13px] font-medium text-white/90">
          {tr
            ? 'Hatırlatıcılar birer kainat olayına dönüşsün.'
            : 'Turn reminders into cosmic events.'}
        </p>
        <div className="mt-4 flex items-center gap-2 text-[10px] text-white/45">
          <span className="h-1.5 w-1.5 rounded-full bg-violet-400" />
          <span>{tr ? 'Galaksiye ekleniyor' : 'Joining its galaxy'}</span>
        </div>
      </div>

      <div className="hero-note-journey__world absolute bottom-[17%] left-[21%]">
        <div className="rounded-full bg-black/30 p-2 shadow-[0_0_45px_rgba(124,92,255,.45)] backdrop-blur-sm">
          <BodyOrb kind="terran" seed={bodySeed('voynote-hero-note-journey')} size={64} />
        </div>
      </div>

      <div className="hero-note-journey__arrival absolute top-[24%] left-[21%] flex items-center gap-2 rounded-full border border-white/10 bg-black/45 px-3 py-1.5 font-mono text-[9px] tracking-[0.12em] text-white/55 uppercase backdrop-blur-md">
        <span className="h-1.5 w-1.5 rounded-full bg-cyan-300 shadow-[0_0_9px_#67e8f9]" />
        {tr ? 'Not → Dünya → Galaksi' : 'Note → World → Galaxy'}
      </div>
    </div>
  );
}
