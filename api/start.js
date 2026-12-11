'use strict';
const L = require('./_lib');

module.exports = L.wrap('POST', async (req, res) => {
  const ip = L.ipOf(req);
  // si contano solo i tentativi sbagliati (il wifi del locale è condiviso da tutti i tavoli)
  if ((Number(await L.r('GET', 'rl:start:' + ip)) || 0) >= 20) return L.send(res, 429, { error: 'Troppi tentativi, riprova tra qualche minuto' });
  const b = await L.readBody(req);

  const { g } = await L.getGame(req);
  if (await L.blocks(g)) return L.send(res, 409, { error: 'Hai già giocato: la partita è una sola' });

  // 1) un solo gioco per telefono (identificativo salvato nel telefono)
  const did = String(b.did || '');
  if (!/^[a-f0-9]{24}$/.test(did)) return L.send(res, 400, { error: 'Dispositivo non riconosciuto, ricarica la pagina' });
  if (!(await L.r('SET', 'dev:' + did, '1', 'NX', 'EX', Math.max(1, Math.round(L.CFG.playHours * 3600))))) return L.send(res, 409, { error: 'Da questo telefono si è già giocato' });

  // 2) serve il QR di un tavolo; il blocco per tavolo è opzionale (TABLE_HOURS > 0), di default spento
  if (L.CFG.mode === 'table') {
    const t = parseInt(b.t, 10);
    if (!(t >= 1 && t <= L.CFG.tables)) {
      await L.r('DEL', 'dev:' + did);
      await L.limit('rl:start:' + ip, 1e9, 600);
      return L.send(res, 400, { error: 'Inquadra il QR che trovi sul tuo tavolo per giocare' });
    }
    const ttl = L.CFG.tableHours * 3600;
    if (L.CFG.tableHours > 0 && !(await L.r('SET', 'table:' + t, '1', 'NX', 'EX', ttl))) {
      await L.r('DEL', 'dev:' + did);
      const left = Math.max(1, Math.ceil((Number(await L.r('TTL', 'table:' + t)) || ttl) / 60));
      const when = left >= 60 ? 'tra circa ' + Math.round(left / 60) + ' ore' : 'tra ' + left + ' minuti';
      return L.send(res, 409, { error: 'Questo tavolo ha già giocato: si può rigiocare ' + when });
    }
  }

  const gid = L.rid(12);
  await L.r('SET', 'game:' + gid, JSON.stringify({ s: 'started', t: Date.now() }), 'EX', 60 * 60 * 24 * 60);
  L.setCookie(res, 'hvg', gid);
  L.send(res, 200, { ok: true });
});
