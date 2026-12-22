# Moving file bytes to Cloudflare R2

Stored notebook files (`/api/storage/[id]`) can keep their bytes in R2 instead
of `simblip_file_blobs.data` (bytea in Postgres). Uploads still go through the
route, which hashes the bytes, enforces the 150 MB quota and then writes to R2.
Downloads get a 5-minute signed R2 link, so the bytes no longer pass through a
function or the database. Code: `lib/server/r2.ts` (SigV4, no SDK).

Until the variables below are set, nothing changes: every file stays in Postgres.

## Steps (in this order)

1. **Cloudflare dashboard → R2 → Create bucket**, e.g. `simblip-files`, location hint Asia-Pacific.
2. **Bucket → Settings → CORS policy**, so browsers can read signed links:

   ```json
   [
     {
       "AllowedOrigins": ["https://simblip.rohan-singh.com.np", "http://localhost:3000"],
       "AllowedMethods": ["GET"],
       "AllowedHeaders": ["*"],
       "ExposeHeaders": ["Content-Type", "Content-Disposition", "ETag"],
       "MaxAgeSeconds": 86400
     }
   ]
   ```

3. **R2 → Manage API tokens → Create token** with *Object Read & Write*,
   scoped to that bucket. Note the Access Key ID, Secret Access Key and your Account ID.
4. **Run `db/migrations/006-r2-file-bytes.sql`** on the production database
   (it adds `r2_key`; existing rows are untouched).
5. **Set the Vercel env vars** (Production; Preview too if wanted), then redeploy:
   `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`.
   From then on, new uploads land in R2.
6. **Move the existing bytes** (safe to stop and re-run; try `--dry-run` first):

   ```bash
   DATABASE_URL=… R2_ACCOUNT_ID=… R2_ACCESS_KEY_ID=… R2_SECRET_ACCESS_KEY=… R2_BUCKET=simblip-files \
     node --experimental-strip-types --import ./scripts/test/register.mjs scripts/migrate-blobs-to-r2.mjs
   ```

7. At a quiet moment, run `VACUUM FULL simblip_file_blobs;` to give the space
   back to the disk. It takes an exclusive lock on the table while it runs.

## Not moved yet

- Presentation/session files (`/api/files`, `simblip_session_files`). They
  expire after 3 h or 7 days, so they don't accumulate; they are next if they turn out to matter.
- Direct browser-to-R2 uploads. Uploads still pass through the function, so the
  4.5 MB body cap still applies to a single file. Presigned PUT plus a commit
  call would lift it; that needs R2 checksum support to keep the server-side integrity check.
