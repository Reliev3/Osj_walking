// Lightweight funnel events: localStorage ring buffer + console.
// No third-party account yet; when Umami/Plausible/Meta Pixel IDs are set
// in config.js, forward events there (placeholders below).
import { ANALYTICS } from './config.js';
export function track(event, data = {}) {
  const entry = { event, data, ts: Date.now(), path: location.pathname,
    utm: Object.fromEntries([...new URLSearchParams(location.search)]
      .filter(([k]) => k.startsWith('utm_'))) };
  try {
    const key = 'osj-funnel';
    const log = JSON.parse(localStorage.getItem(key) || '[]');
    log.push(entry);
    localStorage.setItem(key, JSON.stringify(log.slice(-100)));
  } catch { /* private mode */ }
  console.info('[funnel]', event, data);
  // Placeholders (no-op until IDs configured):
  if (ANALYTICS.umamiWebsiteId && window.umami) window.umami.track(event, data);
  if (ANALYTICS.plausibleDomain && window.plausible) window.plausible(event, { props: data });
  if (ANALYTICS.metaPixelId && window.fbq) {
    const map = { landing_view: 'PageView', buy_click: 'InitiateCheckout',
      unlock_success: 'Purchase', preview_click: 'ViewContent' };
    if (map[event]) window.fbq('track', map[event], data);
  }
}
