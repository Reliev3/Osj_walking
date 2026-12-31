import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// MapLibre v6 loads its tile worker from a separate file
// (maplibre-gl-worker.mjs) that Vite does not emit by default — without this
// the worker request hits the SPA fallback (HTML) and no tiles ever render.
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
maplibregl.setWorkerUrl(maplibreWorkerUrl);
import { Protocol } from 'pmtiles';
import { registerSW } from 'virtual:pwa-register';
import './style.css';
import { distanceM, pointAlongLine } from './geo.js';
import { FREE_STOPS, PRICE_LABEL, PAYMENT_LINK_URL, VERIFY_ENDPOINT } from './config.js';

const DEV = new URLSearchParams(location.search).has('dev');
const $ = (id) => document.getElementById(id);
const store = {
  get visited() { try { return new Set(JSON.parse(localStorage.getItem('osj-visited') || '[]')); } catch { return new Set(); } },
  set visited(s) { localStorage.setItem('osj-visited', JSON.stringify([...s])); },
  get lang() { return localStorage.getItem('osj-lang') || null; },
  set lang(v) { localStorage.setItem('osj-lang', v); },
};

let tour, routeCoords, map, lang, activeStop = null, userMarker = null, mockPos = null;
let unlocked = localStorage.getItem('osj-unlocked') === '1';
const isLocked = (stop) => stop.order > FREE_STOPS && !unlocked;
async function redeemCode(code) {
  const status = $('unlock-status');
  if (status) status.textContent = 'Checking…';
  try {
    const res = await fetch(VERIFY_ENDPOINT, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.ok) {
      unlocked = true;
      localStorage.setItem('osj-unlocked', '1');
      refreshMarkers();
      if (status) status.textContent = '✓ Unlocked — enjoy the full tour!';
      if (activeStop) openStop(activeStop);
      return true;
    }
    if (status) status.textContent = 'That code did not work.';
  } catch {
    if (status) status.textContent = 'Could not verify — check connection and retry.';
  }
  return false;
}
let currentPos = null, onlineBasemap = false, offlineStyle = null, tileErrors = 0, directionsGeoJSON = null;
let visited = store.visited;
const markers = new Map();

// ---------- Offline / cache status ----------
function setCacheStatus(text) {
  const el = $('cache-status');
  el.textContent = text;
  el.classList.remove('hidden');
  $('start-cache-note').textContent = text;
}
async function reportCacheSize() {
  try {
    if (!('caches' in window)) return;
    let bytes = 0, count = 0;
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const req of await cache.keys()) {
        count++;
        const res = await cache.match(req);
        if (res) bytes += (await res.clone().blob()).size;
      }
    }
    if (count && !navigator.onLine) setCacheStatus(`✓ Offline copy — ${(bytes / 1048576).toFixed(1)} MB cached`);
  } catch { /* non-fatal */ }
}
function updateOnlineBanner() {
  $('offline-banner').classList.toggle('hidden', navigator.onLine);
}
addEventListener('online', updateOnlineBanner);
addEventListener('offline', updateOnlineBanner);

if ('serviceWorker' in navigator) {
  registerSW({
    immediate: true,
    onOfflineReady() { $('start-cache-note').textContent = 'Online tour · works offline after first load'; reportCacheSize(); },
    onNeedRefresh() { setCacheStatus('Update available — reopen to refresh'); },
    onRegisteredSW() { reportCacheSize(); },
  });
}

// ---------- Audio unlock (iOS) ----------
let audioCtx = null;
function unlockAudio() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const buf = audioCtx.createBuffer(1, 1, 22050);
    const src = audioCtx.createBufferSource();
    src.buffer = buf;
    src.connect(audioCtx.destination);
    src.start(0);
  } catch { /* audio element still works after user gesture */ }
}

// ---------- Stop sheet ----------
function contentFor(stop) {
  return stop.content[lang] || stop.content.en;
}
function openStop(stop, { autoplay = false } = {}) {
  activeStop = stop;
  if (!isLocked(stop)) { visited.add(stop.id); store.visited = visited; }
  refreshMarkers();
  const c = contentFor(stop);
  $('stop-kicker').textContent = `Stop ${stop.order} / ${tour.stops.length}`;
  $('stop-title').textContent = c.title;
  $('stop-subtitle').textContent = c.subtitle || '';
  const locked = isLocked(stop);
  $('stop-transcript').textContent = locked
    ? (c.transcript || '').slice(0, 280).trim() + '…'
    : (c.transcript || '');
  $('paywall').classList.toggle('hidden', !locked);
  if (locked) {
    $('paywall-price').textContent = PRICE_LABEL;
    const buy = $('paywall-buy');
    if (PAYMENT_LINK_URL) {
      buy.href = PAYMENT_LINK_URL; buy.textContent = 'Unlock full tour';
      buy.classList.remove('opacity-50', 'pointer-events-none');
    } else {
      buy.removeAttribute('href'); buy.textContent = 'Coming soon';
      buy.classList.add('opacity-50', 'pointer-events-none');
    }
  }
  const img = $('stop-img');
  img.onerror = () => img.classList.add('hidden');
  img.onload = () => img.classList.remove('hidden');
  img.src = stop.illustration;
  img.alt = c.title;
  const audio = $('stop-audio');
  $('audio-error').classList.add('hidden');
  // Only EN narration is recorded so far; other languages show the
  // transcript with a note instead of a broken player.
  const hasAudio = lang === 'en' && !locked;
  audio.classList.toggle('hidden', !hasAudio);
  const coming = $('audio-coming');
  coming.classList.toggle('hidden', hasAudio || locked);
  if (!hasAudio) coming.textContent = `Audio in ${tour.languages[lang].label} coming soon — transcript below.`;
  audio.onerror = () => { if (hasAudio) $('audio-error').classList.remove('hidden'); };
  if (hasAudio && audio.dataset.src !== c.audio) {
    audio.dataset.src = c.audio;
    audio.preload = 'auto'; // stream on demand, no upfront download
    audio.src = c.audio;
  }
  preloadNextAudio(stop);
  $('stop-sheet').classList.remove('hidden');
  if (autoplay && hasAudio) audio.play().catch(() => { /* autoplay policy: user taps play */ });
  map?.easeTo({ center: stop.coordinates, zoom: Math.max(map.getZoom(), 16.5) });
}
function closeStop() {
  $('stop-sheet').classList.add('hidden');
  $('stop-audio').pause();
  activeStop = null;
  refreshMarkers();
}
function stepStop(delta) {
  const sorted = [...tour.stops].sort((a, b) => a.order - b.order);
  const i = activeStop ? sorted.findIndex((s) => s.id === activeStop.id) : -1;
  const next = sorted[Math.min(Math.max(i + delta, 0), sorted.length - 1)];
  if (next) openStop(next);
}
$('stop-close').addEventListener('click', closeStop);
$('stop-prev').addEventListener('click', () => stepStop(-1));
$('stop-next').addEventListener('click', () => stepStop(1));

// ---------- Markers ----------
function refreshMarkers() {
  for (const stop of tour.stops) {
    const el = markers.get(stop.id)?.getElement();
    if (!el) continue;
    el.classList.toggle('visited', visited.has(stop.id));
    el.classList.toggle('active', activeStop?.id === stop.id);
    el.classList.toggle('locked', isLocked(stop));
  }
}

// ---------- Geofencing ----------
let insideStopId = null; // hysteresis: must exit before re-trigger
function onPosition(lngLat, accuracyM) {
  currentPos = lngLat;
  $('directions-btn').classList.remove('hidden');
  if (!userMarker) {
    const el = document.createElement('div');
    el.className = 'user-dot';
    userMarker = new maplibregl.Marker({ element: el }).setLngLat(lngLat).addTo(map);
  } else userMarker.setLngLat(lngLat);

  const gps = $('gps-status');
  gps.classList.remove('hidden');
  gps.textContent = mockPos
    ? 'Mock GPS'
    : `GPS ±${accuracyM ? Math.round(accuracyM) : '?'} m`;

  let nearest = null, nearestD = Infinity;
  for (const stop of tour.stops) {
    const d = distanceM(lngLat, stop.coordinates);
    if (d < nearestD) { nearestD = d; nearest = stop; }
  }
  if (insideStopId) {
    const s = tour.stops.find((x) => x.id === insideStopId);
    if (distanceM(lngLat, s.coordinates) > s.trigger_radius_m * 1.6) insideStopId = null;
  }
  if (nearest && nearestD <= nearest.trigger_radius_m && insideStopId !== nearest.id) {
    insideStopId = nearest.id;
    if (!visited.has(nearest.id)) openStop(nearest, { autoplay: true });
    else if (!activeStop) openStop(nearest);
  }
}

function startGeolocation() {
  if (mockPos) return;
  if (!('geolocation' in navigator)) {
    $('gps-status').textContent = 'GPS unavailable — tap a stop';
    $('gps-status').classList.remove('hidden');
    return;
  }
  navigator.geolocation.watchPosition(
    (p) => onPosition([p.coords.longitude, p.coords.latitude], p.coords.accuracy),
    () => {
      $('gps-status').textContent = 'GPS blocked — tap a stop to listen';
      $('gps-status').classList.remove('hidden');
    },
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 }
  );
}

// Stream audio on demand; quietly background-cache only the NEXT stop
// (runtime CacheFirst keeps played files available offline).
function preloadNextAudio(stop) {
  if (!navigator.onLine || lang !== 'en') return;
  const sorted = [...tour.stops].sort((a, b) => a.order - b.order);
  const next = sorted[sorted.findIndex((x) => x.id === stop.id) + 1];
  if (next) fetch(next.content.en.audio).catch(() => {});
}

// ---------- Live directions (OSRM foot router) ----------
function nextStopTarget() {
  const sorted = [...tour.stops].sort((a, b) => a.order - b.order);
  return sorted.find((x) => !visited.has(x.id)) ||
    sorted[Math.min((activeStop?.order || 0), sorted.length - 1)];
}
async function showDirections() {
  const info = $('directions-info');
  const target = nextStopTarget();
  const from = currentPos || mockPos;
  info.classList.remove('hidden');
  if (!from) { info.textContent = 'Waiting for GPS…'; return; }
  if (!navigator.onLine) {
    info.textContent = `Offline — follow the dashed route to ${target.content[lang]?.title || target.content.en.title}`;
    return;
  }
  info.textContent = 'Routing…';
  try {
    const url = `https://routing.openstreetmap.de/routed-foot/route/v1/foot/` +
      `${from[0]},${from[1]};${target.coordinates[0]},${target.coordinates[1]}` +
      `?overview=full&geometries=geojson`;
    const res = await fetch(url);
    const data = await res.json();
    if (data.code !== 'Ok' || !data.routes?.length) throw new Error(data.code || 'no route');
    const r = data.routes[0];
    directionsGeoJSON = { type: 'Feature', geometry: r.geometry, properties: {} };
    addOverlays();
    const mins = Math.max(1, Math.round(r.duration / 60));
    const dist = r.distance >= 1000 ? `${(r.distance / 1000).toFixed(1)} km` : `${Math.round(r.distance)} m`;
    info.textContent = `→ ${target.content[lang]?.title || target.content.en.title} · ${dist} · ${mins} min walk`;
    const coords = r.geometry.coordinates;
    const bounds = coords.reduce((b, c) => b.extend(c),
      new maplibregl.LngLatBounds(coords[0], coords[0]));
    map.fitBounds(bounds, { padding: 60, maxZoom: 17 });
  } catch {
    info.textContent = 'Directions unavailable — follow the dashed route';
  }
}
$('directions-btn').addEventListener('click', showDirections);
$('stop-directions').addEventListener('click', () => { closeStop(); showDirections(); });

// ---------- Mock-GPS dev harness ----------
function initDevHarness() {
  if (!DEV) return;
  $('dev-overlay').classList.remove('hidden');
  mockPos = routeCoords[0];
  const slider = $('dev-slider');
  let playing = false, timer = null;
  const apply = () => {
    const t = slider.value / 1000;
    const { lngLat, atM, totalM } = pointAlongLine(routeCoords, t);
    mockPos = lngLat;
    $('dev-readout').textContent =
      `${lngLat[1].toFixed(6)}, ${lngLat[0].toFixed(6)} · ${Math.round(atM)}/${Math.round(totalM)} m`;
    onPosition(lngLat, 5);
  };
  slider.addEventListener('input', apply);
  $('dev-play').addEventListener('click', () => {
    playing = !playing;
    $('dev-play').textContent = playing ? '⏸ Pause' : '▶ Walk';
    if (playing) {
      timer = setInterval(() => {
        slider.value = Math.min(1000, +slider.value + 1); // ~4.7 m/s dev pace at 4.65 km route
        apply();
        if (+slider.value >= 1000) $('dev-play').click();
      }, 1000);
    } else clearInterval(timer);
  });
  $('dev-reset').addEventListener('click', () => { slider.value = 0; apply(); });
  map.on('click', (e) => {
    mockPos = [e.lngLat.lng, e.lngLat.lat];
    $('dev-readout').textContent = `${e.lngLat.lat.toFixed(6)}, ${e.lngLat.lng.toFixed(6)} · manual`;
    onPosition(mockPos, 5);
  });
  apply();
}


// Route + directions overlays; re-added after any basemap style swap.
function addOverlays() {
  if (!map || !map.isStyleLoaded()) return;
  if (!map.getSource('route')) {
    map.addSource('route', { type: 'geojson', data: 'data/route.geojson' });
    map.addLayer({
      id: 'route-line', type: 'line', source: 'route',
      filter: ['==', ['get', 'featureType'], 'route'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#B85C38', 'line-width': 4, 'line-opacity': 0.9, 'line-dasharray': [1.5, 1.2] },
    });
  }
  if (directionsGeoJSON) {
    if (map.getSource('directions')) map.getSource('directions').setData(directionsGeoJSON);
    else {
      map.addSource('directions', { type: 'geojson', data: directionsGeoJSON });
      map.addLayer({
        id: 'directions-line', type: 'line', source: 'directions',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#3A5A40', 'line-width': 6, 'line-opacity': 0.95 },
      });
    }
  }
}
function fallbackToOfflineBasemap() {
  if (!onlineBasemap || !offlineStyle) return;
  onlineBasemap = false;
  map.setMaxBounds([
    [tour.map.bounds[0], tour.map.bounds[1]],
    [tour.map.bounds[2], tour.map.bounds[3]],
  ]);
  map.setStyle(offlineStyle);
  map.once('style.load', addOverlays);
  $('offline-banner').textContent = 'Offline map — cached tour';
  $('offline-banner').classList.remove('hidden');
}

// ---------- Init ----------
async function init() {
  updateOnlineBanner();
  $('unlock-redeem').addEventListener('click', () => {
    const code = $('unlock-code').value.trim();
    if (code) redeemCode(code);
  });
  // Magic link: ?unlock=CODE (payment success redirect). Strip from URL.
  const params = new URLSearchParams(location.search);
  if (params.has('unlock')) {
    const code = params.get('unlock');
    params.delete('unlock');
    history.replaceState(null, '', location.pathname + (params.toString() ? '?' + params : ''));
    if (code && !unlocked) redeemCode(code);
  }
  const [tourRes, routeRes] = await Promise.all([
    fetch('data/tour.json'),
    fetch('data/route.geojson'),
  ]);
  tour = await tourRes.json();
  const route = await routeRes.json();
  routeCoords = route.features.find((f) => f.properties.featureType === 'route').geometry.coordinates;
  lang = store.lang && tour.languages[store.lang] ? store.lang : tour.defaultLanguage;

  // Language selector
  const sel = $('lang-selector');
  for (const [code, meta] of Object.entries(tour.languages)) {
    const b = document.createElement('button');
    b.textContent = meta.label;
    b.dataset.lang = code;
    b.className = 'px-4 py-2.5 rounded-full border font-medium min-h-[44px] transition ' +
      (code === lang ? 'bg-ink text-paper border-ink' : 'border-niebla bg-white/60');
    b.addEventListener('click', () => {
      lang = code;
      store.lang = code;
      for (const x of sel.children)
        x.className = 'px-4 py-2.5 rounded-full border font-medium min-h-[44px] transition ' +
          (x.dataset.lang === lang ? 'bg-ink text-paper border-ink' : 'border-niebla bg-white/60');
      if (activeStop) openStop(activeStop);
    });
    sel.appendChild(b);
  }
  if (visited.size) $('reset-progress-btn').classList.remove('hidden');
  $('reset-progress-btn').addEventListener('click', () => {
    visited = new Set();
    store.visited = visited;
    refreshMarkers();
    $('reset-progress-btn').classList.add('hidden');
  });

  const protocol = new Protocol();
  maplibregl.addProtocol('pmtiles', protocol.tile);

  // Offline fallback archive: populate runtime cache in background so the
  // SW can slice Range requests offline. Non-blocking (online-first).
  if ('caches' in window) {
    caches.open('osj-map-v1').then(async (cache) => {
      const url = new URL(tour.map.pmtilesUrl, location.href).href;
      if (!(await cache.match(url))) await cache.add(url);
    }).catch(() => {});
  }

  // Offline style: local PMTiles (Protomaps schema), absolute URL for any base.
  offlineStyle = await (await fetch(tour.map.styleUrl)).json();
  offlineStyle.sources.protomaps.url =
    'pmtiles://' + new URL(tour.map.pmtilesUrl, location.href).href;

  // Online style: OpenFreeMap vector tiles (OpenMapTiles schema), palette
  // recolor of Positron, bundled as style-online.json. No API key.
  let onlineStyle = null;
  try { onlineStyle = await (await fetch('map/style-online.json')).json(); } catch {}
  onlineBasemap = !!(onlineStyle && navigator.onLine);

  map = new maplibregl.Map({
    container: 'map',
    style: onlineBasemap ? onlineStyle : offlineStyle,
    center: tour.map.initialCenter,
    zoom: tour.map.initialZoom,
    // Online: wander freely. Offline fallback is bounded to the archive.
    ...(onlineBasemap ? {} : { maxBounds: [
      [tour.map.bounds[0], tour.map.bounds[1]],
      [tour.map.bounds[2], tour.map.bounds[3]],
    ] }),
    attributionControl: { compact: true },
  });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

  // Fall back to PMTiles if the online source keeps failing.
  map.on('error', (e) => {
    if (!onlineBasemap) return;
    // Only vector-source failures count (glyph/sprite hiccups must not
    // trigger a basemap swap).
    if (e?.sourceId === 'openmaptiles') {
      if (++tileErrors >= 3) fallbackToOfflineBasemap();
    }
  });
  addEventListener('offline', () => { /* keep online tiles from cache; banner shows */ });

  map.on('load', () => {
    addOverlays();
    for (const stop of tour.stops) {
      const el = document.createElement('button');
      el.className = 'stop-marker';
      el.textContent = stop.order;
      el.setAttribute('aria-label', contentFor(stop).title);
      el.addEventListener('click', (e) => { e.stopPropagation(); openStop(stop); });
      markers.set(stop.id, new maplibregl.Marker({ element: el }).setLngLat(stop.coordinates).addTo(map));
    }
    refreshMarkers();
    initDevHarness();
    if (DEV) $('directions-btn').classList.remove('hidden');
  });

  $('start-tour-btn').addEventListener('click', () => {
    unlockAudio();
    $('start-overlay').classList.add('hidden');
    startGeolocation();
    if (DEV && mockPos) onPosition(mockPos, 5);
  });

  reportCacheSize();
}

init().catch((err) => {
  $('start-cache-note').textContent = 'Failed to load tour data — check connection and reload.';
  console.error(err);
});
