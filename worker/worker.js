// The rules of the game. Runs in two places: inside the Google Apps Script
// (backend/Code.gs is built from this file) and in the browser for demo mode.
var Engine = (function () {
  var FAMILIES = ['Berries', 'Tropical', 'Fresh', 'Citrus', 'Herbs', 'Spice', 'Sweet', 'Coffee and choc'];
  var HAT = [
    ['Strawberry', 0], ['Raspberry', 0], ['Pineapple', 1], ['Mango', 1], ['Granadilla', 1], ['Coconut', 1],
    ['Watermelon', 2], ['Cucumber', 2], ['Peach', 2], ['Grapefruit', 3], ['Naartjie', 3], ['Lemon curd', 3],
    ['Mint', 4], ['Basil', 4], ['Rosemary', 4], ['Ginger', 5], ['Cinnamon', 5], ['Honey', 6], ['Vanilla', 6],
    ['Caramel', 6], ['Coffee', 7], ['Chocolate', 7], ['Peppermint Crisp', 7]
  ];
  var COLORS = ['#F5C451', '#FF7A9C', '#7FE0D0', '#B79CFF', '#FF9D5C', '#B7E36A', '#7CC4FF', '#F49BE8'];
  var GLASSES = ['martini', 'coupe', 'highball', 'rocks', 'flute', 'hurricane'];
  var CATS = ['taste', 'looks', 'creativity'];
  var MAX = 12;

  function empty() { return { party: null, players: [], drinks: [], votes: [], wall: [] }; }
  function bad(msg, extra) { var e = new Error(msg); e.user = true; if (extra) e.extra = extra; throw e; }
  function text(v, max) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max); }
  function lines(v, max) { return String(v == null ? '' : v).replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, max); }
  function picture(v) { if (!/^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(v) || v.length > 1800000) bad('That photo could not be used. Try another one.'); return v; }
  function find(a, id) { for (var i = 0; i < a.length; i++) if (a[i].id === id) return a[i]; return null; }
  function round1(n) { return Math.round(n * 10) / 10; }

  function newPlayer(db, req, ctx) {
    var name = text(req.name, 16);
    if (!name) bad('Pop your name in first.');
    if (!/^\d{4}$/.test(String(req.pin))) bad('Your PIN needs to be 4 digits.');
    if (db.players.length >= MAX) bad('This party is full.');
    if (db.players.some(function (p) { return p.name.toLowerCase() === name.toLowerCase(); }))
      bad('Someone is already called ' + name + '. If that is you, tap your name to sign back in.');
    var used = db.players.map(function (p) { return p.color; });
    var color = COLORS.filter(function (c) { return used.indexOf(c) < 0; })[0] || COLORS[db.players.length % COLORS.length];
    var p = { id: ctx.id(), token: ctx.id() + ctx.id(), name: name, pin: String(req.pin), color: color,
      glass: GLASSES.indexOf(req.glass) < 0 ? 'martini' : req.glass, ingredient: '', swapped: false };
    db.players.push(p);
    db.drinks.push({ id: p.id, name: '', about: '', recipe: '', photo: '', status: 'mixing', at: 0 });
    return p;
  }

  function draw(db, p, ctx) {
    var taken = db.players.map(function (q) { return q.ingredient; });
    var left = db.party.hat.filter(function (h) { return taken.indexOf(h.id) < 0; });
    if (!left.length) bad('The hat is empty. Ask the host to add more ingredients.');
    p.ingredient = left[Math.floor(ctx.random() * left.length)].id;
  }

  function details(mine, me, req, ctx) {
    mine.name = text(req.name, 40); mine.about = text(req.about, 160);
    if (req.recipe != null) mine.recipe = lines(req.recipe, 800);
    if (req.photo) {
      mine.photo = ctx.savePhoto(picture(req.photo), me.name + ' cocktail');
    }
  }

  function guessPoints(db, guessId, maker) {
    var g = find(db.party.hat, guessId), real = find(db.party.hat, maker.ingredient);
    if (!g || !real) return 0;
    return g.id === real.id ? 3 : g.fam === real.fam ? 1 : 0;
  }

  function tally(db) {
    return db.players.map(function (p) {
      var r = { id: p.id, guess: 0, fooled: 0, right: 0, maker: 0, taste: 0, looks: 0, creativity: 0, served: false, voters: 0 };
      db.votes.forEach(function (v) {
        var d = find(db.drinks, v.drink);
        if (!d || d.status !== 'revealed') return;
        if (v.by === p.id) {
          var pts = guessPoints(db, v.guess, find(db.players, v.drink));
          r.guess += pts; if (pts === 3) r.right++;
        }
        if (v.drink === p.id) {
          r.voters++;
          if (guessPoints(db, v.guess, p) === 3) r.maker++; else r.fooled++;
          CATS.forEach(function (c) { r[c] += v[c]; });
        }
      });
      r.served = find(db.drinks, p.id).status === 'revealed';
      CATS.forEach(function (c) { r[c] = r.voters ? round1(r[c] / r.voters) : 0; });
      r.total = round1(r.guess + r.maker + r.taste + r.looks + r.creativity);
      return r;
    });
  }

  function results(db) {
    var t = tally(db).sort(function (a, b) { return b.total - a.total; });
    t.forEach(function (r, i) { r.rank = i && t[i - 1].total === r.total ? t[i - 1].rank : i + 1; });
    function best(key, pool) {
      var top = Math.max.apply(null, pool.map(function (r) { return r[key]; }));
      return top > 0 ? { ids: pool.filter(function (r) { return r[key] === top; }).map(function (r) { return r.id; }), value: top } : null;
    }
    var served = t.filter(function (r) { return r.served && r.voters; });
    var awards = [];
    function add(title, key, pool, unit) { if (!pool.length) return; var b = best(key, pool); if (b) awards.push({ title: title, ids: b.ids, value: b.value + unit }); }
    add('Tastiest drink', 'taste', served, ' / 10');
    add('Best looking', 'looks', served, ' / 10');
    add('Most creative', 'creativity', served, ' / 10');
    add('Sharpest palate', 'right', t, ' spot on');
    add('Sneakiest maker', 'fooled', served, ' fooled');
    return { table: t, awards: awards };
  }

  function view(db, me) {
    var P = db.party, done = P.phase === 'done';
    var pts = {}; tally(db).forEach(function (r) { pts[r.id] = r.guess + r.maker; });
    return {
      party: { name: P.name, code: P.code, host: P.host, phase: P.phase, hat: P.hat, families: FAMILIES },
      me: { id: me.id, ingredient: me.ingredient, swapped: me.swapped },
      players: db.players.map(function (p) {
        return { id: p.id, name: p.name, color: p.color, glass: p.glass, drawn: !!p.ingredient, points: pts[p.id] };
      }),
      drinks: db.drinks.map(function (d) {
        var mine = d.id === me.id, open = d.status !== 'mixing', maker = find(db.players, d.id);
        var vs = db.votes.filter(function (v) { return v.drink === d.id; });
        var o = { id: d.id, status: d.status, at: d.at, voted: vs.map(function (v) { return v.by; }) };
        if (mine || open) { o.name = d.name; o.about = d.about; o.photo = d.photo; }
        if (mine || d.status === 'revealed') o.recipe = d.recipe;
        var my = vs.filter(function (v) { return v.by === me.id; })[0];
        if (my) o.mine = { taste: my.taste, looks: my.looks, creativity: my.creativity, guess: my.guess };
        if (d.status === 'revealed') {
          o.ingredient = maker.ingredient;
          o.guesses = vs.map(function (v) { return { by: v.by, guess: v.guess, points: guessPoints(db, v.guess, maker) }; });
        }
        return o;
      }),
      wall: db.wall.map(function (w) { return { id: w.id, by: w.by, thumb: w.thumb, photo: w.photo, caption: w.caption, at: w.at }; }),
      results: done ? results(db) : null
    };
  }

  function session(db, p) { return { ok: true, token: p.token, state: view(db, p) }; }

  // Returns the reply. Changes db in place. Throws errors with .user = true for messages people should see.
  function handle(db, req, ctx) {
    var a = req.action, P = db.party;
    if (a === 'create') {
      if (P) bad('A party has already been set up. Ask the host for the party code.');
      var host = null;
      var letters = 'ABCDEFGHJKMNPQRSTUVWXYZ', code = '';
      for (var i = 0; i < 4; i++) code += letters[Math.floor(ctx.random() * letters.length)];
      db.party = { name: "New Year's Eve", code: code, host: '', phase: 'open',
        hat: HAT.map(function (h, n) { return { id: 'h' + n, name: h[0], fam: h[1] }; }) };
      try { host = newPlayer(db, req, ctx); } catch (e) { db.party = null; throw e; }
      db.party.host = host.id;
      return session(db, host);
    }
    if (a === 'peek' && !P) return { ok: true, exists: false };
    if (a === 'peek' || a === 'join' || a === 'login') {
      if (!P) bad('The party has not been set up yet.');
      if (text(req.code, 8).toUpperCase() !== P.code) {
        if (a === 'peek') return { ok: true, exists: true, valid: false };
        bad('That party code is not right.');
      }
      if (a === 'peek') return { ok: true, exists: true, valid: true, party: P.name,
        players: db.players.map(function (p) { return { id: p.id, name: p.name, color: p.color, glass: p.glass }; }) };
      if (a === 'join') { if (P.phase === 'done') bad('This comp has already finished.'); return session(db, newPlayer(db, req, ctx)); }
      var who = find(db.players, req.id);
      if (!who) bad('That player is no longer in the party.');
      if (ctx.blocked(who.id)) bad('Too many wrong PINs. Wait a minute and try again.');
      if (who.pin !== String(req.pin)) { ctx.fail(who.id); bad('Wrong PIN for ' + who.name + '.'); }
      return session(db, who);
    }

    var me = P && req.token ? db.players.filter(function (p) { return p.token === req.token; })[0] : null;
    if (!me) bad('Please sign in again.', { signedOut: true });
    if (a === 'photos') {
      var allowed = {}, out = {};
      db.drinks.forEach(function (d) { if (d.photo && (d.id === me.id || d.status !== 'mixing')) allowed[d.photo] = 1; });
      db.wall.forEach(function (w) { allowed[w.thumb] = allowed[w.photo] = 1; });
      (Array.isArray(req.ids) ? req.ids : []).slice(0, 12).forEach(function (id) { if (allowed[id] === 1) out[id] = ctx.loadPhoto(id); });
      return { ok: true, photos: out };
    }
    var isHost = P.host === me.id, mine = find(db.drinks, me.id);
    var hostOnly = function () { if (!isHost) bad('Only the host can do that.'); };
    if (a !== 'state' && P.phase === 'done' && ['reopen', 'reset', 'recipe', 'wallAdd', 'wallRemove'].indexOf(a) < 0) bad('The comp is finished.');

    switch (a) {
      case 'state': break;
      case 'draw':
        if (me.ingredient) bad('You have already drawn.');
        draw(db, me, ctx); break;
      case 'swap':
        if (!me.ingredient) bad('Draw first.');
        if (me.swapped) bad('You have used your one swap.');
        if (mine.status !== 'mixing') bad('Too late to swap, your drink is out.');
        draw(db, me, ctx); me.swapped = true; break;
      case 'drink':
        details(mine, me, req, ctx);
        break;
      case 'recipe': mine.recipe = lines(req.recipe, 800); break;
      case 'wallAdd':
        if (db.wall.length >= 200) bad('The photo wall is full.');
        picture(req.photo); picture(req.thumb);
        db.wall.push({ id: 'w' + ctx.id(), by: me.id, caption: text(req.caption, 80), at: ctx.now(),
          photo: ctx.savePhoto(req.photo, me.name), thumb: ctx.savePhoto(req.thumb, me.name + ' small') });
        break;
      case 'wallRemove':
        var w = find(db.wall, req.id);
        if (!w) bad('That photo is already gone.');
        if (w.by !== me.id && !isHost) bad('Only the person who added it or the host can remove it.');
        db.wall = db.wall.filter(function (x) { return x !== w; });
        ctx.removePhoto(w.photo); ctx.removePhoto(w.thumb); break;
      case 'serve':
        if (!me.ingredient) bad('Draw your ingredient first.');
        if (mine.status === 'mixing' && req.name != null) details(mine, me, req, ctx);
        if (!mine.name) bad('Give your cocktail a name first.');
        if (mine.status !== 'mixing') bad('Your drink is already out.');
        var live = db.drinks.filter(function (d) { return d.status === 'live'; })[0];
        if (live) bad('Hold on, ' + find(db.players, live.id).name + ' is still up. Serve once theirs is revealed.');
        mine.status = 'live'; mine.at = ctx.now(); break;
      case 'unserve': case 'reveal':
        var d = find(db.drinks, req.drink);
        if (!d || d.status !== 'live') bad('That drink is not being tasted right now.');
        if (d.id !== me.id && !isHost) bad('Only the maker or the host can do that.');
        if (a === 'unserve') { d.status = 'mixing'; db.votes = db.votes.filter(function (v) { return v.drink !== d.id; }); }
        else {
          if (!db.votes.some(function (v) { return v.drink === d.id; })) bad('Nobody has voted yet.');
          d.status = 'revealed'; d.at = ctx.now();
        }
        break;
      case 'vote':
        var t = find(db.drinks, req.drink);
        if (!t || t.status !== 'live') bad('Voting on that drink is closed.');
        if (t.id === me.id) bad('You cannot vote for your own drink.');
        var v = { drink: t.id, by: me.id, guess: String(req.guess || '') };
        CATS.forEach(function (c) { var n = Number(req[c]); if (!(n >= 1 && n <= 10) || n % 1) bad('Score taste, looks and creativity first.'); v[c] = n; });
        if (!find(P.hat, v.guess)) bad('Pick your guess for the secret ingredient.');
        db.votes = db.votes.filter(function (x) { return !(x.drink === t.id && x.by === me.id); });
        db.votes.push(v); break;
      case 'hatAdd':
        hostOnly();
        var nm = text(req.name, 24), fam = Number(req.fam);
        if (!nm) bad('Type an ingredient first.');
        if (!FAMILIES[fam]) bad('Pick a flavour family.');
        if (P.hat.some(function (h) { return h.name.toLowerCase() === nm.toLowerCase(); })) bad(nm + ' is already in the hat.');
        if (P.hat.length >= 60) bad('The hat is full.');
        P.hat.push({ id: 'x' + ctx.id(), name: nm, fam: fam }); break;
      case 'hatRemove':
        hostOnly();
        if (db.players.some(function (p) { return p.ingredient; })) bad('Drawing has started, so the hat is locked.');
        if (P.hat.length <= db.players.length + 1) bad('Keep more ingredients than players.');
        P.hat = P.hat.filter(function (h) { return h.id !== req.id; }); break;
      case 'kick':
        hostOnly();
        if (req.id === me.id) bad('The host has to stay.');
        if ((find(db.drinks, req.id) || {}).status !== 'mixing') bad('They have already served, so they have to stay in.');
        db.players = db.players.filter(function (p) { return p.id !== req.id; });
        db.drinks = db.drinks.filter(function (x) { return x.id !== req.id; });
        db.votes = db.votes.filter(function (x) { return x.by !== req.id; }); break;
      case 'finish':
        hostOnly();
        if (db.drinks.some(function (x) { return x.status === 'live'; })) bad('Reveal the drink on the bar first.');
        if (!db.drinks.some(function (x) { return x.status === 'revealed'; })) bad('No drinks have been judged yet.');
        P.phase = 'done'; break;
      case 'reopen': hostOnly(); P.phase = 'open'; break;
      case 'reset':
        hostOnly();
        db.party = null; db.players = []; db.drinks = []; db.votes = []; db.wall = [];
        return { ok: true, signedOut: true };
      default: bad('Unknown action.');
    }
    return { ok: true, state: view(db, me) };
  }
  return { handle: handle, empty: empty, GLASSES: GLASSES };
})();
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
