// Paywall configuration — Stripe Payment Link (Managed Payments, $5.99,
// Cartomapa account, wired 2026-12-31). Success redirect in Stripe must be
// https://cartomapa.com/app?unlock=OSJ1.<signed-token> (token issued by
// owner; verified server-side in netlify/functions/verify-unlock.cjs via
// env UNLOCK_SECRET / UNLOCK_CODES). No valid codes in client bundle.
// Full lock-in (owner decision 2026-12-31): no free stops.
export const FREE_STOPS = 0;
export const PRICE_LABEL = '$5.99 + tax';
export const PAYMENT_LINK_URL = 'https://buy.stripe.com/bJe8wHezI1eg7vc4ZJ5J600';
export const VERIFY_ENDPOINT = '/.netlify/functions/verify-unlock';
// Analytics placeholders — no accounts yet. Fill to enable:
// Umami/Plausible: set domain + script src in index.html/app.html (commented).
export const ANALYTICS = { umamiWebsiteId: '', plausibleDomain: '', metaPixelId: '' };
// Preserve campaign attribution through Stripe: UTMs -> client_reference_id
// (Stripe allows letters/digits/-/_ , max 200 chars).
export function paymentUrl() {
  try {
    const p = new URLSearchParams(location.search);
    const parts = ['utm_source','utm_medium','utm_campaign','utm_content']
      .map((k) => p.get(k)).filter(Boolean);
    if (!parts.length) return PAYMENT_LINK_URL;
    const ref = parts.join('-').replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 200);
    return `${PAYMENT_LINK_URL}?client_reference_id=${encodeURIComponent(ref)}`;
  } catch { return PAYMENT_LINK_URL; }
}
