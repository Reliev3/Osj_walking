# Stripe + Meta Ads Setup — OSJ Walking Tour ($5.99)
2026-12-31. Owner steps vs Muse steps.

## Part 1 — Stripe (owner, ~20-30 min; identity/bank only you can enter)
1. stripe.com → Create account. Country: United States. Business location: Puerto Rico (state PR), San Juan address.
2. Business type: Individual / sole proprietor (no LLC needed to start). Industry: Travel / tours or Digital goods.
3. Identity verification: SSN, DOB, address. Payout bank: Banco Popular routing + account (checking).
4. Product catalog → Add product:
   - Name: Old San Juan Self-Guided Audio Tour
   - Description: 10-stop GPS-triggered audio walking tour of Old San Juan. 4.0 km, ~90 minutes, illustrations + transcripts in 5 languages (English narration).
   - Price: $5.99 one-time.
5. Payment Links → Create link for product:
   - Collect email (for receipt/unlock recovery). Apple Pay/Google Pay ON (default).
   - After payment: Redirect to https://osj-walking.netlify.app/app?unlock=CODE (Muse gives final code format; do not invent).
   - Confirmation page message: "You're in. Your tour is unlocking — keep this tab open."
6. Send Muse: the Payment Link URL (buy.stripe.com/...). Never send secret keys in chat; if API/webhook keys needed later, Secure Vault entry.
7. Test: Muse wires button, owner buys with own card $5.99, verify unlock + payout schedule, refund test if desired.

## Part 2 — Muse wiring — DONE 2026-12-31 (link bJe8wHezI1eg7vc4ZJ5J600 wired, UNLOCK_SECRET set, signed buyer token issued to owner; owner sets Stripe redirect; test purchase pending Stripe unpause)
- PAYMENT_LINK_URL in config, buy buttons landing + paywall live, Coming soon removed.
- Signed unlock token in redirect (HMAC, UNLOCK_SECRET env) so link can't be guessed/shared trivially; code redeem remains for QR partners.
- Webhook endpoint (Netlify Function) for checkout.session.completed → email unlock code backup. Needs Stripe webhook secret via Secure Vault.
- Analytics events: landing view, buy click, unlock success.

## Part 3 — Instagram/Facebook ad (Meta)
Prereqs owner: Meta Business account, ad account + payment method, IG account linked (currently @espaciopublico.pr linked; tour brand account TBD), Facebook Page.
Creative (Muse makes): 3 vertical Reels 15-25s from illustrations + narration hook + map trigger moment; 1 carousel 10 stops; captions EN + ES.
Targeting: geo-fence Piers 3/4 + OSJ + Condado hotels radius, age 25-64, interests cruise lines (Royal Caribbean, Carnival, Norwegian, Princess), placements IG Reels/Stories + FB Feed, schedule port days 7am-2pm AST.
Budget test: $10/day x 7 port days = $70. Objective: Sales/Traffic to landing. Kill if CAC > $4; scale winner.
Compliance: no "ship will wait" claims, price $5.99 clear, landing matches ad.

## Sequence
Stripe link ✓ → wiring deploy ✓ → owner sets redirect + test purchase → ad creative approval → $15 test launch (owner approves spend + ad account payment).

## Email unlock delivery (built Dec 31, 2026)
netlify/functions/stripe-webhook.cjs: verifies Stripe signature, mints per-buyer OSJ1 token, emails unlock link via Resend from tours@cartomapa.com, reply-to owner Gmail. Env: STRIPE_WEBHOOK_SECRET, RESEND_API_KEY, UNLOCK_SECRET (set), FROM_EMAIL, REPLY_TO.
Owner steps remaining:
1. Resend: add domain cartomapa.com, add shown DNS records at GoDaddy (DKIM TXT/CNAME, SPF MX+TXT on send subdomain), wait Verified. Create API key, give via secure entry -> Muse sets RESEND_API_KEY Netlify env.
2. Stripe Dashboard > Developers > Webhooks > Add endpoint: https://cartomapa.com/.netlify/functions/stripe-webhook , event checkout.session.completed only. Copy signing secret whsec_... via secure entry -> Muse sets STRIPE_WEBHOOK_SECRET Netlify env.
3. Env changes need redeploy to activate functions (batch, 15 credits).
4. Test purchase $5.99: redirect unlock + email arrives, link unlocks second browser.
