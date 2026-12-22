// node --test
const test = require('node:test'), assert = require('node:assert'), backend = require('./server.js');
const PIC = 'data:image/jpeg;base64,/9j/4AAQ';
const open = []; test.after(() => Promise.all(open.map(G => G.mf.dispose())));
async function party(n) {
  const G = backend(); open.push(G);
  const host = await G.post({ action: 'create', name: 'Host', pin: '0012' }), code = host.state.party.code, T = [host.token];
  for (let i = 1; i < n; i++) T.push((await G.post({ action: 'join', code, name: 'P' + i, pin: '1234' })).token);
  const st = async i => (await G.post({ action: 'state', token: T[i] })).state;
  return { G, code, T, st, ids: (await st(0)).players.map(p => p.id), do: (i, o) => G.post({ token: T[i], ...o }) };
}
test('six draws are all different and secret', async () => {
  const g = (await party(6)); for (let i = 0; i < 6; i++) assert((await g.do(i, { action: 'draw' })).ok);
  const mine = []; for (let i = 0; i < 6; i++) mine.push((await g.st(i)).me.ingredient); assert.equal(new Set(mine).size, 6);
  const other = (await g.st(1)); assert.equal(other.players[0].ingredient, undefined); assert.equal(other.drinks[0].ingredient, undefined);
  assert(!JSON.stringify(other).includes(g.T[0])); assert(!JSON.stringify(other).includes('"pin"'));
  assert(!(await g.do(0, { action: 'draw' })).ok); assert((await g.do(0, { action: 'swap' })).ok); assert.notEqual((await g.st(0)).me.ingredient, mine[0]); assert(!(await g.do(0, { action: 'swap' })).ok);
});
test('a full game scores as the card says and survives a cold start', async () => {
  const g = (await party(3)), hat = (await g.st(0)).party.hat, h = n => hat.find(x => x.name === n).id;
  for (let i = 0; i < 3; i++) (await g.do(i, { action: 'draw' }));
  assert(!(await g.do(0, { action: 'serve' })).ok, 'needs a name');
  (await g.do(0, { action: 'drink', name: '=SUM(1)', about: "'quote é", photo: PIC })); assert((await g.do(0, { action: 'serve' })).ok);
  assert.equal((await g.st(1)).drinks[0].name, '=SUM(1)');
  (await g.do(1, { action: 'drink', name: 'Two' })); assert(!(await g.do(1, { action: 'serve' })).ok, 'one drink at a time');
  const real = (await g.st(0)).me.ingredient, fam = hat.find(x => x.id === real).fam, near = hat.find(x => x.fam === fam && x.id !== real).id;
  const v = { action: 'vote', drink: g.ids[0], taste: 8, looks: 7, creativity: 6 };
  assert(!(await g.do(0, { ...v, guess: real })).ok, 'no voting for yourself'); assert(!(await g.do(1, { ...v, taste: 11, guess: real })).ok); assert(!(await g.do(1, v)).ok, 'needs a guess');
  (await g.do(1, { ...v, guess: near })); (await g.do(1, { ...v, guess: real })); (await g.do(2, { ...v, taste: 9, guess: near }));
  assert.equal((await g.st(2)).drinks[0].ingredient, undefined); assert(!(await g.do(2, { action: 'reveal', drink: g.ids[0] })).ok); assert.equal((await g.st(1)).results, null);
  
  assert((await g.do(0, { action: 'reveal', drink: g.ids[0] })).ok);
  assert.equal((await g.st(2)).drinks[0].ingredient, real); assert.deepEqual((await g.st(0)).players.map(p => p.points), [1, 3, 1]);
  const pid = (await g.st(2)).drinks[0].photo; assert.equal((await g.do(2, { action: 'photos', ids: [pid, 'nope'] })).photos[pid], PIC);
  assert(!(await g.do(1, { action: 'finish' })).ok); const R = (await g.do(0, { action: 'finish' })).state.results;
  assert.equal(R.table[0].id, g.ids[0]); assert.equal(R.table[0].total, 8.5 + 7 + 6 + 1); assert(!(await g.do(1, { action: 'serve' })).ok);
  assert((await g.do(0, { action: 'reset' })).ok); assert.equal((await g.G.post({ action: 'peek', code: g.code })).exists, false); assert((await g.do(1, { action: 'state' })).signedOut);
});
test('signing back in, wrong PINs, wrong codes, host tools', async () => {
  const g = (await party(3)), L = { action: 'login', code: g.code.toLowerCase(), id: g.ids[0] };
  assert.equal((await g.G.post({ ...L, pin: '0012' })).token, g.T[0]); for (let i = 0; i < 5; i++) assert(!(await g.G.post({ ...L, pin: '9999' })).ok);
  assert.match((await g.G.post({ ...L, pin: '0012' })).error, /Too many/); assert(!(await g.G.post({ action: 'join', code: 'NOPE', name: 'x', pin: '1111' })).ok); assert(!(await g.G.post({ action: 'create', name: 'x', pin: '1111' })).ok);
  assert(!(await g.do(1, { action: 'kick', id: g.ids[2] })).ok); assert((await g.do(0, { action: 'kick', id: g.ids[2] })).ok); assert.equal((await g.st(0)).players.length, 2);  assert.equal((await g.st(0)).players.length, 2);
  assert((await g.do(0, { action: 'hatAdd', name: 'Rooibos', fam: 5 })).ok); assert(!(await g.do(0, { action: 'hatAdd', name: 'rooibos', fam: 5 })).ok); assert((await g.do(0, { action: 'hatRemove', id: 'h0' })).ok); (await g.do(1, { action: 'draw' })); assert(!(await g.do(0, { action: 'hatRemove', id: 'h1' })).ok);
});
test('recipes stay secret until the reveal, and the wall works after the end', async () => {
  const g = (await party(3)); for (let i = 0; i < 3; i++) (await g.do(i, { action: 'draw' }));
  (await g.do(1, { action: 'drink', name: 'A', recipe: '50ml gin\n\n\n\nHoney', photo: PIC })); const pid = (await g.st(1)).drinks[1].photo;
  assert.equal((await g.st(1)).drinks[1].recipe, '50ml gin\n\nHoney'); assert.deepEqual((await g.do(2, { action: 'photos', ids: [pid] })).photos, {});
  (await g.do(1, { action: 'serve' })); assert.equal((await g.st(2)).drinks[1].recipe, undefined);
  (await g.do(2, { action: 'vote', drink: g.ids[1], taste: 5, looks: 5, creativity: 5, guess: 'h1' })); (await g.do(1, { action: 'reveal', drink: g.ids[1] })); assert((await g.st(2)).drinks[1].recipe);
  (await g.do(0, { action: 'finish' })); assert((await g.do(1, { action: 'recipe', recipe: 'New' })).ok);
  assert((await g.do(2, { action: 'wallAdd', photo: PIC, thumb: PIC, caption: '=hi' })).ok); assert(!(await g.do(2, { action: 'wallAdd', photo: 'javascript:1', thumb: PIC })).ok);
   const w = (await g.st(1)).wall[0]; assert.equal(w.caption, '=hi'); assert.equal((await g.st(2)).drinks[1].recipe, 'New');
  assert(!(await g.do(1, { action: 'wallRemove', id: w.id })).ok); assert((await g.do(0, { action: 'wallRemove', id: w.id })).ok); assert.equal((await g.st(1)).wall.length, 0);
   assert.equal((await g.st(1)).wall.length, 0);
});
test('people saving at the same moment do not lose each other\'s work', async () => {
  const g = (await party(6)), all = Promise.all([0, 1, 2, 3, 4, 5].map(i => g.do(i, { action: 'draw' })));
  assert((await all).every(r => r.ok)); const mine = []; for (let i = 0; i < 6; i++) mine.push((await g.st(i)).me.ingredient);
  assert(mine.every(Boolean)); assert.equal(new Set(mine).size, 6);
  assert((await g.do(1, { action: 'serve', name: 'One call', about: '', recipe: 'x', photo: PIC })).ok); assert.equal((await g.st(2)).drinks[1].name, 'One call');
});
