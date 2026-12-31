// Paywall configuration — processor-agnostic.
// Set PAYMENT_LINK_URL to a Stripe Payment Link / Paddle / Dodo / PayPal
// checkout URL when a processor is chosen. Empty = "Coming soon" state.
// Success redirect should return to the tour with ?unlock=CODE, or the
// buyer redeems a code manually. Codes are verified server-side only
// (netlify/functions/verify-unlock.cjs, env UNLOCK_CODES / UNLOCK_SECRET).
// Full lock-in (owner decision 2026-12-31): no free stops.
export const FREE_STOPS = 0;
export const PRICE_LABEL = '$5.99';
export const PAYMENT_LINK_URL = '';
export const VERIFY_ENDPOINT = '/.netlify/functions/verify-unlock';
