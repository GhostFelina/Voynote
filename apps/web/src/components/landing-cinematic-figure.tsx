import Image from 'next/image';

export function LandingCinematicFigure({
  src,
  alt,
  caption,
}: {
  src: string;
  alt: string;
  caption: string;
}) {
  return (
    <figure className="relative overflow-hidden rounded-[1.75rem] border border-white/10 bg-black shadow-2xl shadow-violet-950/20">
      <div className="relative aspect-video w-full">
        <Image
          src={src}
          alt={alt}
          fill
          sizes="(max-width: 768px) 100vw, 768px"
          className="object-cover"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-black/10" />
      </div>
      <figcaption className="absolute inset-x-0 bottom-4 text-center font-mono text-[10px] tracking-[0.16em] text-white/55 uppercase">
        {caption}
      </figcaption>
    </figure>
  );
}
