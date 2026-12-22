/** @type {import('next').NextConfig} */
const nextConfig = {
  // The client's backend switch, derived from the server's.
  //
  // `NEXT_PUBLIC_CLOUD` decides whether the browser talks to Postgres through
  // /api/pg or to its own localStorage database (lib/data/db.ts), and it was a
  // SEPARATE switch from DATABASE_URL. Set one without the other — the obvious
  // thing to do, since DATABASE_URL is what a database gives you — and the two
  // halves disagree: the server is in cloud mode and authenticates real
  // sessions, while the browser signs in against its own storage and sends
  // tokens no server will accept. Every server-backed panel then answers 401
  // and renders as empty, which is what Course Mode and the admin console were
  // doing. One database, one decision: configure DATABASE_URL and the client
  // follows, unless NEXT_PUBLIC_CLOUD says otherwise explicitly.
  env: {
    NEXT_PUBLIC_CLOUD: process.env.NEXT_PUBLIC_CLOUD ?? (process.env.DATABASE_URL ? '1' : '0'),
  },
  typescript: {
    ignoreBuildErrors: false,
  },
  images: {
    unoptimized: true,
  },
  // Lighthouse flagged the first-party chunks as missing source maps —
  // without them, production errors (Sentry-less right now) are unreadable
  // minified stack traces. This ships .map files alongside the chunks; they
  // are only fetched when devtools is open, so there is no cost to real
  // users, but it does make the client source readable to anyone who looks.
  productionBrowserSourceMaps: true,
  // /api/courses reads content/courses/** at request time when no database is
  // configured (lib/server/course-files.ts). Next only traces files it can see
  // being imported, and these are read by path, so a deployment would ship the
  // route without the lessons it serves unless they are named here.
  outputFileTracingIncludes: {
    '/api/courses': ['./content/courses/**/*.json'],
  },
  // /tutorial was a client-side hop to /notebook; a permanent redirect removes the page and the chain.
  async redirects() {
    return [{ source: '/tutorial', destination: '/notebook', permanent: true }]
  },
  async headers() {
    // _next/static/* already gets long-lived immutable caching from Vercel;
    // these are the public/ assets that don't. sw.js is deliberately
    // excluded — a long max-age there would delay PWA update pickup.
    //
    // Content-Security-Policy lives in middleware.ts instead of here — it
    // needs a fresh per-request nonce, which this static headers() config
    // can't generate. HSTS/COOP/XFO/nosniff don't depend on the request, so
    // they're simpler to keep here and apply to every route incl. /api.
    return [
      {
        source: '/fonts/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      // Covers (16 MB of PNG/SVG), docs screenshots and vendored wasm were
      // served `max-age=0`, so every view re-requested them. They are not
      // content-hashed, so not immutable: a week, refreshed in the background.
      {
        source: '/:dir(cover|docs|vendor)/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=604800, stale-while-revalidate=86400' }],
      },
      {
        source: '/:path(logo|apple-icon|icon-192|icon-512).png',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      {
        source: '/:path*',
        headers: [
          // `preload` is the directive Lighthouse's strong-HSTS audit wants.
          // It only advertises eligibility — the domain is NOT on the preload
          // list until someone submits it at hstspreload.org, which is the
          // genuinely hard-to-reverse step. Do not submit until every current
          // and future subdomain of rohan-singh.com.np is HTTPS-only.
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          // With COOP above this makes the page crossOriginIsolated, which is what
          // lets the on-device model use several CPU threads (SharedArrayBuffer):
          // the difference between ~1 and ~5 tokens/s on a laptop with no GPU.
          // `credentialless` rather than `require-corp`: cross-origin images and
          // scripts still load (without cookies) instead of needing a CORP header
          // from every third party. Browsers that lack it ignore the header and
          // fall back to one thread.
          { key: 'Cross-Origin-Embedder-Policy', value: 'credentialless' },
        ],
      },
    ]
  },
}

export default nextConfig
