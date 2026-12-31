// Stripe webhook: on checkout.session.completed, email buyer a per-buyer
// signed unlock link via Resend. No SDK deps (manual HMAC verification).
//
// Env vars (Netlify):
//   STRIPE_WEBHOOK_SECRET  whsec_... from Stripe Dashboard > Developers > Webhooks
//   RESEND_API_KEY         re_... from resend.com (domain cartomapa.com verified)
//   UNLOCK_SECRET          existing; mints OSJ1.<payload>.<hmac> tokens
//   FROM_EMAIL             optional, default tours@cartomapa.com
//   REPLY_TO               optional, default julian.salcedo.martir@gmail.com
//   RESEND_API_BASE        optional override (tests only)
const crypto = require('crypto');

function timingSafeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

// Stripe signature: header "t=<unix>,v1=<hex>[,v1=...]"; signed payload "t.body"
function verifyStripeSignature(rawBody, header, secret, toleranceSec = 300) {
  if (!header || !secret) return false;
  const parts = {};
  for (const kv of String(header).split(',')) {
    const [k, v] = kv.split('=').map((s) => s && s.trim());
    if (k && v) (parts[k] = parts[k] || []).push(v);
  }
  const t = parts.t && parts.t[0];
  const sigs = parts.v1 || [];
  if (!t || !sigs.length) return false;
  if (Math.abs(Date.now() / 1000 - Number(t)) > toleranceSec) return false;
  const expected = crypto.createHmac('sha256', secret)
    .update(`${t}.${rawBody}`).digest('hex');
  return sigs.some((s) => timingSafeEqual(s, expected));
}

function mintToken(sessionId, secret) {
  const sub = crypto.createHash('sha256').update(String(sessionId)).digest('hex').slice(0, 16);
  const payload = Buffer.from(JSON.stringify({
    sub, iat: Math.floor(Date.now() / 1000),
  })).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  return `OSJ1.${payload}.${sig}`;
}

async function sendUnlockEmail(email, token) {
  const base = process.env.RESEND_API_BASE || 'https://api.resend.com';
  const from = `Cartomapa Tours <${process.env.FROM_EMAIL || 'tours@cartomapa.com'}>`;
  const replyTo = process.env.REPLY_TO || 'julian.salcedo.martir@gmail.com';
  const link = `https://cartomapa.com/app?unlock=${token}`;
  const res = await fetch(`${base}/emails`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [email],
      reply_to: replyTo,
      subject: 'Your Old San Juan tour is unlocked',
      text: [
        'Thanks for buying the Old San Juan Self-Guided Audio Tour.',
        '',
        `Open your tour (unlocks automatically): ${link}`,
        '',
        'Keep this email — the link works anytime, on this phone or another.',
        'If the link does not unlock, open cartomapa.com/app, tap Redeem code, and paste:',
        token,
        '',
        'Start at Plaza Colón, tap Start Walking Tour, allow location — narration plays when you arrive at each stop. You can also play any stop manually anytime.',
        '',
        'Gracias por tu compra. Abre el enlace de arriba para desbloquear tu recorrido por el Viejo San Juan. Guarda este correo: el enlace funciona en cualquier momento.',
        '',
        `Questions? Reply to this email (${replyTo}).`,
        '— Cartomapa Tours',
      ].join('\n'),
      html: `<div style="font-family:Georgia,serif;max-width:520px;margin:auto;color:#1A1A1A;background:#F0EDE6;padding:28px">
<h1 style="font-size:24px;margin:0 0 12px">Your Old San Juan tour is unlocked</h1>
<p>Thanks for buying the Old San Juan Self-Guided Audio Tour — 10 stops, 3.6 km, about 90 minutes at your pace.</p>
<p style="margin:24px 0"><a href="${link}" style="background:#B85C38;color:#fff;padding:14px 22px;text-decoration:none;font-family:Helvetica,Arial,sans-serif;font-weight:bold">Open your tour</a></p>
<p>Keep this email — the link works anytime, on this phone or another. Start at Plaza Colón, tap <b>Start Walking Tour</b>, allow location, and narration plays when you arrive at each stop. You can also play any stop manually anytime.</p>
<p style="font-size:13px;color:#555">If the button does not unlock, open cartomapa.com/app, tap Redeem code, and paste:<br><code style="word-break:break-all">${token}</code></p>
<hr style="border:none;border-top:1px solid #D8D3C8">
<p>Gracias por tu compra. Abre el enlace de arriba para desbloquear tu recorrido por el Viejo San Juan. Guarda este correo: el enlace funciona en cualquier momento.</p>
<p style="font-size:13px">Questions? Reply to this email. — Cartomapa Tours</p>
</div>`,
    }),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.json().catch(() => ({}));
}

exports.handler = async (event) => {
  const json = (statusCode, body) => ({
    statusCode,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    body: JSON.stringify(body),
  });
  if (event.httpMethod !== 'POST') return json(405, { ok: false, error: 'method' });

  const missing = ['STRIPE_WEBHOOK_SECRET', 'RESEND_API_KEY', 'UNLOCK_SECRET']
    .filter((k) => !process.env[k]);
  if (missing.length) {
    console.error('stripe-webhook env missing:', missing.join(','));
    return json(503, { ok: false, error: 'not configured', missing });
  }

  const rawBody = event.isBase64Encoded
    ? Buffer.from(event.body || '', 'base64').toString()
    : (event.body || '');
  const sigHeader = event.headers['stripe-signature'] || event.headers['Stripe-Signature'];
  if (!verifyStripeSignature(rawBody, sigHeader, process.env.STRIPE_WEBHOOK_SECRET)) {
    console.error('stripe-webhook invalid signature');
    return json(400, { ok: false, error: 'invalid signature' });
  }

  let evt;
  try { evt = JSON.parse(rawBody); } catch { return json(400, { ok: false }); }
  if (evt.type !== 'checkout.session.completed') {
    return json(200, { ok: true, ignored: evt.type });
  }

  const session = (evt.data && evt.data.object) || {};
  const email = (session.customer_details && session.customer_details.email)
    || session.customer_email;
  console.log('checkout.session.completed', session.id, email ? 'email present' : 'NO EMAIL');
  if (!email) return json(200, { ok: true, warning: 'no buyer email' });
  if (session.payment_status && session.payment_status !== 'paid') {
    return json(200, { ok: true, warning: `payment_status=${session.payment_status}` });
  }

  // NOTE idempotency: token is deterministic per session only via sub hash;
  // Stripe may retry on 500 and buyer could get a second email with a fresh
  // iat token — both valid, harmless. No DB dedupe at this scale.
  try {
    const token = mintToken(session.id, process.env.UNLOCK_SECRET);
    const sent = await sendUnlockEmail(email, token);
    console.log('unlock email sent', session.id, sent.id || '');
    return json(200, { ok: true });
  } catch (err) {
    console.error('unlock email failed', session.id, String(err).slice(0, 300));
    return json(500, { ok: false, error: 'email failed' }); // Stripe retries
  }
};

exports._test = { verifyStripeSignature, mintToken };
