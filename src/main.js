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

const DEV = new URLSearchParams(location.search).has('dev');
const $ = (id) => document.getElementById(id);
const store = {
  get visited() { try { return new Set(JSON.parse(localStorage.getItem('osj-visited') || '[]')); } catch { return new Set(); } },
  set visited(s) { localStorage.setItem('osj-visited', JSON.stringify([...s])); },
  get lang() { return localStorage.getItem('osj-lang') || null; },
  set lang(v) { localStorage.setItem('osj-lang', v); },
};

let tour, routeCoords, map, lang, activeStop = null, userMarker = null, mockPos = null;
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
    if (count) setCacheStatus(`✓ Offline ready — ${(bytes / 1048576).toFixed(1)} MB cached`);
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
    onOfflineReady() { setCacheStatus('✓ Offline ready'); reportCacheSize(); },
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
  visited.add(stop.id);
  store.visited = visited;
  refreshMarkers();
  const c = contentFor(stop);
  $('stop-kicker').textContent = `Stop ${stop.order} / ${tour.stops.length}`;
  $('stop-title').textContent = c.title;
  $('stop-subtitle').textContent = c.subtitle || '';
  $('stop-transcript').textContent = c.transcript || '';
  const img = $('stop-img');
  img.onerror = () => img.classList.add('hidden');
  img.onload = () => img.classList.remove('hidden');
  img.src = stop.illustration;
  img.alt = c.title;
  const audio = $('stop-audio');
  $('audio-error').classList.add('hidden');
  audio.onerror = () => $('audio-error').classList.remove('hidden');
  if (audio.dataset.src !== c.audio) {
    audio.dataset.src = c.audio;
    audio.src = c.audio;
  }
  $('stop-sheet').classList.remove('hidden');
  if (autoplay) audio.play().catch(() => $('audio-error').classList.remove('hidden'));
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
  }
}

// ---------- Geofencing ----------
let insideStopId = null; // hysteresis: must exit before re-trigger
function onPosition(lngLat, accuracyM) {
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

// Prefetch selected-language audio into its versioned runtime cache.
async function prefetchAudio() {
  if (!navigator.onLine) return;
  for (const stop of tour.stops) {
    const url = contentFor(stop).audio;
    try { await fetch(url); } catch { /* missing MP3s are expected pre-production */ }
  }
  reportCacheSize();
}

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

// ---------- Init ----------
async function init() {
  updateOnlineBanner();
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

  // Populate the runtime map cache with the full PMTiles archive so the
  // service worker can slice Range requests from cache when offline.
  // (Range requests alone would only ever cache 206 partial responses.)
  if ('caches' in window) {
    caches.open('osj-map-v1').then(async (cache) => {
      const url = new URL(tour.map.pmtilesUrl, location.href).href;
      if (!(await cache.match(url))) await cache.add(url);
    }).catch(() => { /* online range reads still work */ });
  }

  // Rewrite PMTiles source to an absolute URL so it works under any base path
  // (Netlify root or GitHub Pages /Osj_walking/ subpath).
  const style = await (await fetch(tour.map.styleUrl)).json();
  style.sources.protomaps.url =
    'pmtiles://' + new URL(tour.map.pmtilesUrl, location.href).href;

  map = new maplibregl.Map({
    container: 'map',
    style,
    center: tour.map.initialCenter,
    zoom: tour.map.initialZoom,
    maxBounds: [
      [tour.map.bounds[0], tour.map.bounds[1]],
      [tour.map.bounds[2], tour.map.bounds[3]],
    ],
    attributionControl: { compact: true },
  });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

  map.on('load', () => {
    map.addSource('route', { type: 'geojson', data: 'data/route.geojson' });
    map.addLayer({
      id: 'route-line', type: 'line', source: 'route',
      filter: ['==', ['get', 'featureType'], 'route'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#B85C38', 'line-width': 4, 'line-opacity': 0.9, 'line-dasharray': [1.5, 1.2] },
    });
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
  });

  $('start-tour-btn').addEventListener('click', () => {
    unlockAudio();
    $('start-overlay').classList.add('hidden');
    startGeolocation();
    prefetchAudio();
    if (DEV && mockPos) onPosition(mockPos, 5);
  });

  reportCacheSize();
}

init().catch((err) => {
  $('start-cache-note').textContent = 'Failed to load tour data — check connection and reload.';
  console.error(err);
});
