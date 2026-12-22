// node --test
const test = require('node:test'), assert = require('node:assert'), google = require('./server.js');
const PIC = 'data:image/jpeg;base64,/9j/4AAQ';
function party(n) {
  const G = google(), host = G.post({ action: 'create', name: 'Host', pin: '0012' }), code = host.state.party.code, T = [host.token];
  for (let i = 1; i < n; i++) T.push(G.post({ action: 'join', code, name: 'P' + i, pin: '1234' }).token);
  const st = i => G.post({ action: 'state', token: T[i] }).state;
  return { G, code, T, st, ids: st(0).players.map(p => p.id), do: (i, o) => G.post({ token: T[i], ...o }) };
}
test('six draws are all different and secret', () => {
  const g = party(6); for (let i = 0; i < 6; i++) assert(g.do(i, { action: 'draw' }).ok);
  const mine = g.T.map((_, i) => g.st(i).me.ingredient); assert.equal(new Set(mine).size, 6);
  const other = g.st(1); assert.equal(other.players[0].ingredient, undefined); assert.equal(other.drinks[0].ingredient, undefined);
  assert(!JSON.stringify(other).includes(g.T[0])); assert(!JSON.stringify(other).includes('"pin"'));
  assert(!g.do(0, { action: 'draw' }).ok); assert(g.do(0, { action: 'swap' }).ok); assert.notEqual(g.st(0).me.ingredient, mine[0]); assert(!g.do(0, { action: 'swap' }).ok);
});
test('a full game scores as the card says and survives a cold start', () => {
  const g = party(3), hat = g.st(0).party.hat, h = n => hat.find(x => x.name === n).id;
  for (let i = 0; i < 3; i++) g.do(i, { action: 'draw' });
  assert(!g.do(0, { action: 'serve' }).ok, 'needs a name');
  g.do(0, { action: 'drink', name: '=SUM(1)', about: "'quote é", photo: PIC }); assert(g.do(0, { action: 'serve' }).ok);
  assert.equal(g.st(1).drinks[0].name, '=SUM(1)');
  g.do(1, { action: 'drink', name: 'Two' }); assert(!g.do(1, { action: 'serve' }).ok, 'one drink at a time');
  const real = g.st(0).me.ingredient, fam = hat.find(x => x.id === real).fam, near = hat.find(x => x.fam === fam && x.id !== real).id;
  const v = { action: 'vote', drink: g.ids[0], taste: 8, looks: 7, creativity: 6 };
  assert(!g.do(0, { ...v, guess: real }).ok, 'no voting for yourself'); assert(!g.do(1, { ...v, taste: 11, guess: real }).ok); assert(!g.do(1, v).ok, 'needs a guess');
  g.do(1, { ...v, guess: near }); g.do(1, { ...v, guess: real }); g.do(2, { ...v, taste: 9, guess: near });
  assert.equal(g.st(2).drinks[0].ingredient, undefined); assert(!g.do(2, { action: 'reveal', drink: g.ids[0] }).ok); assert.equal(g.st(1).results, null);
  delete g.G.cache.db; // forget the cache so everything is read back from the Sheet
  assert(g.do(0, { action: 'reveal', drink: g.ids[0] }).ok);
  assert.equal(g.st(2).drinks[0].ingredient, real); assert.deepEqual(g.st(0).players.map(p => p.points), [1, 3, 1]);
  const pid = g.st(2).drinks[0].photo; assert.equal(g.do(2, { action: 'photos', ids: [pid, 'nope'] }).photos[pid], PIC);
  assert(!g.do(1, { action: 'finish' }).ok); const R = g.do(0, { action: 'finish' }).state.results;
  assert.equal(R.table[0].id, g.ids[0]); assert.equal(R.table[0].total, 8.5 + 7 + 6 + 1); assert(!g.do(1, { action: 'serve' }).ok);
  assert(g.do(0, { action: 'reset' }).ok); assert.equal(g.G.post({ action: 'peek', code: g.code }).exists, false); assert(g.do(1, { action: 'state' }).signedOut);
});
test('signing back in, wrong PINs, wrong codes, host tools', () => {
  const g = party(3), L = { action: 'login', code: g.code.toLowerCase(), id: g.ids[0] };
  assert.equal(g.G.post({ ...L, pin: '0012' }).token, g.T[0]); for (let i = 0; i < 5; i++) assert(!g.G.post({ ...L, pin: '9999' }).ok);
  assert.match(g.G.post({ ...L, pin: '0012' }).error, /Too many/); assert(!g.G.post({ action: 'join', code: 'NOPE', name: 'x', pin: '1111' }).ok); assert(!g.G.post({ action: 'create', name: 'x', pin: '1111' }).ok);
  assert(!g.do(1, { action: 'kick', id: g.ids[2] }).ok); assert(g.do(0, { action: 'kick', id: g.ids[2] }).ok); assert.equal(g.st(0).players.length, 2); delete g.G.cache.db; assert.equal(g.st(0).players.length, 2);
  assert(g.do(0, { action: 'hatAdd', name: 'Rooibos', fam: 5 }).ok); assert(!g.do(0, { action: 'hatAdd', name: 'rooibos', fam: 5 }).ok); assert(g.do(0, { action: 'hatRemove', id: 'h0' }).ok); g.do(1, { action: 'draw' }); assert(!g.do(0, { action: 'hatRemove', id: 'h1' }).ok);
});
test('recipes stay secret until the reveal, and the wall works after the end', () => {
  const g = party(3); for (let i = 0; i < 3; i++) g.do(i, { action: 'draw' });
  g.do(1, { action: 'drink', name: 'A', recipe: '50ml gin\n\n\n\nHoney', photo: PIC }); const pid = g.st(1).drinks[1].photo;
  assert.equal(g.st(1).drinks[1].recipe, '50ml gin\n\nHoney'); assert.deepEqual(g.do(2, { action: 'photos', ids: [pid] }).photos, {});
  g.do(1, { action: 'serve' }); assert.equal(g.st(2).drinks[1].recipe, undefined);
  g.do(2, { action: 'vote', drink: g.ids[1], taste: 5, looks: 5, creativity: 5, guess: 'h1' }); g.do(1, { action: 'reveal', drink: g.ids[1] }); assert(g.st(2).drinks[1].recipe);
  g.do(0, { action: 'finish' }); assert(g.do(1, { action: 'recipe', recipe: 'New' }).ok);
  assert(g.do(2, { action: 'wallAdd', photo: PIC, thumb: PIC, caption: '=hi' }).ok); assert(!g.do(2, { action: 'wallAdd', photo: 'javascript:1', thumb: PIC }).ok);
  delete g.G.cache.db; const w = g.st(1).wall[0]; assert.equal(w.caption, '=hi'); assert.equal(g.st(2).drinks[1].recipe, 'New');
  assert(!g.do(1, { action: 'wallRemove', id: w.id }).ok); assert(g.do(0, { action: 'wallRemove', id: w.id }).ok); assert.equal(g.st(1).wall.length, 0);
  delete g.G.cache.db; assert.equal(g.st(1).wall.length, 0);
});
test('the Sheet copy can rebuild the game, and serving takes one call', () => {
  const g = party(3); for (let i = 0; i < 3; i++) g.do(i, { action: 'draw' });
  assert(g.do(1, { action: 'serve', name: 'é'.repeat(40), about: '', recipe: '酒'.repeat(800), photo: PIC }).ok); assert.equal(g.st(2).drinks[1].name, 'é'.repeat(40));
  assert(!g.G.post({ action: 'sync', token: 'x' }).ok); assert(g.do(2, { action: 'sync' }).ok); assert.equal(g.G.books.B.getSheetByName('players').getLastRow(), 4);
  const before = g.st(1); for (const k in g.G.props) if (k.startsWith('db')) delete g.G.props[k]; delete g.G.cache.db;
  assert.deepEqual(g.st(1), before);
});
