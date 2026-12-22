# Performance pass — December 2026

Measured A/B: the pre-change commit and this change, each built for
production and run against the same freshly seeded Postgres 16 (201
institutions, 30k profiles, 90k shares, 60k assignments, 300 × 20 KB pages).
The database was local, so absolute times are small. On production, where
every query is a network round trip to the database, removed round trips are
worth more than shown here.

## Results

| Path | Before | After | Change |
|---|---|---|---|
| `/notebook` first-load JS (gzip) | 1,709 KB | 995 KB | **−42%** |
| `/board` first-load JS | 1,710 KB | 1,348 KB | −21% |
| Landing `/` first-load JS | 344 KB | 250 KB | −27% |
| `/login`, `/legal` first-load JS | 303 / 299 KB | 251 / 248 KB | −17% |
| `POST /api/pg` 40 rows | 189 ms | 10 ms | **−94%** |
| Sync push, 30 pages | 48–88 ms | 30–34 ms | −30–66% |
| Sync pull, incremental (the 60 s poll) | 19–25 ms | 10–14 ms | −30–58% |
| Sync pull, full | 104–127 ms | 91–97 ms | −7–28% |
| Sign-in, 8 concurrent | 224–251 ms | 64–77 ms | **−69%** |

## What changed

Server
1. `db/migrations/005-hot-path-indexes.sql`: `institution_id` indexes on every
   tenant-scoped table the classroom polls (each poll was a full-table scan
   across all tenants), a `lower(email)` index for sign-in, and `created_at`
   on session files. **Run it on production**; nothing depends on it, but the
   reads stay table scans until it runs.
2. `/api/pg` POST: one multi-row upsert per column set (it ran one query per row).
3. `/api/pg` GET: ETag + `private, no-cache`, so an unchanged poll is a bodiless 304.
4. Redis: auto-pipelining (each cache op was 2–3 round trips), and invalidation in one DEL.
5. Async scrypt: sign-in no longer blocks every other request on the instance for ~80 ms.
6. Sync pull: 5 queries down to 2 (workspace, kv and page revs come back in one statement).
7. Sync push: rows are locked and version-checked without reading their content
   (only stale rows fetch bodies). Pages are upserted in one `unnest` statement.
   The second full quota sum is gone. The owner lock is one round trip.
8. Sync push bodies over 16 KB are gzipped by the client and inflated server-side (capped at 64 MB).
9. `/api/storage/[id]`: `If-None-Match` is answered from the manifest without
   loading the blob, and browsers may keep files (`no-cache` in place of `no-store`).
10. `/api/files`: the read-renewal write runs at most once a day per file; the
    full-table sweep runs on 1 upload in 20.
11. Board-live: drag patches coalesce into one DB write per session every
    300 ms (it was one full-jsonb rewrite per frame). The per-message log line is gone.
12. `/api/courses`: three grant/licence queries became one (the old path remains as a fallback for old schemas).

Client
13. The sidebar sections (assistant, inspector, palette, tools, uploads,
    library, TOC, courses) load on first open. The AI panel alone pulled the
    whole tool registry (lesson director, C++ interpreter, zod, SimScript corpus).
14. Non-board page kinds (doc, PDF, image, xlsx, pptx, web, course) are separate chunks.
15. Notes gallery, calendar, walkthrough and lesson player load when opened or once the browser is idle (`lazyWhen`).
16. DSA, Step Lab, code, cashflow, truth-table and grid-table renderers are dynamic.
17. Graph/chart helpers moved to `graph-series.ts` / `chart-series.ts`, so the inspector no longer drags recharts in.
18. The palette reads Step Lab engine names from a generated catalog in place of the registry with every engine's code.
19. GSAP on the landing page loads inside its effect; the storage notice (the only framer-motion user in the root layout) loads only when it has to show.
20. Device heartbeat: three requests in parallel, and once a minute from hidden tabs.
21. Service worker: content-hashed `/_next/static` chunks are cache-first and
    written once (every load re-fetched and re-copied them).
22. `public/cover`, `docs`, `vendor` cache for a week (they were `max-age=0`).
    Static file extensions skip the CSP proxy.

## Not done: needs a decision

- **Static public pages.** The per-request CSP nonce (`proxy.ts`) makes every
  page dynamic, including landing, docs and legal. That means a function
  render per visit, never a CDN hit. Making them static needs a hash-based CSP
  (or dropping the nonce from public pages). That is a security trade-off for the owner to decide.
- **mathjs (~180 KB gz)** is loaded with `create(all)`: the formula engine is
  the product and accepts any mathjs function, so trimming it changes behaviour.
- **matter-js** is wired synchronously through `play()` / `stepFrame()`.
- **DB pooler.** `PG_POOL_MAX=3` with a 5 s idle timeout means a 20 s classroom
  poll often opens a fresh TLS connection to Postgres. A pooled URL (Neon
  pooler, PgBouncer, or Cloudflare Hyperdrive below) removes that handshake from user requests.

## Cloudflare plan

Ordered by payoff per effort. Each step stands alone.

1. **Cloudflare in front of the domain (proxied DNS).** Edge TLS and HTTP/3
   close to users in Nepal and India, the CDN caching `/_next/static`,
   `/cover`, `/docs` and `/fonts`, and Argo/Smart Routing on the long hop to
   Vercel `bom1`. Configuration only, no code.
2. **R2 for file bytes.** `simblip_file_blobs` and `simblip_session_files`
   keep files as `bytea` in Postgres. Every file read streams megabytes through
   a function and the database, and they are most of the database's size.
   Move bytes to R2 (presigned PUT from the browser, reads from a Worker or a
   public bucket behind the CDN) and keep only the manifest row in Postgres.
   This is the Blob→R2 migration already planned; it waits on an R2 bucket.
3. **Hyperdrive** for the Postgres connection: pooled, warm connections near
   the database, with optional read caching. Usable from a Worker, and it fixes the pool/handshake cost above.
4. **Board-live on Durable Objects.** One Durable Object per live session holds
   the sockets and the latest board state in memory and persists on a timer.
   That replaces Redis pub/sub and the per-instance socket bookkeeping, and
   puts the realtime hop at the edge. The biggest latency win for the remote
   control and live annotation, and the largest piece of work.

Steps 2–4 need a Cloudflare account, an R2 bucket and API tokens, which only the owner can create.
