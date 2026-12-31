# Meta Ads Campaign Plan — OSJ Walking Tour (Cartomapa)
Prepared 2026-12-31. Preparation only: no ad account access, no spend, no posting.
Owner approves budget, creative, and ad-account payment before launch.

## Offer
- Product: Old San Juan Self-Guided Audio Tour, $5.99, 10 stops, 3.6 km, ~90 min
- Landing: https://cartomapa.com (fallback https://osj-walking.netlify.app until DNS/SSL verified)
- App: /app on same domain

## Budget (corrected)
- **Total test: $15 = $5/day × 3 port days**
- Break-even: 3 sales = $17.97 gross (~$15.93 after Stripe Managed Payments fees) ≈ covers test
- Honest learning limits: $15 buys roughly 750–2,500 impressions / 15–75 clicks at typical travel CPM/CPC. That is **not** enough for Meta learning-phase exit (needs ~50 conversions/week), statistically valid creative A/B, or audience optimization. This test answers only: (1) does geo-fenced creative get clicks at <$2 CPC, (2) does anyone buy cold from an ad. Treat results as directional, not proof. Do not scale on 1 sale; do not kill the product on 0 sales if CPC is healthy — landing/offer may be the issue.

## Structure (single ad set)
- 1 Campaign: `OSJ_Tour_Traffic_PortDays_Dec2026`
  - Objective: **Traffic (landing page views)** — Sales objective needs pixel conversion volume we don't have; optimize for landing views, judge on purchases manually via Stripe.
  - 1 Ad set: `Geo_Piers_OSJ_3km`
    - Location: pin Piers 3/4 Old San Juan (18.4635,-66.1165 approx) + pin Plaza Colón, radius **3 km**, people **living in or recently in** + travelers if available; exclude residents-only refinement if it shrinks audience below ~20k.
    - Age 25–64, all genders, English + Spanish.
    - Interests (narrow, optional layer — drop if audience <20k): Royal Caribbean, Carnival Cruise Line, Norwegian Cruise Line, Princess Cruises, Cruise Critic, shore excursion / travel.
    - Placements: Instagram Reels, Instagram Stories, Facebook Reels, Facebook Feed. Exclude Audience Network.
  - Ads: launch **1 priority creative** (Reel 1 price hook). Add Reel 2 only if day-1 CTR >1% and CPC <$2 — at $5/day, splitting across 3 ads starves each.
    - Reel 1 `reel1-price-hook.mp4` — "$65 ship tour vs $5.99 phone tour" (priority)
    - Reel 2 `reel2-gps-arrival.mp4` — GPS arrival moment (reserve)
    - Reel 3 `reel3-garitas-adoquines.mp4` — story hook (reserve/organic)
    - Carousel `carousel/card1-5.png` — organic/retargeting later, not in $15 test.

## Schedule
- Port days only (check ship schedule; Dec–Jan peak, up to 8 ships/day). Run **7:00 a.m.–2:00 p.m. AST** (walk-off window). Pause non-port days.
- Frequency cap: none available at this level; monitor, audience is transient.

## Kill / scale rules
- Kill creative if after $5 spend: CPC > $2 **and** 0 add-to-cart/buy clicks.
- Kill test early if $15 spent, 0 purchases, CPC > $2 → channel/offer mismatch; pivot to QR placements.
- Success: **3+ sales** in test (break-even) → next test $10/day × 7 port days, add Reel 2, consider Sales objective once pixel has purchase events.
- 1–2 sales + CPC <$1: promising, repeat another 3 port days before scaling.
- 0 sales + CPC <$1 + landing views healthy: fix landing/price/trust before more ad spend.

## UTM scheme
`https://cartomapa.com/?utm_source=meta&utm_medium=cpc&utm_campaign=osj_tour_portdays&utm_content=reel1_price_hook`
Variants: `reel2_gps`, `reel3_garitas`, `carousel1`. Ad set in `utm_term=geo_piers_3km`.

## Pixel / events checklist (before launch)
- [ ] Meta Business account + ad account + payment method (owner)
- [ ] Facebook Page + Instagram account linked (tour brand TBD; @espaciopublico.pr currently linked)
- [ ] Meta Pixel installed on landing + /app; events: PageView, ViewContent (landing), InitiateCheckout (buy click), Purchase (Stripe redirect success / webhook)
- [ ] Domain verification cartomapa.com in Business Settings; Aggregated Events / Conversions API later once volume justifies
- [ ] Test events in Events Manager before spend
- [ ] Stripe Payment Link live + test purchase + unlock verified

## Compliance
- No claim ship will wait; all-aboard is passenger responsibility.
- Price $5.99 stated in creative and landing match; no fake discounts ("$65 ship tour" is typical ship city-tour price — keep wording "ship tours ~$65").
- No before/after, no personal-attribute targeting language ("Are you a cruise passenger?" → avoid; use "In port in San Juan today?").
- Music: narration is ours; no licensed music in Reels.
- Landing must load fast on roaming data; buy button must work before ad approval.

## Tracking spec
### UTMs (final scheme, supersedes earlier)
Base: `https://cartomapa.com/`
- Reel 1: `?utm_source=meta&utm_medium=cpc&utm_campaign=osj_launch&utm_content=reel1`
- Reel 2: `?utm_source=meta&utm_medium=cpc&utm_campaign=osj_launch&utm_content=reel2`
- Reel 3: `?utm_source=meta&utm_medium=cpc&utm_campaign=osj_launch&utm_content=reel3`
- Carousel: `utm_content=carousel`
- QR per location: `?utm_source=qr-{cafe-name}&utm_medium=qr&utm_campaign=osj_launch&utm_content=table-tent` (e.g. qr-cafe-colon, qr-hotel-sheraton-osj; lowercase, hyphens, no spaces). Each location also gets its own unlock/revenue-share code so sales attribute even if UTM is lost.

### Link clicks vs landing page views
Expect Meta "link clicks" > landing page views by 20–50%: accidental taps, slow roaming load abandonment, in-app browser drops, ad-blockers, redirect loss. Judge creative on CTR/CPC, judge landing on landing-view→buy-click rate. If gap >60%, fix landing speed/weight before more spend. Always compare same time window and timezone (AST).

### Analytics recommendation
- **Umami self-host** (free, privacy-friendly, no cookie banner) if a small VPS/Netlify-adjacent host is acceptable; or **Plausible** (paid after trial, simplest, privacy-friendly, ~$9/mo starter — defer until revenue).
- Netlify Analytics is paid add-on and server-side pageviews only (no UTM funnel depth) — skip for test.
- For $15 test: Umami/Plausible trial + Stripe dashboard + UTM log in spreadsheet is enough. No Google Analytics needed.

### Meta Pixel events
- `PageView` — landing + /app load
- `ViewContent` — landing hero/stop grid viewed (content_ids: osj_tour, value 5.99, currency USD)
- `InitiateCheckout` — buy button click (before Stripe redirect)
- `Purchase` — fired on Stripe success redirect page (`/app?unlock=...` landing with paid flag) value 5.99 USD; dedupe with event_id = Stripe session id if available. Note: redirect-based Purchase undercounts (tab closed before redirect) — Stripe dashboard is source of truth for sales; Pixel Purchase is for optimization signal only.
- Conversions API: later, via Netlify Function + Stripe webhook, once volume justifies.

### Funnel table template (per day / per creative)
| Date | Port day? | Creative | Spend | Impressions | Link clicks | CPC | Landing views | Buy clicks | Purchases (Stripe) | Revenue | CAC | Notes |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 2027-01-__ | Y/N | reel1 | $5.00 |  |  |  |  |  |  |  |  |  |
| 2027-01-__ | Y/N | reel2 |  |  |  |  |  |  |  |  |  |  |
| 2027-01-__ | Y/N | qr-{location} | $0 | — | scans: | — |  |  |  |  | — |  |

Conversion rates to compute: CTR = clicks/impressions; landing rate = landing views/link clicks; buy rate = buy clicks/landing views; purchase rate = purchases/buy clicks; overall = purchases/link clicks.
