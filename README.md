# Kiramika Room Planner

"See it in your space" for kiramika.com. A customer:

1. adds a photo of their shelf or table,
2. touches it up: brushes over things to remove (their own vases, clutter) and/or asks for an automatic brighten and clean-up, plus a free-text box for anything trickier,
3. draws one line over something with a known height (light switch cover, door, counter) to set the scale,
4. picks pieces from the catalog, drags them into place at true size, and saves a picture or requests a live consult.

Prototype this is based on: the Kiramika Room Planner artifact (customer mockups, Dec 2026).

## How it works

Lives at **https://envision.kiramika.com**, separate from the Wix site so the store can move later.

| Part | Where | Cost |
|---|---|---|
| Web app (this repo, static) | GitHub Pages | Free |
| Catalog, consult requests, consult photos | Supabase project `kiramika-envision` | Free tier |
| Email to Kiramika on each consult | Supabase Edge Function `notify-consult` + Resend | Free tier |
| Object removal (AI fill) | Hugging Face Space (Docker, `server/`) | Free CPU |
| Domain `envision.kiramika.com` | CNAME record in kiramika.com DNS (Wix today) | Free |

1. **Photo.** Taken with the camera or chosen. Read and resized in the browser.
2. **Touch up.** Brighten and clean up runs in the browser. Removing objects sends the photo and the brushed mask to the Space, which returns the edited photo and keeps nothing. Without `VITE_AI_URL` the Remove tool is hidden.
3. **Scale.** One line over something of known height. An optional second line handles depth. See `src/lib/scale.ts`.
4. **Choose pieces.** Catalog from the Supabase `products` table (falls back to `public/products/products.json`). Pieces sit at true size with soft shadows.
5. **Save or consult.** Save renders a JPEG. A consult request uploads the arranged photo to the private `consult-images` bucket, inserts a row in `consult_requests`, and calls `notify-consult`, which emails info@kiramika.com. Customers can submit but never read requests (row-level security). Nothing is sent to the customer automatically.

## Run it

```bash
npm install
cp .env.example .env.local   # fill in the anon key (public)
npm run dev
npm test
```

Photo tool locally:
```bash
cd server
pip install torch --index-url https://download.pytorch.org/whl/cpu
pip install -r requirements.txt pytest httpx
uvicorn app.main:app --reload --port 7860   # downloads the model (~200 MB) on first removal
pytest -q
```

## Deploy

- **Site:** every push to `main` runs `.github/workflows/deploy-site.yml` (tests, build, publish to GitHub Pages). In the repo: Settings > Pages > Source: GitHub Actions; custom domain `envision.kiramika.com`; Enforce HTTPS. `public/CNAME` holds the domain.
- **DNS:** `envision` CNAME to `<github-username>.github.io`.
- **Photo tool:** create a Docker Space on Hugging Face (free CPU). Add repo secret `HF_TOKEN` (write) and repo variable `HF_SPACE` (`owner/space-name`). Pushes that touch `server/` deploy it. Then set `VITE_AI_URL` in `.env.production` to the Space URL.
- **Email:** create a Resend account, verify `kiramika.com` (DNS records), then set the Edge Function secret `RESEND_API_KEY` in Supabase. Optional secrets: `CONSULT_TO` (default info@kiramika.com), `CONSULT_FROM`.
- **Viewing requests:** Supabase dashboard > Table editor > `consult_requests` (photos in Storage > `consult-images`). Update `status` as you go.
- **Free tier note:** Supabase pauses a free project after a week with no traffic; the Space sleeps after 48 hours idle and takes about a minute to wake.

## Camera

- **Phones and tablets:** "Take a photo" opens the phone's camera app (`<input capture="environment">`).
- **Desktops and laptops:** a live webcam view (`getUserMedia`, needs https). If the camera is blocked, the app offers "Choose a photo".

## Project layout

```
public/products/products.json   catalog the planner shows (temporary, see Catalog)
public/products/*.webp          transparent cutouts, cropped tight, 900px tall
scripts/make_cutout.py          makes a cutout from a product photo (background removal only)
src/App.tsx                     the four steps: photo, touch up, scale, choose pieces
src/components/TouchUp.tsx      brush-to-remove, brighten, undo, edit requests
src/components/ConsultForm.tsx  live consult request
src/lib/api.ts                  Supabase (catalog, consults) and the photo tool
src/lib/enhance.ts              in-browser brighten and clean up (+ tests)
supabase/                       database schema and the notify-consult function
server/                         photo tool for the Hugging Face Space (LaMa removal)
src/components/Stage.tsx        SVG stage: drawing calibration lines, dragging pieces
src/lib/scale.ts                calibration and pixels-per-inch math (+ tests)
src/lib/exportImage.ts          save picture
src/lib/embed.ts                iframe helpers for Wix
```

## Adding a piece

1. `python scripts/make_cutout.py "<product photo>.jpg" public/products/<id>.webp`
2. Open the cutout and check the edges. The crop must touch the very top and the base of the piece, because size comes from height.
3. Add an entry to `products.json` with `heightIn` from the listing.

## Deploy (Render, one click from GitHub)

`render.yaml` describes both parts:

| Service | What | Render plan |
|---|---|---|
| `kiramika-room-planner` | the web app (static) | Free |
| `kiramika-planner-api` | touch-ups + consult requests (Docker, ~2 GB RAM, 1 GB disk) | Standard |

1. Push this repo to GitHub.
2. In Render: **New > Blueprint**, pick the repo, **Apply**. First deploy takes ~10 minutes (it downloads the AI model).
3. When both are live, check the two addresses Render assigned. If they differ from the names in `render.yaml`, update `VITE_API_URL` (site) and `ALLOWED_ORIGINS` (API) and redeploy.
4. Add email settings on the API service (`SMTP_*`) so consult requests reach info@kiramika.com. Until then they're saved on the API's disk; list them with `GET /api/consults` and the generated `ADMIN_TOKEN`.
5. Optional: custom domain, e.g. `planner.kiramika.com` on the static site. Add it to `ALLOWED_ORIGINS`.

Every push to `main` redeploys. GitHub Actions runs the tests on each push (`.github/workflows/ci.yml`).

## Camera

- **Phones and tablets:** "Take a photo" opens the phone's own camera app (`<input capture="environment">`). Best quality, and it works inside the Wix embed.
- **Desktops and laptops:** "Take a photo" opens a live webcam view (`getUserMedia`). Browsers only allow this on https and, inside an iframe, only if the iframe has `allow="camera"`. Wix's "Embed a site" iframe may not, in which case the app says so and offers "Choose a photo". To get webcam inside Wix, link to the planner as its own page, or embed it with Wix's custom HTML element: `<iframe src="https://planner.kiramika.com" allow="camera" style="width:100%;height:1100px;border:0"></iframe>`.

## Linking from kiramika.com

Add a "See it in your space" button on product pages linking to `https://envision.kiramika.com/?product=<id>` (comma-separate several ids). The app does not depend on the store platform.

## Next up (not built yet)

- **Catalog sync.** Fill the Supabase `products` table from the store (Wix today, whatever replaces it later). Each product needs a height and a cutout, best as fields in the artist onboarding form.
- **Cutouts in the onboarding pipeline.** Run `make_cutout.py` automatically when a product is added (Form → Sheets → Drive → Wix flow).
- **Wall art.** Pieces hung on a wall need width and a different anchor (center, not base).
- **Consult scheduling.** Link the consult confirmation to a booking tool (Calendly or Wix Bookings) so customers pick a time directly.
- **Consult inbox.** A simple signed-in page for Kiramika to see and update requests (today: Supabase dashboard).
- **Smarter selection.** Tap an object to select it for removal (segmentation) instead of brushing.
- **Analytics.** Track opens, pieces placed, saves, click-through to product.
