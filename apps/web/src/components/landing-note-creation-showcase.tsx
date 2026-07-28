'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';

const stages = ['write', 'world', 'galaxy'] as const;
type Stage = (typeof stages)[number];

export function LandingNoteCreationShowcase({ locale }: { locale: string }) {
  const tr = locale === 'tr';
  const [stage, setStage] = useState<Stage>('write');
  const active = stages.indexOf(stage);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setInterval(() => {
      setStage((current) => stages[(stages.indexOf(current) + 1) % stages.length] ?? 'write');
    }, 4200);
    return () => window.clearInterval(timer);
  }, []);

  const labels = tr
    ? ['Notunu yaz', 'Dünyanı seç', 'Galaksiye yerleştir']
    : ['Write your note', 'Choose its world', 'Place it in a galaxy'];

  return (
    <div className="w-full max-w-5xl overflow-hidden rounded-[1.75rem] border border-white/10 bg-[#050507] shadow-2xl shadow-violet-950/20">
      <div className="grid lg:min-h-[34rem] lg:grid-cols-[.78fr_1.22fr]">
        <div className="border-white/10 p-5 sm:p-6 lg:border-r lg:p-8">
          <div className="font-mono text-[10px] tracking-[0.15em] text-white/40 uppercase">
            {tr ? 'Bir notun yolculuğu' : 'The journey of a note'}
          </div>
          <h3 className="mt-4 max-w-[14ch] text-[clamp(1.55rem,6vw,1.9rem)] leading-[1.08] font-medium tracking-[-0.04em] text-white lg:mt-5">
            {tr
              ? 'Yazdığınız şey, yaşayan bir yere dönüşür.'
              : 'What you write becomes a living place.'}
          </h3>
          <p className="mt-3 max-w-sm text-[13px] leading-6 text-white/50 sm:mt-4 sm:text-[14px] sm:leading-7">
            {tr
              ? 'Not oluşturma, düz bir form değil; düşüncenizi kendi dünyası ve yörüngesiyle kainata yerleştiren bir akıştır.'
              : 'Creating a note is not a flat form. It places your thought in the universe with its own world and orbit.'}
          </p>

          <div
            className="mt-6 grid grid-cols-3 gap-1.5 lg:mt-9 lg:block lg:space-y-2"
            role="tablist"
            aria-label={tr ? 'Not oluşturma adımları' : 'Note creation steps'}
          >
            {stages.map((item, index) => (
              <button
                key={item}
                type="button"
                role="tab"
                aria-selected={stage === item}
                onClick={() => setStage(item)}
                className={`flex min-w-0 flex-col items-center gap-2 rounded-xl border px-1.5 py-2.5 text-center transition-colors lg:w-full lg:flex-row lg:gap-3 lg:px-3 lg:py-3 lg:text-left ${
                  stage === item
                    ? 'border-violet-400/35 bg-violet-400/10 text-white'
                    : 'border-transparent text-white/40 hover:bg-white/[.04] hover:text-white/70'
                }`}
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full border border-current font-mono text-[10px]">
                  {index + 1}
                </span>
                <span className="text-[10px] leading-4 font-medium sm:text-[11px] lg:text-[13px]">
                  {labels[index]}
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="relative flex min-h-[22rem] items-center justify-center overflow-hidden border-t border-white/8 p-4 sm:min-h-[26rem] sm:p-6 lg:min-h-[28rem] lg:border-t-0 lg:p-10">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_68%_42%,rgba(111,76,255,.15),transparent_42%)]" />
          <div key={stage} className="landing-creation-stage relative z-10 w-full max-w-xl">
            {stage === 'write' ? <WriteStage tr={tr} /> : null}
            {stage === 'world' ? <WorldStage tr={tr} /> : null}
            {stage === 'galaxy' ? <GalaxyStage tr={tr} /> : null}
          </div>
        </div>
      </div>
    </div>
  );
}

function WriteStage({ tr }: { tr: boolean }) {
  return (
    <div className="rounded-2xl border border-white/12 bg-[#09090c]/95 shadow-2xl shadow-black/60 backdrop-blur-xl">
      <div className="flex items-center justify-between border-b border-white/8 px-4 py-3 sm:px-5">
        <div className="text-[10px] tracking-[0.1em] text-white/40 uppercase">
          {tr ? 'Product / Yeni not' : 'Product / New note'}
        </div>
        <span className="rounded-full border border-violet-300/20 bg-violet-400/10 px-2.5 py-1 text-[9px] text-violet-200">
          {tr ? 'Taslak' : 'Draft'}
        </span>
      </div>
      <div className="px-4 py-4 sm:px-5 sm:py-5">
        <p className="text-[18px] leading-tight font-medium tracking-[-0.025em] text-white sm:text-[22px]">
          {tr ? 'Hatırlatıcılar kainat olaylarına dönüşsün' : 'Let reminders become cosmic events'}
        </p>
        <p className="mt-3 text-[12px] leading-5 text-white/45 sm:text-[13px] sm:leading-6">
          {tr
            ? 'İki nötron yıldızı çarpıştığında bu fikre yeniden dön.'
            : 'Return to this idea when two neutron stars collide.'}
        </p>
      </div>
      <div className="flex flex-wrap gap-1.5 border-y border-white/8 px-4 py-3 text-[9px] text-white/45 sm:gap-2 sm:px-5 sm:text-[10px]">
        {[
          'Aa',
          'B',
          '• List',
          'Link',
          tr ? 'Görsel' : 'Image',
          tr ? 'Hatırlatıcı' : 'Reminder',
        ].map((tool) => (
          <span key={tool} className="rounded-lg border border-white/8 px-2.5 py-1.5">
            {tool}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2 px-4 py-3 sm:px-5 sm:py-4">
        <Meta
          label={tr ? 'Gökcismi' : 'Celestial body'}
          value={tr ? 'Karasal dünya' : 'Terran world'}
        />
        <Meta label={tr ? 'Hatırlatıcı' : 'Reminder'} value="21:30 · Supernova" />
      </div>
    </div>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-white/8 bg-black/30 px-3 py-2.5">
      <span className="block truncate text-[8px] tracking-[0.12em] text-white/30 uppercase">
        {label}
      </span>
      <span className="mt-1 block truncate text-[10px] text-white/70 sm:text-[11px]">{value}</span>
    </div>
  );
}

function WorldStage({ tr }: { tr: boolean }) {
  return (
    <div className="relative mx-auto aspect-[4/3] max-w-lg overflow-hidden rounded-2xl border border-white/10 bg-black shadow-2xl shadow-black/60 sm:aspect-[16/10]">
      <Image
        src="/images/cosmic/note-world-arrival-v2.webp"
        alt=""
        fill
        sizes="(min-width: 1024px) 560px, 92vw"
        className="scale-[1.2] object-cover object-[79%_center]"
      />
      <div className="absolute inset-0 bg-gradient-to-t from-black via-black/5 to-black/15" />
      <div className="absolute right-3 bottom-3 left-3 rounded-xl border border-white/10 bg-black/60 p-3 text-left backdrop-blur-xl sm:right-5 sm:bottom-5 sm:left-5 sm:p-4">
        <span className="font-mono text-[8px] tracking-[0.14em] text-cyan-200/65 uppercase sm:text-[9px]">
          {tr ? 'Atmosfer analizi tamamlandı' : 'Atmosphere analysis complete'}
        </span>
        <p className="mt-1.5 text-[14px] font-medium text-white sm:text-[17px]">
          {tr ? 'Notunuz artık yaşayan bir dünya.' : 'Your note is now a living world.'}
        </p>
        <p className="mt-1 text-[9px] text-white/45 sm:text-[11px]">
          {tr ? 'Karasal · 0.94 Dünya kütlesi · Ilıman' : 'Terran · 0.94 Earth masses · Temperate'}
        </p>
      </div>
    </div>
  );
}

function GalaxyStage({ tr }: { tr: boolean }) {
  return (
    <div className="relative mx-auto aspect-[4/3] max-w-lg overflow-hidden rounded-2xl border border-white/10 bg-black shadow-2xl shadow-black/60 sm:aspect-[16/10]">
      <Image
        src="/images/cosmic/note-world-arrival-v2.webp"
        alt=""
        fill
        sizes="(min-width: 1024px) 560px, 92vw"
        className="object-cover"
      />
      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-transparent to-black/10" />
      <div className="absolute right-3 bottom-3 left-3 flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/60 px-3 py-3 backdrop-blur-lg sm:right-4 sm:bottom-5 sm:left-4 sm:px-4">
        <div className="text-[10px] text-white/75 sm:text-[12px]">
          {tr ? 'Product galaksisine eklendi' : 'Added to the Product galaxy'}
        </div>
        <span className="shrink-0 font-mono text-[8px] tracking-[0.1em] text-violet-200 uppercase sm:text-[9px]">
          {tr ? 'Hatırlatıcı açık' : 'Reminder on'}
        </span>
      </div>
    </div>
  );
}
