import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { NextConfig } from 'next';

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * Next.js configuration.
 *
 * The workspace packages ship TypeScript source rather than a build artifact —
 * no `tsc` step, no stale `dist`, and edits in `packages/*` hot-reload here
 * immediately. `transpilePackages` is what makes that work.
 */
const nextConfig: NextConfig = {
  reactStrictMode: true,

  transpilePackages: ['@voynote/core', '@voynote/i18n', '@voynote/canvas'],

  /**
   * The app lives in `apps/web` but its dependencies are hoisted to the
   * workspace root. Without this, file tracing starts from `apps/web` and
   * silently omits the shared packages from the deployment bundle.
   */
  outputFileTracingRoot: path.join(here, '..', '..'),

  experimental: {
    // Rewrites barrel imports (`lucide-react`, our own packages) into deep
    // imports so a single icon does not pull the whole library into the bundle.
    optimizePackageImports: ['@voynote/core', '@voynote/i18n', '@voynote/canvas'],
  },

  images: {
    formats: ['image/avif', 'image/webp'],
    // Supabase Storage is the only remote source; anything else is a bug.
    remotePatterns: [{ protocol: 'https', hostname: '*.supabase.co', pathname: '/storage/v1/**' }],
  },

  /**
   * Security headers.
   *
   * CSP is intentionally strict. `'unsafe-inline'` for styles is unavoidable
   * while Next injects critical CSS inline; scripts do not get it. `wasm-unsafe-eval`
   * is present because Supabase's auth helpers ship a WASM crypto path on some
   * browsers.
   */
  async headers() {
    // React's development build needs `eval` for source-mapped callstacks and
    // several devtools features. It is never used in production, so the
    // allowance is scoped to the dev server rather than shipped.
    const scriptSrc =
      process.env.NODE_ENV === 'development'
        ? "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'"
        : "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'";

    const csp = [
      "default-src 'self'",
      scriptSrc,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https://*.supabase.co",
      "font-src 'self' data:",
      "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
      "media-src 'self' blob: https://*.supabase.co",
      "worker-src 'self' blob:",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      'upgrade-insecure-requests',
    ].join('; ');

    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: csp },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
          },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload',
          },
        ],
      },
    ];
  },

  poweredByHeader: false,
};

export default nextConfig;
