'use strict';
const L = require('./_lib');
const crypto = require('crypto');

function same(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}

module.exports = L.wrap('POST', async (req, res) => {
  const PIN = process.env.STAFF_PIN;
  if (!PIN) return L.send(res, 500, { error: 'STAFF_PIN non impostato' });
  const ip = L.ipOf(req);
  const b = await L.readBody(req);

  const fails = Number(await L.r('GET', 'rl:pin:' + ip)) || 0;
  if (fails >= 10) return L.send(res, 429, { error: 'Troppi tentativi: riprova tra 15 minuti' });
  if (!same(b.pin || '', PIN)) {
    await L.limit('rl:pin:' + ip, 1e9, 900);
    return L.send(res, 401, { error: 'PIN errato' });
  }

  const code = String(b.code || '').toUpperCase().replace(/\s/g, '');
  if (!/^HIVE-[A-Z0-9]{4}$/.test(code)) return L.send(res, 400, { error: 'Codice premio non valido (es. HIVE-AB12)' });
  const raw = await L.r('GET', 'prize:' + code);
  if (!raw) return L.send(res, 404, { error: 'Premio non trovato' });
  const p = JSON.parse(raw);
  const used = await L.r('GET', 'used:' + code);
  const expired = Date.now() > p.exp;
  const info = { code, n: p.n, at: p.at, exp: p.exp, used: used ? Number(used) : null, expired };

  if (b.action === 'check') return L.send(res, 200, info);
  if (b.action === 'redeem') {
    if (info.used) return L.send(res, 409, { error: 'Già ritirato', ...info });
    if (expired) return L.send(res, 409, { error: 'Premio scaduto', ...info });
    const now = Date.now();
    if (!(await L.r('SET', 'used:' + code, String(now), 'NX', 'EX', (L.CFG.prizeDays + 60) * 86400))) return L.send(res, 409, { error: 'Già ritirato', ...info });
    return L.send(res, 200, { ...info, used: now });
  }
  L.send(res, 400, { error: 'Azione non valida' });
});
