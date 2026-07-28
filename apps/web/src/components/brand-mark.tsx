import Image from 'next/image';

/** The Voynote mark: a note folding into a world inside one spiral orbit. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <Image
      src="/images/brand/voynote-mark-v2.webp"
      alt=""
      width={64}
      height={64}
      sizes="64px"
      className={className}
      aria-hidden="true"
    />
  );
}
