# Old San Juan Walking Tour (PWA MVP)

Mobile-first, offline-capable, self-guided GPS + audio walking tour of Old San Juan:
10-stop classic route (~4.65 km / 2.9 mi street-snapped walking route, ~90 min with stops), narration in EN/ES/FR/DE/PT.
Static Vite PWA — no backend, no live TTS/image APIs on the client.

## Quick start

```bash
npm install
npm run dev        # http://localhost:5173  (add ?dev=1 for mock-GPS harness)
npm run build      # → dist/
npm run preview
```

## How it works

- **Map**: MapLibre GL JS + a single clipped Protomaps PMTiles file
  (`public/map/osj.pmtiles`, 745 KB, bbox `[-66.128,18.460,-66.105,18.474]`, maxzoom 16),
  styled to the palette in `public/map/style.json` (regenerate: `npm run style`).
  Label glyphs/sprites load from protomaps.github.io on first load and are runtime-cached.
- **Geofencing**: `watchPosition` + Haversine distance to each stop's
  `trigger_radius_m`. Visited stops persist in `localStorage` and never re-trigger
  while lingering (exit hysteresis at 1.6× radius). Manual fallback: tap any numbered
  marker, or Prev/Next in the stop sheet.
- **Audio**: "Start Walking Tour" tap unlocks the iOS audio context. Narration is
  pre-generated static MP3; only the selected language is fetched/cached
  (CacheFirst, cache name `osj-audio-${lang}-v${audioVersion}`).
- **Offline**: Workbox precaches app shell, `tour.json`, `route.geojson`, `style.json`,
  `osj.pmtiles`, illustrations and icons (~2.3 MB). Cache status pill shows
  "Offline ready — X MB cached". Missing MP3/illustration assets degrade gracefully.
- **Route**: street-snapped walking route 1→10 (open route, ends at La Fortaleza;
  not a closed loop), 4,650 m, OSRM foot profile via routing.openstreetmap.de
  (FOSSGIS) on OSM data, retrieved 2026-12-30. Note the real routed distance is
  ~4.65 km, not the 2.4 km straight-line estimate used in early drafts.
- **Mock GPS**: append `?dev=1` — slider + play/pause walks the route (arc-length
  interpolation over the snapped geometry), tap map to drop the mock position.
  Use this to test geofence entry/visited states indoors.

## Refreshing the map extract

```bash
# install go-pmtiles: https://github.com/protomaps/go-pmtiles/releases
pmtiles extract https://build.protomaps.com/YYYYMMDD.pmtiles public/map/osj.pmtiles \
  --bbox=-66.128,18.460,-66.105,18.474 --maxzoom=16
```

(Swap the date for the newest daily build. Current file: 20261229 build.)

## Asset specs (production)

| Asset | Spec |
|---|---|
| Illustrations | `public/assets/illustrations/stop_XX.webp`, 800×600, <120 KB. Swiss/architectural print, palette `#F0EDE6 / #1A1A1A / #B85C38 / #3A5A40 / #D8D3C8`. Generated 2026-12-30 in the locked Swiss/architectural style, visually inspected (no text/tourists/watermark), 800×600 WebP <120 KB each. |
| Narration | `public/assets/audio/{en,es,fr,de,pt}/stop_XX.mp3`, -16 LUFS, 44.1 kHz, 96–128 kbps. 2–3 min/stop (~250–375 words), written for the ear with orientation cues. **EN generated 2026-12-30** with Muse built-in TTS, voice Helio (`avocado_v2:MAI_03`, masculine American, gentle/friendly), loudnorm to -16 LUFS target (measured -16.3 to -16.7 LUFS, true peak ≤ -1.39 dBTP), mono 44.1 kHz 112 kbps, ~20 min total. ES/FR/DE/PT scripts done, narration deferred. Regenerate EN with `python3 scripts/narrate_en.py`. `duration_sec` in tour.json = actual EN duration. |
| Scripts | Fill `transcript` per language in `public/data/tour.json`. Never translate literally: *garitas, adoquines, El Morro, La Fortaleza, San Cristóbal, Calle del Cristo, Calle Norzagaray, Ballajá, Paseo de la Princesa, Puerta de San Juan*. |
| Cache busting | Bump `contentVersion` for data changes; bump per-language `audioVersion` in `tour.json` **and** `AUDIO_VERSIONS` in `vite.config.js` when MP3s are regenerated. |

## Push (maintainer)

Remote `origin` = `git@github.com:Reliev3/Osj_walking.git`. Auth is a repo deploy
key (`~/.ssh/osj_walking_deploy`, add public half in repo Settings → Deploy keys
with write access). Push with:

```bash
GIT_SSH_COMMAND="ssh -i ~/.ssh/osj_walking_deploy -o IdentitiesOnly=yes" git push -u origin main
```

## Deploy

HTTPS is required (Geolocation + Service Workers).

**Netlify** (`netlify.toml` in repo root — build `npm run build`, publish `dist`,
SPA fallback, `sw.js` no-cache, audio immutable):
1. app.netlify.com → Add new site → Import an existing project → GitHub → `Reliev3/Osj_walking`.
2. Netlify reads `netlify.toml`; just confirm and Deploy. Every push to `main` redeploys.
3. Quick test without connecting: drag-and-drop `dist/` into Netlify Drop.

**GitHub Pages** (`.github/workflows/deploy.yml` in repo — builds and deploys on
every push to `main`):
1. Repo Settings → Pages → Build and deployment → Source: **GitHub Actions**.
2. Push to `main` (or Actions tab → "Deploy to GitHub Pages" → Run workflow).
3. Site appears at `https://reliev3.github.io/Osj_walking/`.
All asset paths are relative (`base: './'` in `vite.config.js`; tour.json, PMTiles
and audio paths are relative), so both the Netlify root and the Pages
`/Osj_walking/` subpath work with the same build.

## Field-test checklist (Old San Juan, on foot)

- [ ] Load once on Wi-Fi, enable airplane mode, reload — map, route, stops all render
- [ ] Start tour, walk Plaza Colón → San Cristóbal: geofence fires once, audio autoplays
- [ ] Linger at a stop 3+ min: no re-trigger; leave and return: sheet opens, no autoplay
- [ ] Calle del Cristo / Calle San Sebastián: note GPS drift vs trigger radii (20–35 m)
- [ ] Verify each stop's standing coordinate: sightline to landmark + shade
- [ ] Bright-sun legibility of sheet/markers; tap targets with one hand
- [ ] Battery drain over 90 min with screen on
- [ ] Switch language mid-tour; confirm only that language's audio downloads
- [ ] Kill and reopen app mid-tour: visited stops remembered

## Known TODOs

1. **Narration ES/FR/DE/PT**: scripts/transcripts done for all 5 languages; EN MP3s generated. Generate remaining languages (same voice family if possible) when scope expands.
2. **On-site coordinate verification**: stop coordinates are desk estimates; verify
   standing points, sightlines, shade, and tune trigger radii for urban-canyon drift.
3. **Monetization (v1.1)**: Stripe Payment Link + unlock code — deferred.

<!-- deploy trigger 2026-12-30 -->
