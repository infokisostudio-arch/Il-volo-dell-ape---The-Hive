'use strict';
const L = require('./_lib');

module.exports = L.wrap('POST', async (req, res) => {
  const { gid, g } = await L.getGame(req);
  if (g && g.s === 'started') await L.r('SET', 'game:' + gid, JSON.stringify({ ...g, s: 'lost' }), 'EX', 60 * 60 * 24 * 60);
  L.send(res, 200, { ok: true });
});
