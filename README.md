# Old San Juan Walking Tour (online-first PWA)

Mobile-first, online-first with offline fallback, self-guided GPS + audio walking tour of Old San Juan:
10-stop classic route (~3.6 km / 2.3 mi street-snapped walking route, ~90 min with stops), narration in EN/ES/FR/DE/PT.
Static Vite PWA + one Netlify Function (unlock-code verification). No live TTS/image APIs on the client.
Marketing landing at `/` (`index.html`, static/SEO), tour app at `/app` (`app.html`,
PWA start_url; same origin so unlock localStorage carries over). Buy CTA on the
landing buy CTA = Stripe Payment Link (Managed Payments, $5.99, wired 2026-12-31).

## Quick start

```bash
npm install
npm run dev        # http://localhost:5173  (add ?dev=1 for mock-GPS harness)
npm run build      # → dist/
npm run preview
```

## How it works

- **Map (online-first)**: OpenFreeMap vector tiles (no API key,
  `tiles.openfreemap.org/planet`, OpenMapTiles schema) with a palette recolor of
  Positron bundled as `public/map/style-online.json` (regenerate:
  `python3 scripts/make-online-style.py`). No maxBounds online — wander freely.
  Tiles/fonts/sprites runtime-cached (CacheFirst, 500 entries, 7 days).
- **Offline fallback**: local Protomaps PMTiles (`public/map/osj.pmtiles`, 745 KB,
  `public/map/style.json`) used when offline at load or after repeated online
  source errors; bounds then clamp to the archive bbox. Archive is background-cached
  on first load and Range-sliced by the SW offline.
- **Live directions**: "Directions to next stop" (HUD + stop sheet) routes from
  current GPS/mock position via OSRM foot router (routing.openstreetmap.de),
  draws the line with distance/time; offline it points to the dashed static route.
- **Geofencing (trigger, not a gate)**: `watchPosition` + Haversine distance to
  each stop's `trigger_radius_m`. Arrival shows a "You've arrived" toast, vibrates
  (200 ms where supported) and autoplays narration. Unlocked stops are always
  manually playable anywhere — tap any marker or Prev/Next. Within 100 m but
  outside the trigger radius, an "I'm here — play" override appears (GPS-drift
  cover). Visited stops get a ✓ badge on marker + landing list, persist in
  `localStorage`, and never re-trigger while lingering (exit hysteresis 1.6×).
- **Audio**: "Start Walking Tour" tap unlocks the iOS audio context. EN narration
  streams on demand (no upfront prefetch); only the next stop is background-cached,
  and played files stay available offline (CacheFirst `osj-audio-en-v1`).
  ES/FR/DE/PT: transcripts only for now — sheet shows an "audio coming soon" note.
- **Offline**: Workbox precaches app shell, `tour.json`, `route.geojson`, both map
  styles, illustrations and icons. PMTiles/audio/online tiles are runtime-cached
  (see above). Instant start online; offline copy works after first load.
- **Route**: street-snapped walking route 1→10 (open route, ends at Plaza de
  Armas; not a closed loop), 3,628 m, OSRM foot profile via
  routing.openstreetmap.de (FOSSGIS) on OSM data, re-snapped 2026-12-31.
  Order ends 8 Paseo de la Princesa → 9 La Fortaleza → 10 Plaza de Armas
  (closest-points sequence, no uphill/downhill backtrack; field-test reorder).
  Note: stop ids/files are keyed to place, not order — `stop_09` files
  (scripts/audio/illustration) are Plaza de Armas (order 10) and `stop_10`
  files are La Fortaleza (order 9).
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
3. **Monetization**: paywall built (below); processor account + payment link still to set up.

<!-- deploy trigger 2026-12-30 -->

## Paywall (full lock-in: all 10 stops locked, $5.99)

Config in `src/config.js`: `FREE_STOPS`, `PRICE_LABEL`, `PAYMENT_LINK_URL`
(Stripe link), `VERIFY_ENDPOINT`, `ANALYTICS` placeholders (Umami/Plausible/
Meta Pixel IDs empty — funnel events log to localStorage `osj-funnel` +
console via `src/analytics.js`; UTMs pass to Stripe as `client_reference_id`).
Owner decision 2026-12-31: no free stops (`FREE_STOPS = 0`). Landing sells pre-purchase: hero illustration, route map, stop list with teasers, duration/distance, languages, price. Locked stops show illustration/title/teaser + lock overlay; markers carry a 🔒
badge; geofence arrival shows the teaser instead of autoplay. Unlock persists in
`localStorage` (`osj-unlocked`) and works offline after.

Verification is server-side only: `netlify/functions/verify-unlock.cjs`
(POST `{code}` → `{ok}`). **No valid codes are in the client bundle.**

### Owner setup (one time)
1. Netlify dashboard → osj-walking → Site configuration → Environment variables:
   - `UNLOCK_CODES` = comma-separated codes, e.g. `OSJ-TEST-2026,OSJ-OWNER-7F3K`
     (these two are the documented test/owner codes — change the owner one).
   - Optional `UNLOCK_SECRET` = long random string, enables signed tokens
     `OSJ1.<base64url-json>.<hex-hmac-sha256>` for issuing per-buyer codes.
   API alternative: `PUT https://api.netlify.com/api/v1/accounts/{account_id}/env/UNLOCK_CODES`
   with the Netlify token (see custom.netlify connector).
2. DONE 2026-12-31: Stripe Payment Link (Managed Payments) in
   `PAYMENT_LINK_URL`; `UNLOCK_SECRET` set in Netlify env via API.
3. Owner: set Stripe Payment Link after-payment redirect to
   `https://cartomapa.com/app?unlock=OSJ1.<signed-buyer-token>` (token given
   to owner privately, never committed; magic link stripped from URL after
   redeem). Same token works on osj-walking.netlify.app/app.

### Processor options (verify eligibility at signup — do not assume)
- **Stripe** Payment Links: simplest if Puerto Rico business eligibility
  confirms at signup.
- **Paddle / Dodo Payments**: merchant-of-record, handles tax; good fallback.
- **PayPal** checkout/link: widely available in PR, clunkier redirect flow.

### Issuing codes
- Manual: add a code to `UNLOCK_CODES` (comma list) and redeploy is NOT needed
  for env changes to functions on Netlify (new invocations read new env).
- Per-buyer signed token: with `UNLOCK_SECRET` set, mint
  `OSJ1.` + base64url(`{"exp":<unix>}`) + `.` + hex HMAC-SHA256(payload, secret).

### Deploy credits
Netlify Free = 300 credits/month hard cap; production deploy = 15 credits,
bandwidth 20/GB, requests 2/10k. Batch changes into single pushes.
