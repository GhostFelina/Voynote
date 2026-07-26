import { NextResponse, type NextRequest } from 'next/server';

import { DEFAULT_LOCALE, LOCALES, isLocale, resolveLocale } from '@voynote/i18n';

/**
 * Locale routing.
 *
 * Every page lives under `/{locale}/…`. A request without one is redirected to
 * the best match from, in order: an explicit cookie the user set, then their
 * `Accept-Language` header, then English.
 *
 * The redirect is a 307 rather than a 308 on purpose — the "right" locale for a
 * bare path depends on the visitor, so it must never be cached as permanent by
 * a browser or a CDN.
 */

const LOCALE_COOKIE = 'voynote_locale';
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** Paths that must never be rewritten into a locale segment. */
const PASSTHROUGH = [
  '/api',
  '/_next',
  '/_vercel',
  '/favicon.ico',
  '/robots.txt',
  '/sitemap.xml',
  '/manifest.webmanifest',
  '/opengraph-image',
  '/icon',
  '/apple-icon',
];

export function proxy(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl;

  if (PASSTHROUGH.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))) {
    return NextResponse.next();
  }

  // Anything with a file extension is a static asset.
  if (/\.[a-z0-9]+$/i.test(pathname)) return NextResponse.next();

  const segments = pathname.split('/');
  const first = segments[1];

  if (isLocale(first)) {
    const response = NextResponse.next();
    // Remember the choice so a later bare-path visit lands in the same place.
    if (request.cookies.get(LOCALE_COOKIE)?.value !== first) {
      response.cookies.set(LOCALE_COOKIE, first, {
        maxAge: COOKIE_MAX_AGE,
        path: '/',
        sameSite: 'lax',
        // Strictly a preference, never a credential — no need for httpOnly, and
        // the client language switcher reads it.
        httpOnly: false,
      });
    }
    return response;
  }

  const cookieLocale = request.cookies.get(LOCALE_COOKIE)?.value;
  const locale =
    cookieLocale && isLocale(cookieLocale)
      ? cookieLocale
      : resolveLocale(request.headers.get('accept-language'));

  const url = request.nextUrl.clone();
  url.pathname = `/${locale}${pathname === '/' ? '' : pathname}`;

  return NextResponse.redirect(url, 307);
}

export const config = {
  /**
   * Skip the middleware for static output entirely. Matching then redirecting
   * would still cost a function invocation per asset request.
   */
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\..*).*)'],
};

// Next only permits `middleware` and `config` to be exported from this module,
// so the cookie name is re-declared where the client switcher needs it rather
// than exported from here.
