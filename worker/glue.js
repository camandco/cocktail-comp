// ---------------------------------------------------------------------------
// Cloudflare side. The whole game is one row in a D1 database, and each photo
// is a row of its own. worker.js is built from engine.js and this file.
// ---------------------------------------------------------------------------
const HEADERS = { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'cache-control': 'no-store' };
const reply = o => new Response(JSON.stringify(o), { headers: HEADERS });
const newId = () => crypto.randomUUID().replace(/-/g, '').slice(0, 12);
const random = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;

async function run(DB, req) {
  // Two people can save at the same moment. The version number makes sure neither overwrites the other.
  for (let attempt = 0; attempt < 8; attempt++) {
    const row = await DB.prepare('SELECT data, version FROM game WHERE id = 1').first();
    const db = row ? JSON.parse(row.data) : Engine.empty(), before = JSON.stringify(db), extra = [];
    let fails = 0;
    if (req.action === 'login') {
      const p = await DB.prepare('SELECT count(*) AS n FROM wrong_pins WHERE player = ? AND at > ?').bind(String(req.id), Date.now() - 60000).first();
      fails = p.n;
    }
    const ctx = {
      id: newId, random, now: () => Date.now(),
      blocked: () => fails >= 5,
      fail: id => extra.push(DB.prepare('INSERT INTO wrong_pins (player, at) VALUES (?, ?)').bind(id, Date.now())),
      savePhoto: data => { const id = newId() + newId(); extra.push(DB.prepare('INSERT INTO photos (id, data) VALUES (?, ?)').bind(id, data)); return id; },
      removePhoto: id => extra.push(DB.prepare('DELETE FROM photos WHERE id = ?').bind(id)),
      loadPhoto: id => id // filled in below
    };
    let out;
    try { out = Engine.handle(db, req, ctx); }
    catch (e) { if (req.action === 'login' && extra.length) await DB.batch(extra); throw e; }
    if (out.photos) {
      const ids = Object.keys(out.photos);
      if (ids.length) {
        const got = await DB.batch(ids.map(id => DB.prepare('SELECT data FROM photos WHERE id = ?').bind(id)));
        ids.forEach((id, i) => { if (got[i].results[0]) out.photos[id] = got[i].results[0].data; else delete out.photos[id]; });
      }
      return out;
    }
    const after = JSON.stringify(db);
    if (after === before) return out;
    if (req.action === 'reset') extra.push(DB.prepare('DELETE FROM photos'), DB.prepare('DELETE FROM wrong_pins'));
    const saved = row
      ? await DB.prepare('UPDATE game SET data = ?, version = version + 1 WHERE id = 1 AND version = ?').bind(after, row.version).run()
      : await DB.prepare('INSERT OR IGNORE INTO game (id, data, version) VALUES (1, ?, 1)').bind(after).run();
    if (!saved.meta.changes) continue; // someone else saved first, so try again on top of theirs
    if (extra.length) await DB.batch(extra);
    return out;
  }
  throw new Error('Too many saves at once');
}

export default {
  async fetch(request, env) {
    if (request.method !== 'POST') return reply({ ok: true, message: 'The cocktail comp backend is running.' });
    try {
      const req = JSON.parse(await request.text());
      try { return reply(await run(env.DB, req)); }
      catch (e) {
        if (!/no such table/.test(e.message)) throw e;
        await env.DB.batch([ // first ever visit
          env.DB.prepare('CREATE TABLE IF NOT EXISTS game (id INTEGER PRIMARY KEY, data TEXT NOT NULL, version INTEGER NOT NULL)'),
          env.DB.prepare('CREATE TABLE IF NOT EXISTS photos (id TEXT PRIMARY KEY, data TEXT NOT NULL)'),
          env.DB.prepare('CREATE TABLE IF NOT EXISTS wrong_pins (player TEXT NOT NULL, at INTEGER NOT NULL)')]);
        return reply(await run(env.DB, req));
      }
    } catch (err) {
      if (!err.user) console.error(err.stack || err);
      return reply({ ok: false, error: err.user ? err.message : 'Something went wrong. Please try again.', ...(err.extra || {}) });
    }
  }
};
