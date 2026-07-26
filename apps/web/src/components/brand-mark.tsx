/**
 * The Voynote mark: one neuron with three synapses leaving it.
 *
 * Inline SVG rather than a file — it is small, it needs `currentColor` to
 * follow the surrounding text, and an extra network request for a 7×7 logo is
 * not worth it. The gradient id is namespaced so several marks on one page do
 * not collide.
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <radialGradient id="voynote-core" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#C4B5FD" />
          <stop offset="55%" stopColor="#7C5CFF" />
          <stop offset="100%" stopColor="#5B7CFA" />
        </radialGradient>
      </defs>

      {/* synapses */}
      <path
        d="M16 16 L27 7 M16 16 L5 11 M16 16 L20 28"
        stroke="url(#voynote-core)"
        strokeWidth="1.6"
        strokeLinecap="round"
        opacity="0.55"
      />

      {/* terminals */}
      <circle cx="27" cy="7" r="2.4" fill="#22D3EE" opacity="0.9" />
      <circle cx="5" cy="11" r="2" fill="#E879F9" opacity="0.85" />
      <circle cx="20" cy="28" r="1.8" fill="#2DD4BF" opacity="0.8" />

      {/* soma */}
      <circle cx="16" cy="16" r="6.5" fill="url(#voynote-core)" />
      <circle cx="16" cy="16" r="6.5" fill="none" stroke="#C4B5FD" strokeWidth="0.8" opacity="0.5" />
      <circle cx="13.8" cy="13.8" r="1.6" fill="#FFFFFF" opacity="0.55" />
    </svg>
  );
}
