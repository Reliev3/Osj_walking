# Old San Juan Walking Tour (PWA MVP)

Mobile-first, offline-capable, self-guided GPS + audio walking tour of Old San Juan:
10-stop classic loop (~2.4 km / 1.5 mi, ~90 min), narration in EN/ES/FR/DE/PT.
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
- **Mock GPS**: append `?dev=1` — slider + play/pause walks the route, tap map to
  drop the mock position. Use this to test geofence entry/visited states indoors.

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
| Illustrations | `public/assets/illustrations/stop_XX.webp`, 800×600, <120 KB. Swiss/architectural print, palette `#F0EDE6 / #1A1A1A / #B85C38 / #3A5A40 / #D8D3C8`. Current files are **PIL-generated placeholders** (`npm run placeholders`) — replace with img2img from own street-level photos (not raw Street View, for commercial ToS). |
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

**Netlify**: connect repo, build command `npm run build`, publish directory `dist`.
Or drag-and-drop `dist/` into Netlify Drop for a quick test URL.

**GitHub Pages**: Settings → Pages → deploy from branch, or use an Actions workflow
running `npm ci && npm run build` and publishing `dist/`. All asset paths are
relative (`base: './'`), so the `/Osj_walking/` subpath works.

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
2. **Real illustrations**: replace placeholders via img2img style prompt (see asset specs).
3. **Street-snapped route**: `route.geojson` is straight stop-to-stop segments; snap to
   walkable streets (OSM routing) before public launch. Mock-GPS walks the same segments.
4. **On-site coordinate verification**: stop coordinates are desk estimates; verify
   standing points, sightlines, shade, and tune trigger radii for urban-canyon drift.
5. **Monetization (v1.1)**: Stripe Payment Link + unlock code — deferred.
