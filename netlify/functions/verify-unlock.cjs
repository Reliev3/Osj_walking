// Verify an unlock code server-side. No valid codes live in the client.
//
// Env vars (Netlify dashboard > Site configuration > Environment variables,
// or API — see README):
//   UNLOCK_CODES   comma-separated codes, e.g. "OSJ-TEST-2026,OSJ-OWNER-7F3K"
//   UNLOCK_SECRET  optional; enables signed tokens OSJ1.<payload>.<hmac>
//                  where payload is base64url JSON ({"exp": unixSeconds} optional)
//                  and hmac is hex HMAC-SHA256(payload, UNLOCK_SECRET).
const crypto = require('crypto');

function timingSafeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

function validSignedToken(code) {
  const secret = process.env.UNLOCK_SECRET;
  if (!secret || !code.startsWith('OSJ1.')) return false;
  const [, payload, sig] = code.split('.');
  if (!payload || !sig) return false;
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  if (!timingSafeEqual(sig, expected)) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (data.exp && Date.now() / 1000 > data.exp) return false;
  } catch { return false; }
  return true;
}

exports.handler = async (event) => {
  const json = (statusCode, body) => ({
    statusCode,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    body: JSON.stringify(body),
  });
  if (event.httpMethod !== 'POST') return json(405, { ok: false });
  let code = '';
  try { code = String(JSON.parse(event.body || '{}').code || '').trim(); } catch {}
  if (!code || code.length > 512) return json(400, { ok: false });

  const codes = (process.env.UNLOCK_CODES || '')
    .split(',').map((c) => c.trim()).filter(Boolean);
  const ok = codes.some((c) => timingSafeEqual(code, c)) || validSignedToken(code);
  return json(ok ? 200 : 401, { ok });
};
