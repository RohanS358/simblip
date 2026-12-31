// SIMBLIP service worker — makes the app installable and keeps the shell
// working offline. Strategy: network-first with cache fallback for same-
// origin GETs (API calls are never cached). Notebook content itself lives
// in localStorage / the self-hosted Postgres gateway (/api/pg), not here.

const CACHE = 'simblip-v1'
// Content-hashed build output: a URL here never changes meaning, so it is
// served cache-first and written once — not re-fetched and re-copied into
// Cache Storage on every page load like everything else.
// ponytail: grows by one build's chunks per deploy; prune by build id if it matters.
const STATIC = 'simblip-static-v1'

self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      // Only this worker's own old versions. Cache Storage is shared: the voice, microphone and photo models live there too
      // (transformers-cache, kokoro-voices), and clearing them made students download hundreds of MB again.
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('simblip-') && k !== CACHE && k !== STATIC).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== location.origin) return
  if (url.pathname.startsWith('/api/')) return

  // Not on localhost: `next dev` reuses chunk URLs for new code, so a worker left over from a production run there
  // served stale modules ("module factory is not available") even after .next was deleted.
  if (url.pathname.startsWith('/_next/static/') && location.hostname !== 'localhost') {
    event.respondWith(
      caches.open(STATIC).then((cache) =>
        cache.match(request).then(
          (hit) =>
            hit ??
            fetch(request).then((response) => {
              if (response.ok) cache.put(request, response.clone()).catch(() => {})
              return response
            })
        )
      )
    )
    return
  }

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone()
          caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {})
        }
        return response
      })
      .catch(() =>
        caches.match(request).then(
          (hit) =>
            hit ??
            // Navigations fall back to the cached workspace shell.
            (request.mode === 'navigate' ? caches.match('/notebook') : undefined) ??
            Response.error()
        )
      )
  )
})
