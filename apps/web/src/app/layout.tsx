import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';

import './globals.css';

/**
 * Root layout.
 *
 * Deliberately thin: `lang` and `dir` cannot be known here because the locale
 * lives one segment down, so the real document shell is `[locale]/layout.tsx`.
 * This file exists only to load the stylesheet and set the metadata defaults
 * that apply regardless of language.
 */

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000'),
  applicationName: 'Voynote',
  authors: [{ name: 'GhostFelina', url: 'https://github.com/GhostFelina' }],
  creator: 'GhostFelina',
  publisher: 'Voynote',
  formatDetection: { email: false, address: false, telephone: false },
  icons: {
    icon: [{ url: '/icon.svg', type: 'image/svg+xml' }],
    apple: [{ url: '/apple-icon.png' }],
  },
  manifest: '/manifest.webmanifest',
};

export const viewport: Viewport = {
  // The canvas handles its own zoom; browser pinch-zoom on top of it fights the
  // gesture handler and feels broken. Text scaling is unaffected.
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  themeColor: [{ media: '(prefers-color-scheme: dark)', color: '#000000' }],
  colorScheme: 'dark',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return children;
}
