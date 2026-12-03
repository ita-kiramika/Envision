---
title: Kiramika Envision Photo Tool
emoji: 🏺
colorFrom: green
colorTo: yellow
sdk: docker
app_port: 7860
pinned: false
---

Photo tool for envision.kiramika.com. Stores nothing.

- `/api/edit`: removes what a customer circles in a photo of their room (LaMa). Written changes use FLUX Fill only when `FAL_KEY` is set.
- `/api/cutout`: transparent cutouts of store product photos, used by the hourly catalog sync.

Set `ALLOWED_ORIGINS` in the Space settings if the site address changes.
