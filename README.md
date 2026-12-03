# Kiramika Room Planner

"See it in your space" for kiramika.com. A customer:

1. adds a photo of their shelf or table,
2. touches it up: brushes over things to remove (their own vases, clutter) and/or asks for an automatic brighten and clean-up, plus a free-text box for anything trickier,
3. draws one line over something with a known height (light switch cover, door, counter) to set the scale,
4. picks pieces from the catalog, drags them into place at true size, and saves a picture or requests a live consult.

Prototype this is based on: the Kiramika Room Planner artifact (customer mockups, Dec 2026).

## How it works

1. **Photo.** Read and resized in the browser. It only goes to the server when the customer uses a touch-up (processed and returned, not stored) or sends a consult request (stored with the request).
2. **Touch-up.** `POST /api/remove` fills brushed areas with LaMa inpainting. `POST /api/enhance` does denoise, white balance, shadow lift, local contrast and gentle sharpening (stronger for dark photos). Every edit is undoable.
3. **Scale.** The customer draws one line over a reference object and picks what it is. That gives pixels per inch at that spot. An optional second line at a different depth lets pieces grow as they're dragged toward the camera and shrink as they move away (linear in y, clamped). See `src/lib/scale.ts`.
4. **Place.** Each piece is drawn at `heightIn × pixels-per-inch` at its base, with a soft contact shadow. Pieces lower in the frame draw in front.
5. **Save or consult.** Save renders the scene to a JPEG. "Request a live consult" sends name, email, phone, video/phone/in-person, good times, photo-edit requests, a message, the pieces placed and the arranged photo to `POST /api/consult`. It's saved in SQLite and emailed to info@kiramika.com when SMTP is configured. Nothing is sent to the customer automatically.

## Run it

Frontend:
```bash
npm install
VITE_API_URL=http://localhost:8000 npm run dev
npm test         # scale math tests
npm run build    # static site in dist/
```

Backend (Python 3.11+):
```bash
cd server
pip install torch --index-url https://download.pytorch.org/whl/cpu
pip install -r requirements.txt pytest httpx
uvicorn app.main:app --reload --port 8000   # downloads the LaMa model (~200 MB) on first removal
pytest -q                                   # API tests (uses the real model)
```

Deploy the backend with `server/Dockerfile` (build from the repo root: `docker build -f server/Dockerfile .`). It needs about 2 GB RAM. Render, Railway or Fly all work. Mount a volume at `/data` so consult requests persist. Settings are in `server/.env.example`.

The frontend still works with no backend: touch-up shows an error and the catalog falls back to `products.json`.

## Project layout

```
public/products/products.json   catalog the planner shows (temporary, see Catalog)
public/products/*.webp          transparent cutouts, cropped tight, 900px tall
scripts/make_cutout.py          makes a cutout from a product photo (background removal only)
src/App.tsx                     the four steps: photo, touch up, scale, choose pieces
src/components/TouchUp.tsx      brush-to-remove, brighten, undo, edit requests
src/components/ConsultForm.tsx  live consult request
src/lib/api.ts                  calls to the backend
server/app/main.py              API: enhance, remove, consult, products, admin list
server/app/imaging.py           enhancement + LaMa removal
server/app/consults.py          SQLite storage + email to Kiramika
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

## Putting it on kiramika.com (Wix)

After deploying, in the Wix Editor add **Embed Code > Embed a site** (or the custom HTML element above) pointing at the planner's address. A "See it in your space" button on product pages can link straight to it.

- Product pages can link to the planner with a piece preselected: `https://<planner-host>/?product=peach-ranunculus-michael-golden` (comma-separate several ids).
- The app posts `{type: 'kiramika-room-planner:height', height}` to the parent so a Velo snippet can resize the iframe. Optional.
- "View piece" links open with `target="_top"` so they leave the iframe.

## Next up (not built yet)

- **Catalog from Wix Stores.** Replace `products.json` with a small endpoint (Wix Velo HTTP function or the Wix Stores Catalog V3 API) that returns the same shape. Needs a `heightIn` field and a cutout image per product, best as custom fields in the product onboarding form so artists supply height and a straight-on photo.
- **Cutouts in the onboarding pipeline.** Run `make_cutout.py` automatically when a product is added (Form → Sheets → Drive → Wix flow).
- **Wall art.** Pieces hung on a wall need width and a different anchor (center, not base).
- **Consult scheduling.** Link the consult confirmation to a booking tool (Calendly or Wix Bookings) so customers pick a time directly.
- **Consult inbox.** A simple page for Kiramika to see requests (the API already has `GET /api/consults` behind ADMIN_TOKEN).
- **Smarter selection.** Tap an object to select it for removal (segmentation) instead of brushing.
- **Analytics.** Track opens, pieces placed, saves, click-through to product.
