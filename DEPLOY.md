# Stream Gallery — Cloudflare Pages + R2

Mobile random-cluster viewer. The **app** ships on Cloudflare Pages; **NPZ data** lives on R2.

## Architecture

| Asset | Host |
|-------|------|
| `index.html`, JS/CSS | Cloudflare Pages (`dist/`) |
| `catalog.csv` | Cloudflare Pages (`public/` → `dist/`) |
| `frame002/{Cluster}_{omega}.npz` | Cloudflare R2 bucket |

`manifest.json` is no longer required — the catalog drives which clusters appear, and all nine Ω_b runs use a fixed naming scheme.

## Data layout (one NPZ per cluster × Ω_b)

**Filename:** `frame002/{Cluster}_{omega}.npz`

- `{Cluster}` — exact catalog name (e.g. `ASCC_110`, `Berkeley_89`)
- `{omega}` — `0` for no-bar, else `20`, `25`, `30`, `35`, `39`, `45`, `50`, `55`

**Example:** `frame002/ASCC_110_20.npz`

**Arrays inside each file** (flat float32, no pickled dicts):

| Key | Purpose |
|-----|---------|
| `stream_x`, `stream_y` | Star positions (stream view) |
| `stream_isescaper` | Optional escape-time coloring |
| `orbit_x`, `orbit_y` | Galactic-frame backward orbit |
| `bf_orbit_x`, `bf_orbit_y` | Bar-frame backward orbit |

## How the app reads files

1. Pick random row from `catalog.csv` → `cluster` name.
2. For each selected run (`nobar` → `0`, `omega-20` → `20`, …), build path `frame002/{cluster}_{omega}.npz`.
3. **Dev:** fetch from `stream_gallery/public/frame002/…` (same origin).
4. **Prod:** fetch from `VITE_DATA_BASE` + `frame002/…` on R2.
5. Unzip NPZ with `fflate`, parse each `.npy` with `npyjs`.
6. Map keys into `{ stream, orbit, bfOrbit }` bundles cached per `cluster|runId`.
7. **Stream** view uses `stream_*`; **Orbit** uses `orbit_*` (galactic centre at origin); **Bar** uses `bf_orbit_*` (bar centre at origin).

## Prerequisites

1. [Cloudflare account](https://dash.cloudflare.com/sign-up) (free)
2. GitHub repo with `stream_gallery/` pushed
3. [Wrangler CLI](https://developers.cloudflare.com/workers/wrangler/install-and-update/): `npm install -g wrangler && wrangler login` (used for bucket creation and bulk upload)

## Local development

```bash
cd stream_gallery
# NPZ files live in public/frame002/{Cluster}_{omega}.npz

npm install
npm run dev
# → http://localhost:5173
```

Place your curated `public/catalog.csv` (`Cluster` column required; `logAge50` or `age_Gyr` for age display).

## Step 1 — Prepare files

From the repo root (`stream_viewer/`), which holds the simulation data and the catalogue:

```bash
~/anaconda3/bin/python scripts/build_gallery.py --folder frame002
```

It writes `stream_gallery/public/frame002/` and updates `stream_gallery/public/catalog.csv` (ages and frequency ratios). The clusters shown are the rows of `catalog.csv`.

## Step 2 — Create R2 bucket and upload

```bash
wrangler r2 bucket create stream-gallery-data

# From repo root (one file at a time, slow for the full set):
./scripts/upload_gallery_r2.sh frame002
```

Faster, with an rclone remote whose key covers this bucket (called `r2gallery` here):

```bash
rclone copy stream_gallery/public/frame002 r2gallery:stream-gallery-data/frame002 \
  --s3-no-check-bucket --checksum --progress --transfers 32 --exclude ".DS_Store"
```

Or upload via the R2 dashboard (drag the folder into the bucket). No CLI needed for that path.

**Wrangler v4 note:** `wrangler r2 object put` defaults to **local** dev storage. The upload script passes `--remote` so objects go to your real bucket. If you see `Resource location: local` in the output, re-run with `--remote`.

**Alternative CLIs** (optional): [rclone](https://developers.cloudflare.com/r2/get-started/cli/) or AWS CLI with an R2 API token — useful for very large trees; Wrangler uploads one file at a time.

Object keys on R2 must be:

```text
frame002/{Cluster}_{omega}.npz
```

## Step 3 — Public access + CORS

Cloudflare dashboard → **R2** → `stream-gallery-data` → **Settings**:

1. Enable **Public access** → `r2.dev` subdomain → note URL `https://pub-<id>.r2.dev/`
2. Add **CORS policy**:

```json
[
  {
    "AllowedOrigins": [
      "https://stream-gallery.pages.dev",
      "https://your-custom-domain.com",
      "http://localhost:5173"
    ],
    "AllowedMethods": ["GET", "HEAD"],
    "AllowedHeaders": ["*"],
    "MaxAgeSeconds": 86400
  }
]
```

## Step 4 — Cloudflare Pages project

| Setting | Value |
|---------|-------|
| Project name | `stream-gallery` |
| Production branch | `main` |
| Root directory | `stream_gallery` |
| Build command | `npm ci && npm run build` |
| Build output directory | `dist` |
| `NODE_VERSION` | `20` |

**Environment variables** (Production + Preview):

| Name | Value |
|------|-------|
| `VITE_BASE` | `/` |
| `VITE_DATA_BASE` | `https://pub-<id>.r2.dev/` |

`VITE_DATA_BASE` should be the R2 public root (trailing slash optional). The folder name is `DATA_FOLDER` in `src/constants.ts` (a `VITE_DATA_PREFIX` variable is no longer read). The app requests `{VITE_DATA_BASE}frame002/{Cluster}_{omega}.npz`.

## Step 5 — Verify

1. Open `https://<project>.pages.dev` on mobile
2. Loading ring ≥ 1.5 s, then random cluster from your catalog
3. **Stream** / **Orbit** / **Bar** toggles work
4. Run chips on the left; escape-time coloring when `stream_isescaper` present
5. Network tab: `GET https://pub-*.r2.dev/frame002/SomeCluster_20.npz` → 200, CORS OK

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| NPZ 403/404 | Check R2 public access; filename must match catalog `Cluster` exactly + `_omega` |
| CORS error | Add Pages URL to R2 CORS `AllowedOrigins` |
| `Unsupported dtype: \|O` | Re-save NPZ with flat float arrays, not nested dicts |
| Blank plot | Check `VITE_DATA_BASE`; cluster must exist in `catalog.csv` and have NPZ files |
| Build fails | Pages root directory must be `stream_gallery` |

## Updates

| Change | Action |
|--------|--------|
| App code | `git push` → Pages auto-rebuilds |
| Clusters shown | Delete rows in `public/catalog.csv`, commit, push |
| New simulations | See below |

**New simulations go in a new folder**, so the live page keeps working meanwhile:

1. Step 1 with a new `--folder` name
2. Set `DATA_FOLDER` (and `SOLAR_CIRCLE_RADIUS_KPC`, if the frame changed) in `src/constants.ts`
3. Upload the folder (step 2) and check that one file opens
4. Commit and push: data, resonance labels and solar circle switch together
5. Once the page works, delete the old folder in the bucket

## Production smoke test (local)

```bash
VITE_BASE=/ \
VITE_DATA_BASE=https://pub-<id>.r2.dev/ \
npm run build && npm run preview
```
