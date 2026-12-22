import { NextRequest, NextResponse } from 'next/server'

// Per-request nonce so script-src can drop 'unsafe-inline' for browsers that
// understand nonces while 'strict-dynamic' + the https:/unsafe-inline
// fallback keep older ones working — the pattern Next's own CSP docs and
// Google's strict-csp guide both recommend. Setting the nonce on the
// *request* headers (not just the response) is what makes Next thread it
// onto its own inline hydration scripts automatically.
function buildCsp(nonce: string) {
  return [
    `default-src 'self'`,
    // 'unsafe-eval' is load-bearing: SimScript (lib/scene/simscript.ts) runs
    // user/AI-authored scripts through `new Function` in the browser — that
    // execution IS the product, so there is nothing to sandbox away here.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'unsafe-inline' 'unsafe-eval' https:`,
    // Inline style="" is load-bearing here (canvas object positions/transforms
    // are set via style attrs, not classes) — a strict style-src would break
    // every object on the board.
    `style-src 'self' 'unsafe-inline'`,
    // Institution logos (app/admin) are admin-entered URLs on arbitrary
    // domains, so img-src can't be pinned to 'self'.
    `img-src 'self' data: blob: https:`,
    `font-src 'self' data:`,
    // Vercel Blob client uploads (lib/storage/manager.ts) talk to Vercel's
    // API for token verification and directly to blob storage for the bytes
    // themselves — both origins are outside 'self' by design (that's the
    // whole point of client-direct upload, see upload-url/route.ts's comment).
    // *.r2.cloudflarestorage.com: stored files are read straight from R2 via
    // signed links (app/api/storage/[id]/route.ts, lib/server/r2.ts).
    // cdn.jsdelivr.net: tesseract.js fetches its OCR worker, wasm core and English model from there on the first photographed
    // question of a session (lib/ai/attachments.ts). Without it every screenshot attachment fails with "Failed to fetch".
    `connect-src 'self' blob: https://cdn.jsdelivr.net https://vercel.com https://*.public.blob.vercel-storage.com https://*.r2.cloudflarestorage.com https://huggingface.co https://*.huggingface.co https://*.hf.co http://127.0.0.1:* ws://127.0.0.1:* ws://localhost:*`,
    `worker-src 'self' blob:`,
    `media-src 'self' blob:`,
    `manifest-src 'self'`,
    `frame-src 'self' https: http: data: blob:`,
    `frame-ancestors 'self'`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `upgrade-insecure-requests`,
  ].join('; ')
}

export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64')
  const csp = buildCsp(nonce)

  const requestHeaders = new Headers(request.headers)
  requestHeaders.set('x-nonce', nonce)
  requestHeaders.set('Content-Security-Policy', csp)

  const response = NextResponse.next({ request: { headers: requestHeaders } })
  response.headers.set('Content-Security-Policy', csp)
  return response
}

export const config = {
  matcher: [
    // Everything except API routes (JSON responses + the board-live WebSocket
    // upgrade, where a document CSP header is meaningless and risks
    // interfering with the upgrade handshake), static assets and the service
    // worker.
    // Files with a static extension (public/ covers, docs screenshots,
    // vendored wasm…) skip it too: a CSP header on an image is meaningless,
    // and each one was paying a middleware invocation.
    '/((?!api/|_next/static|_next/image|favicon.ico|sw.js|manifest\\.webmanifest|manifest|fonts/|logo\\.png|apple-icon\\.png|icon-192\\.png|icon-512\\.png|.*\\.(?:png|jpe?g|gif|svg|webp|avif|ico|woff2?|ttf|wasm|mjs|map|txt|md|gguf|bin|onnx)$).*)',
  ],
}
