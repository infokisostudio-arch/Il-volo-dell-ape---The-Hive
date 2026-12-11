'use strict';
const crypto = require('crypto');

const URL_ = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

/* ---- Impostazioni (le percentuali sono d'esempio: si cambiano qui) ---- */
const CFG = {
  // probabilità in % (somma 100). "none" = pacco vuoto, nessun premio
  prizes: [
    { n: 'Non vincente', w: 70, none: true },
    { n: 'Caffè o amaro', w: 20 },
    { n: 'Spritz', w: 5 },
    { n: 'Pranzo a buffet', w: 2.5 },
    { n: 'Cena Pinsa no stop', w: 2.5 },
  ],
  // per aprire il pacco serve raccogliere almeno il 90% di pinse e cocktail (29 sul percorso)
  itemsTotal: 29,
  itemsNeed: Math.ceil(29 * (Number(process.env.ITEMS_PCT) || 0.9) - 1e-9),
  mode: process.env.GAME_MODE === 'open' ? 'open' : 'table', // 'table' = un QR per tavolo (consigliato); 'open' = nessun controllo sul tavolo
  playHours: Number(process.env.PLAY_HOURS) || 8,            // ore prima che lo stesso telefono possa rigiocare
  tables: Number(process.env.TABLES) || 30,                 // numero di tavoli del locale
  tableHours: Number(process.env.TABLE_HOURS) || 0,         // 0 = tavolo senza limite (ogni telefono gioca una volta); >0 = ore di blocco per tavolo
  minSeconds: Number(process.env.MIN_SECONDS) || 38,        // tempo minimo possibile per finire il percorso
  prizeDays: Number(process.env.PRIZE_DAYS) || 30,          // validità del premio
};

async function r(...args) {
  if (!URL_ || !TOKEN) throw new Error('config');
  const res = await fetch(URL_, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  const j = await res.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch (e) { return {}; } }
  const chunks = [];
  for await (const c of req) { chunks.push(c); if (chunks.reduce((a, b) => a + b.length, 0) > 10000) break; }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch (e) { return {}; }
}

function send(res, status, obj) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(obj));
}

function cookies(req) {
  const o = {};
  String(req.headers.cookie || '').split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) o[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return o;
}

function setCookie(res, name, val) {
  const c = `${name}=${encodeURIComponent(val)}; Max-Age=31536000; Path=/; HttpOnly; SameSite=Lax; Secure`;
  const prev = res.getHeader('Set-Cookie');
  res.setHeader('Set-Cookie', prev ? [].concat(prev, c) : c);
}

const rid = n => crypto.randomBytes(n).toString('hex');
const ipOf = req => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
const sleep = ms => new Promise(s => setTimeout(s, ms));

async function limit(key, max, ttl) {
  const n = await r('INCR', key);
  if (n === 1) await r('EXPIRE', key, ttl);
  return n <= max;
}

const GID = /^[a-f0-9]{24}$/;
async function getGame(req) {
  const gid = cookies(req).hvg;
  if (!gid || !GID.test(gid)) return { gid: null, g: null };
  const raw = await r('GET', 'game:' + gid);
  return { gid, g: raw ? JSON.parse(raw) : null };
}

// la partita registrata blocca ancora il telefono? (finestra scaduta e nessun premio da ritirare = si può rigiocare)
async function blocks(g) {
  if (!g) return false;
  if (Date.now() - (g.t || 0) < CFG.playHours * 3600000) return true;
  if (g.s === 'won' && g.code) {
    const used = await r('GET', 'used:' + g.code), pz = await r('GET', 'prize:' + g.code);
    if (pz && !used) return true;       // premio ancora da ritirare: prima si usa
  }
  return false;
}

function wrap(method, fn) {
  return async (req, res) => {
    if (req.method !== method) return send(res, 405, { error: 'Metodo non consentito' });
    try { await fn(req, res); }
    catch (e) {
      if (e && e.message === 'config') return send(res, 500, { error: 'Server non configurato' });
      console.error(e);
      send(res, 500, { error: 'Errore del server, riprova' });
    }
  };
}

module.exports = { r, CFG, readBody, send, cookies, setCookie, rid, ipOf, sleep, limit, getGame, blocks, wrap, GID };
