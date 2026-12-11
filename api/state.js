'use strict';
const L = require('./_lib');

async function prizeView(code) {
  const raw = await L.r('GET', 'prize:' + code);
  if (!raw) return null;
  const p = JSON.parse(raw);
  const used = await L.r('GET', 'used:' + code);
  return { n: p.n, code, at: p.at, exp: p.exp, used: used ? Number(used) : null };
}

module.exports = L.wrap('GET', async (req, res) => {
  const out = { s: 'none', mode: L.CFG.mode, tables: L.CFG.tables, prizes: L.CFG.prizes.map(p => ({ n: p.n, w: p.w, none: !!p.none })), need: L.CFG.itemsNeed, total: L.CFG.itemsTotal };
  const { g } = await L.getGame(req);
  if (g && await L.blocks(g)) {
    if (g.s === 'won' && g.code) { out.s = 'won'; out.prize = await prizeView(g.code); }
    else if (g.s === 'won' && g.none) { out.s = 'won'; out.prize = null; out.none = true; }
    else out.s = g.s === 'started' ? 'started' : 'lost';
  } else {
    const did = String((req.url.split('did=')[1] || '').split('&')[0]);
    if (/^[a-f0-9]{24}$/.test(did) && await L.r('GET', 'dev:' + did)) out.s = 'played';
  }
  L.send(res, 200, out);
});
