/**
 * Tailwind v4 needs only its PostCSS plugin — no `tailwind.config.js`.
 * The design tokens live in `src/app/globals.css` under `@theme`.
 */
export default {
  plugins: {
    '@tailwindcss/postcss': {},
  },
};
