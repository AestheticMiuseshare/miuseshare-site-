# AestheticMiuseshare / Miuseshare
## Live

- GitHub Pages: https://aestheticmiuseshare.github.io/miuseshare-site-
- Direct purchase (instrumental WAV): https://aestheticmiuseshare.github.io/miuseshare-site-/pages/shop.html
- Aesthetic dissemination, Chinese: https://aestheticmiuseshare.github.io/miuseshare-site-/pages/doc/asad-cn.html
- Aesthetic dissemination, English: https://aestheticmiuseshare.github.io/miuseshare-site-/pages/doc/asad-en.html

Independent art creator's cross-cultural music and visual aesthetic project. Music presented as a series of musical travelogues, weaving music, imagery and text together.

## Live

- GitHub Pages: https://aestheticmiuseshare.github.io/miuseshare-site-

## Structure

- `index.html` — Home entry.
- `pages/` — Site pages
  - `catalog.html` — Listen & Platforms hub (music, video, social and image platform links).
  - `atlas.html` — Music Travelogue Atlas: world map of the places each piece of music comes from, five numbered pins each opening where it can be listened to.
  - `songlist.html` / `songlist.js` — Song catalog page and its rendering script.
  - `songscatalog.txt` — Single source for track names, styles, links and tags. No platform IDs stored here.
  - `doc/` — Bilingual introduction and aesthetic-system articles (about, asys, asjg, asad, perspective).
- `assets/images/` — Cover and illustration assets.
- `scripts/` — Auto-generated files
  - `updatesonglist.py` — Fills MusicBrainz / Discogs IDs, regenerates the JSON-LD `sameAs` blocks in `songlist.html` and the track section of `llms.txt`.
  - `updatesitemap.py` — Regenerates `sitemap.xml`.
- `style.css` — Shared site styles.
- `llms.txt` — Project summary and platform links for AI readers.
- `robots.txt` — Crawler rules and sitemap reference.
- `wrangler.toml` / `src/index.js` — Cloudflare Workers entry.

## Maintain

1. Add a track in `pages/songscatalog.txt` first.
2. Put the MusicBrainz release-group UUID and Discogs release ID into the matching dictionaries in `scripts/updatesonglist.py`.
3. Commit both files together. GitHub Actions regenerates `songlist.html`, `llms.txt` and `sitemap.xml`.

Dictionary keys must match the English track names in the catalog exactly, case-sensitive.

## Tags

AestheticMiuseshare, AestheticDirection, WorldMusic, PaintingAesthetic
