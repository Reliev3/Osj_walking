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
import { FREE_STOPS, PRICE_LABEL, PAYMENT_LINK_URL, VERIFY_ENDPOINT, paymentUrl } from './config.js';
import { track } from './analytics.js';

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
async function redeemCode(code, statusEl) {
  const status = statusEl || $('unlock-status');
  if (status) status.textContent = 'Checking…';
  try {
    const res = await fetch(VERIFY_ENDPOINT, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.ok) {
      unlocked = true;
      track('unlock_success');
      localStorage.setItem('osj-unlocked', '1');
      refreshMarkers(); renderOverlay(); updateImHere();
      if (status) status.textContent = 'Full tour unlocked';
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
let tourStarted = false; // geofence triggers only after Start (not behind landing)
// Live-location UX state
let followMe = true, displayedPos = null, lastAccuracyM = null, lastHeading = null;
let posAnim = null; // {from, to, start} rAF glide between GPS fixes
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
// Geofence-as-trigger, no double lock: arrival autoplays + celebrates,
// but unlocked content is always manually playable anywhere. The
// "I'm here" override covers GPS drift near (≤100 m) a stop.
let toastTimer = null;
function showArrivalToast(stop) {
  const toast = $('arrival-toast');
  toast.textContent = `You've arrived — ${contentFor(stop).title}`;
  toast.classList.remove('hidden','toast-in'); void toast.offsetWidth; toast.classList.add('toast-in');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.add('hidden'), 3500);
  try { navigator.vibrate?.(200); } catch { /* unsupported */ }
}
function imHereCandidate() {
  if (!tour || !currentPos || !unlocked || !tourStarted) return null;
  let best = null, bestD = Infinity;
  for (const stop of tour.stops) {
    const d = distanceM(currentPos, stop.coordinates);
    if (d < bestD) { bestD = d; best = stop; }
  }
  return best && bestD <= 100 && bestD > best.trigger_radius_m ? best : null;
}
function updateImHere() {
  const candidate = imHereCandidate();
  const hud = $('im-here-hud');
  hud.classList.toggle('hidden', !candidate || !!activeStop);
  if (candidate) hud.title = contentFor(candidate).title;
  const sheetBtn = $('im-here-btn');
  const showSheet = !!(candidate && activeStop && candidate.id === activeStop.id);
  sheetBtn.classList.toggle('hidden', !showSheet);
}
function imHerePlay() {
  const stop = (activeStop && imHereCandidate()?.id === activeStop.id)
    ? activeStop : imHereCandidate();
  if (!stop) return;
  insideStopId = stop.id; // don't re-trigger on the next fix
  showArrivalToast(stop);
  openStop(stop, { autoplay: true }); // marks visited
  updateImHere();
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
      buy.href = paymentUrl(); buy.textContent = 'Unlock full tour'; buy.onclick = () => track('buy_click', { from: 'paywall' });
      buy.classList.remove('opacity-50', 'pointer-events-none');
    } else {
      buy.removeAttribute('href'); buy.textContent = 'Unlock full tour';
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
  audio.classList.toggle('hidden', !hasAudio); $('player').classList.toggle('hidden', !hasAudio); $('player').classList.toggle('flex', hasAudio);
  const coming = $('audio-coming');
  coming.classList.toggle('hidden', hasAudio || locked);
  if (!hasAudio) coming.textContent = `Narration in ${tour.languages[lang].label} is in production. Full transcript below.`;
  audio.onerror = () => { if (hasAudio) $('audio-error').classList.remove('hidden'); };
  if (hasAudio && audio.dataset.src !== c.audio) {
    audio.dataset.src = c.audio;
    audio.preload = 'auto'; // stream on demand, no upfront download
    audio.src = c.audio;
  }
  preloadNextAudio(stop);
  const sheet=$('stop-sheet'); sheet.classList.remove('hidden','sheet-in'); void sheet.offsetWidth; sheet.classList.add('sheet-in');
  $('stop-sheet').scrollTop = 0; // hero first, scroll for content
  document.body.classList.add('sheet-open'); // hide HUD behind sheet
  if (autoplay && hasAudio) audio.play().catch(() => { /* autoplay policy: user taps play */ });
  updateImHere();
  map?.easeTo({ center: stop.coordinates, zoom: Math.max(map.getZoom(), 16.5) });
}
function closeStop() {
  $('stop-sheet').classList.add('hidden');
  document.body.classList.remove('sheet-open'); // restore HUD
  $('stop-audio').pause();
  activeStop = null;
  refreshMarkers();
  updateImHere();
}
function stepStop(delta) {
  const sorted = [...tour.stops].sort((a, b) => a.order - b.order);
  const i = activeStop ? sorted.findIndex((s) => s.id === activeStop.id) : -1;
  const next = sorted[Math.min(Math.max(i + delta, 0), sorted.length - 1)];
  if (next) openStop(next);
}
$('im-here-btn').addEventListener('click', imHerePlay);
$('im-here-hud').addEventListener('click', imHerePlay);
$('stop-close').addEventListener('click', closeStop);
$('stop-prev').addEventListener('click', () => stepStop(-1));
$('stop-next').addEventListener('click', () => stepStop(1));

// ---------- Markers ----------
function refreshMarkers() {
  updateGeofenceData();
  for (const stop of tour.stops) {
    const el = markers.get(stop.id)?.getElement();
    if (!el) continue;
    el.classList.toggle('visited', visited.has(stop.id));
    el.classList.toggle('active', activeStop?.id === stop.id);
    el.classList.toggle('locked', isLocked(stop));
  }
  renderOverlay(); // keep landing list checkmarks/locks in sync
}


// ---------- Live location: circles, follow-me, smooth dot ----------
// GeoJSON polygon approximating a circle of radiusM around [lng,lat].
function circlePolygon(center, radiusM, steps = 64) {
  const coords = [];
  const latRad = (center[1] * Math.PI) / 180;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * 2 * Math.PI;
    const dLat = (radiusM * Math.cos(a)) / 111320;
    const dLng = (radiusM * Math.sin(a)) / (111320 * Math.cos(latRad));
    coords.push([center[0] + dLng, center[1] + dLat]);
  }
  return { type: 'Polygon', coordinates: [coords] };
}
function accuracyGeoJSON() {
  if (!displayedPos || !lastAccuracyM) return { type: 'FeatureCollection', features: [] };
  return { type: 'Feature', properties: {},
    geometry: circlePolygon(displayedPos, Math.max(lastAccuracyM, 4)) };
}
function geofenceGeoJSON() {
  if (!tour) return { type: 'FeatureCollection', features: [] };
  return { type: 'FeatureCollection', features: tour.stops.map((stop) => ({
    type: 'Feature',
    properties: { state: isLocked(stop) ? 'locked' : visited.has(stop.id) ? 'visited' : 'pending' },
    geometry: circlePolygon(stop.coordinates, stop.trigger_radius_m),
  })) };
}
function updateGeofenceData() {
  if (!map) return;
  if (map.isStyleLoaded() && map.getSource('geofences'))
    map.getSource('geofences').setData(geofenceGeoJSON());
  else map.once('idle', updateGeofenceData); // style still loading/swapping
}
function updateAccuracyData() {
  if (!map) return;
  if (map.isStyleLoaded() && map.getSource('accuracy'))
    map.getSource('accuracy').setData(accuracyGeoJSON());
  else map.once('idle', updateAccuracyData);
}
function setFollow(on, { recenter = false } = {}) {
  followMe = on;
  const btn = $('follow-btn');
  btn.classList.toggle('off', !on);
  btn.setAttribute('aria-pressed', String(on));
  if (on && recenter && currentPos && map)
    map.easeTo({ center: currentPos, duration: 700 });
}
$('follow-btn').addEventListener('click', () => setFollow(!followMe, { recenter: true }));

// Glide the dot (and accuracy circle) between fixes instead of jumping.
function glideTo(target) {
  if (!displayedPos) {
    displayedPos = target;
    userMarker?.setLngLat(target);
    updateAccuracyData();
    return;
  }
  const from = displayedPos;
  const start = performance.now();
  const DURATION = 800;
  if (posAnim) cancelAnimationFrame(posAnim);
  const step = (now) => {
    const t = Math.min(1, (now - start) / DURATION);
    const e = 1 - (1 - t) ** 3; // ease-out cubic
    displayedPos = [from[0] + (target[0] - from[0]) * e,
                    from[1] + (target[1] - from[1]) * e];
    userMarker?.setLngLat(displayedPos);
    updateAccuracyData();
    posAnim = t < 1 ? requestAnimationFrame(step) : null;
  };
  posAnim = requestAnimationFrame(step);
}
function bearingDeg(a, b) {
  const toRad = (d) => (d * Math.PI) / 180;
  const y = Math.sin(toRad(b[0] - a[0])) * Math.cos(toRad(b[1]));
  const x = Math.cos(toRad(a[1])) * Math.sin(toRad(b[1])) -
    Math.sin(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.cos(toRad(b[0] - a[0]));
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}

// ---------- Geofencing ----------
let insideStopId = null; // hysteresis: must exit before re-trigger
function onPosition(lngLat, accuracyM, heading = null) {
  currentPos = lngLat;
  if (accuracyM) lastAccuracyM = accuracyM;
  if (heading != null && Number.isFinite(heading)) lastHeading = heading;
  $('directions-btn').classList.remove('hidden');
  if (!userMarker) {
    const el = document.createElement('div');
    el.className = 'user-marker';
    el.innerHTML = '<div class="user-heading"></div><div class="user-dot"></div>';
    userMarker = new maplibregl.Marker({ element: el }).setLngLat(lngLat).addTo(map);
  }
  glideTo(lngLat);
  const cone = userMarker.getElement().querySelector('.user-heading');
  if (cone) {
    cone.classList.toggle('on', lastHeading != null);
    if (lastHeading != null) cone.style.transform = `rotate(${lastHeading}deg)`;
  }
  // Follow-me: keep user centered (not while reading a stop sheet).
  if (followMe && !activeStop && map)
    map.easeTo({ center: lngLat, duration: 800 });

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
  if (tourStarted && nearest && nearestD <= nearest.trigger_radius_m && insideStopId !== nearest.id) {
    insideStopId = nearest.id;
    if (!isLocked(nearest)) showArrivalToast(nearest); // toast + vibrate
    if (!visited.has(nearest.id)) openStop(nearest, { autoplay: true });
    else if (!activeStop) openStop(nearest);
  }
  updateImHere();
}

function startGeolocation() {
  if (mockPos) return;
  if (!('geolocation' in navigator)) {
    $('gps-status').textContent = 'GPS unavailable — tap a stop';
    $('gps-status').classList.remove('hidden');
    return;
  }
  navigator.geolocation.watchPosition(
    (p) => onPosition([p.coords.longitude, p.coords.latitude], p.coords.accuracy,
      p.coords.heading != null && p.coords.heading >= 0 ? p.coords.heading : null),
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
  if (!navigator.onLine || lang !== 'en' || isLocked(stop)) return;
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
  // Far from the tour: a walking route/time is absurd (e.g. 248 min) —
  // just say how far away they are and where to head.
  const straightM = distanceM(from, target.coordinates);
  if (straightM > 3000) {
    info.textContent = `You're ${(straightM / 1000).toFixed(1)} km from the tour start — head to ${target.content[lang]?.title || target.content.en.title} to start`;
    return;
  }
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
    info.textContent = r.distance > 3000
      ? `You're ${dist} from the tour start — head to ${target.content[lang]?.title || target.content.en.title} to start`
      : `→ ${target.content[lang]?.title || target.content.en.title} · ${dist} · ${mins} min walk`;
    const coords = r.geometry.coordinates;
    const bounds = coords.reduce((b, c) => b.extend(c),
      new maplibregl.LngLatBounds(coords[0], coords[0]));
    setFollow(false);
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
    const prev = mockPos;
    mockPos = lngLat;
    $('dev-readout').textContent =
      `${lngLat[1].toFixed(6)}, ${lngLat[0].toFixed(6)} · ${Math.round(atM)}/${Math.round(totalM)} m`;
    onPosition(lngLat, 12, prev && distanceM(prev, lngLat) > 0.5 ? bearingDeg(prev, lngLat) : null);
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
    const prev = mockPos;
    mockPos = [e.lngLat.lng, e.lngLat.lat];
    $('dev-readout').textContent = `${e.lngLat.lat.toFixed(6)}, ${e.lngLat.lng.toFixed(6)} · manual`;
    onPosition(mockPos, 12, prev ? bearingDeg(prev, mockPos) : null);
  });
  apply();
}


// Route + directions overlays; re-added after any basemap style swap.
function addOverlays() {
  if (!map || !map.isStyleLoaded()) return;
  // Stop trigger-radius (geofence) circles: ceiba pending, faded visited,
  // grey locked. Re-added after style swaps like every overlay here.
  if (!map.getSource('geofences')) {
    map.addSource('geofences', { type: 'geojson', data: geofenceGeoJSON() });
    map.addLayer({
      id: 'geofence-fill', type: 'fill', source: 'geofences',
      paint: {
        'fill-color': ['match', ['get', 'state'], 'locked', '#8A8578', '#3A5A40'],
        'fill-opacity': ['match', ['get', 'state'], 'pending', 0.16, 'visited', 0.07, 0.10],
      },
    });
    map.addLayer({
      id: 'geofence-line', type: 'line', source: 'geofences',
      paint: {
        'line-color': ['match', ['get', 'state'], 'locked', '#8A8578', '#3A5A40'],
        'line-opacity': ['match', ['get', 'state'], 'pending', 0.85, 'visited', 0.4, 0.6],
        'line-width': 1.8, 'line-dasharray': [2, 1.4],
      },
    });
  } else updateGeofenceData();
  // GPS accuracy circle around the user dot.
  if (!map.getSource('accuracy')) {
    map.addSource('accuracy', { type: 'geojson', data: accuracyGeoJSON() });
    map.addLayer({
      id: 'accuracy-fill', type: 'fill', source: 'accuracy',
      paint: { 'fill-color': '#B85C38', 'fill-opacity': 0.14 },
    });
    map.addLayer({
      id: 'accuracy-line', type: 'line', source: 'accuracy',
      paint: { 'line-color': '#B85C38', 'line-opacity': 0.55, 'line-width': 1.4 },
    });
  } else updateAccuracyData();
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

// ---------- Landing overlay (sells before purchase) ----------
function renderOverlay() {
  if (!tour) return;
  const price = $('overlay-price');
  if (price) price.textContent = unlocked ? '✓ Full tour unlocked' : `Unlock the full tour — ${PRICE_LABEL}`;
  const buy = $('overlay-buy');
  if (buy) {
    if (PAYMENT_LINK_URL && !unlocked) {
      buy.href = paymentUrl(); buy.onclick = () => track('buy_click', { from: 'overlay' });
      buy.textContent = `Unlock full tour — ${PRICE_LABEL}`;
      buy.classList.remove('hidden'); buy.classList.add('inline-block');
    } else { buy.classList.add('hidden'); buy.classList.remove('inline-block'); }
  }
  const unlockBox = $('overlay-unlock');
  if (unlockBox) unlockBox.classList.toggle('hidden', unlocked);
  const btn = $('start-tour-btn');
  if (btn) btn.textContent = unlocked ? 'Start Walking Tour' : 'Preview the Route';
  const list = $('overlay-stops');
  if (list) {
    list.innerHTML = '';
    for (const stop of [...tour.stops].sort((a, b) => a.order - b.order)) {
      const c = contentFor(stop);
      const li = document.createElement('li');
      li.className = 'flex gap-3 items-center bg-white/60 border border-niebla rounded-xl p-2';
      const img = document.createElement('img');
      img.src = stop.illustration; img.alt = c.title;
      img.className = 'w-16 h-12 object-cover rounded-lg shrink-0';
      const div = document.createElement('div');
      const t = document.createElement('p');
      t.className = 'font-semibold text-sm leading-tight';
      t.textContent = `${stop.order}. ${c.title}${visited.has(stop.id) && !isLocked(stop) ? ' ✓' : ''}`; if(isLocked(stop)){const l=document.createElement('span');l.className='ml-2 text-[10px] uppercase tracking-wider text-neutral-500 font-bold';l.textContent='Locked';t.appendChild(l);}
      if (visited.has(stop.id) && !isLocked(stop)) li.classList.add('opacity-75');
      const sub = document.createElement('p');
      sub.className = 'font-serif italic text-xs text-neutral-600';
      sub.textContent = c.subtitle || '';
      div.append(t, sub); li.append(img, div); list.appendChild(li);
    }
  }
}

// ---------- Init ----------
async function init() {
  track('app_view', { unlocked });
  updateOnlineBanner();
  $('unlock-redeem').addEventListener('click', () => {
    const code = $('unlock-code').value.trim();
    if (code) redeemCode(code);
  });
  const speeds=[1,1.25,1.5,0.75]; let speedIdx=0;
  $('speed-btn').addEventListener('click',()=>{speedIdx=(speedIdx+1)%speeds.length;const r=speeds[speedIdx];$('stop-audio').playbackRate=r;$('speed-btn').textContent=r+'×';});
  $('overlay-redeem').addEventListener('click', () => {
    const code = $('overlay-code').value.trim();
    if (code) redeemCode(code, $('overlay-unlock-status'));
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
  // Campaign: English only (other languages have no narration yet).
  // Data for ES/FR/DE/PT stays in tour.json; flip this to restore selector.
  const ENGLISH_ONLY = true;
  lang = ENGLISH_ONLY ? 'en'
    : (store.lang && tour.languages[store.lang] ? store.lang : tour.defaultLanguage);
  if (ENGLISH_ONLY) store.lang = 'en';
  renderOverlay();

  // Language selector (hidden while ENGLISH_ONLY)
  const sel = $('lang-selector');
  if (ENGLISH_ONLY) sel.classList.add('hidden');
  for (const [code, meta] of Object.entries(tour.languages)) {
    if (ENGLISH_ONLY && code !== 'en') continue;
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
      renderOverlay();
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
  // Manual pan/zoom takes over from follow-me (programmatic easeTo has
  // no originalEvent, so it never disables follow).
  for (const ev of ['dragstart', 'zoomstart', 'rotatestart', 'pitchstart'])
    map.on(ev, (e) => { if (e.originalEvent && followMe) setFollow(false); });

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
    tourStarted = true;
    unlockAudio();
    $('start-overlay').classList.add('hidden');
    startGeolocation();
    if (DEV && mockPos) onPosition(mockPos, 12);
  });

  reportCacheSize();
}

init().catch((err) => {
  $('start-cache-note').textContent = 'Failed to load tour data — check connection and reload.';
  console.error(err);
});
