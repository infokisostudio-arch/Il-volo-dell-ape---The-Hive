'use strict';
const L = require('./_lib');
const crypto = require('crypto');
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function draw() {
  let t = crypto.randomInt(0, 10000) / 100;
  for (const p of L.CFG.prizes) { if (t < p.w) return p; t -= p.w; }
  return L.CFG.prizes[L.CFG.prizes.length - 1];
}
async function view(code) {
  const p = JSON.parse(await L.r('GET', 'prize:' + code));
  return { n: p.n, code, at: p.at, exp: p.exp, used: null };
}

module.exports = L.wrap('POST', async (req, res) => {
  let { gid, g } = await L.getGame(req);
  if (!g) return L.send(res, 403, { error: 'Nessuna partita in corso' });
  if (g.s === 'won') return L.send(res, 200, { ok: true, prize: g.code ? await view(g.code) : null });   // già estratto: stesso risultato
  if (g.s !== 'started') return L.send(res, 403, { error: 'Partita non valida' });

  const secs = (Date.now() - g.t) / 1000;
  if (secs < L.CFG.minSeconds || secs > 7200) return L.send(res, 403, { error: 'Partita non valida' });

  // obiettivo: almeno il 90% di pinse e cocktail (numero dichiarato dal gioco)
  const items = Number((await L.readBody(req)).items);
  if (!(items >= L.CFG.itemsNeed)) {
    await L.r('SET', 'game:' + gid, JSON.stringify({ ...g, s: 'lost' }), 'EX', 60 * 60 * 24 * 60);
    return L.send(res, 200, { ok: true, eligible: false, prize: null });
  }

  const lock = await L.r('SET', 'lock:' + gid, '1', 'NX', 'EX', 20);                       // evita due richieste insieme
  if (!lock) {
    await L.sleep(500);
    ({ g } = await L.getGame(req));
    if (g && g.s === 'won') return L.send(res, 200, { ok: true, prize: g.code ? await view(g.code) : null });
    return L.send(res, 409, { error: 'Riprova tra un attimo' });
  }

  const prize = draw(), now = Date.now(), exp = now + L.CFG.prizeDays * 86400000;
  if (prize.none) {
    await L.r('SET', 'game:' + gid, JSON.stringify({ ...g, s: 'won', none: true }), 'EX', 60 * 60 * 24 * 60);
    await L.r('DEL', 'lock:' + gid);
    return L.send(res, 200, { ok: true, prize: null });
  }
  let code = null;
  for (let i = 0; i < 8 && !code; i++) {
    const c = 'HIVE-' + Array.from(crypto.randomBytes(4), b => ALPHA[b % ALPHA.length]).join('');
    const ok = await L.r('SET', 'prize:' + c, JSON.stringify({ n: prize.n, at: now, exp, gid }), 'NX', 'EX', (L.CFG.prizeDays + 30) * 86400);
    if (ok) code = c;
  }
  if (!code) throw new Error('codice');
  await L.r('SET', 'game:' + gid, JSON.stringify({ ...g, s: 'won', code }), 'EX', 60 * 60 * 24 * 60);
  await L.r('DEL', 'lock:' + gid);
  L.send(res, 200, { ok: true, prize: { n: prize.n, code, at: now, exp, used: null } });
});
