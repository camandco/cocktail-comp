(function () {
'use strict';
var DEMO = !window.API_URL;
var $ = function (s) { return document.querySelector(s); };
var store = {
  get: function (k) { try { return JSON.parse(localStorage.getItem('cc.' + k)); } catch (e) { return null; } },
  set: function (k, v) { try { v == null ? localStorage.removeItem('cc.' + k) : localStorage.setItem('cc.' + k, JSON.stringify(v)); } catch (e) {} }
};
var S = null;                       // latest state from the server
var token = DEMO ? null : store.get('token');
var code = (new URLSearchParams(location.search).get('party') || (DEMO ? '' : store.get('code')) || '').toUpperCase();
var door = null;                    // what the sign-in screen knows
var tab = 'bar', busy = false, dirty = false, shaking = false, fresh = false, step = -1, armed = '', album = 'photos', big = null, sending = 0;
var F = (DEMO ? null : store.get('form')) || {}; // everything typed or picked but not yet sent
var photos = {};

/* ---------- talking to the backend ---------- */
var demoDb;
function demoCtx() {
  var rid = function () { return Math.random().toString(36).slice(2, 10); };
  return { id: rid, random: Math.random, now: Date.now, blocked: function () { return false; }, fail: function () {},
    savePhoto: function (d) { var i = rid(); photos[i] = d; return i; }, loadPhoto: function (i) { return photos[i]; }, removePhoto: function () {} };
}
function api(req) {
  req.token = token;
  if (DEMO) return new Promise(function (ok, no) {
    try { var r = JSON.parse(JSON.stringify(Engine.handle(demoDb, req, demoCtx()))); ok(r); } catch (e) { no(Object.assign(e, e.extra)); }
  });
  var stop = new AbortController(), timer = setTimeout(function () { stop.abort(); }, 40000);
  return fetch(API_URL, { method: 'POST', body: JSON.stringify(req), signal: stop.signal }).then(function (r) { return r.json(); })
    .catch(function () { throw new Error('No signal. Check your connection and try again.'); })
    .then(function (r) { if (!r.ok) throw Object.assign(new Error(r.error), r); return r; })
    .finally(function () { clearTimeout(timer); });
}
function take(r) {
  if (r.signedOut) return signOut();
  if (r.token) { token = r.token; if (!DEMO) store.set('token', token); }
  if (r.state) {
    var was = S && S.party.phase, changed = JSON.stringify(r.state) !== JSON.stringify(S);
    if (S && photos.local) { var n = by(r.state.drinks, r.state.me.id); if (n.photo && D(S.me.id) && D(S.me.id).photo === 'local') { keep(n.photo, photos.local); delete photos.local; } }
    S = r.state; keepCode(S.party.code);
    if (S.party.phase === 'done' && was !== 'done') { step = was ? 0 : 99; if (was) { tab = 'scores'; runFinale(); } }
    return changed;
  }
}
// "guess" shows the result at once. If the backend says no, everything goes back to how it was.
function act(req, done, guess) {
  if (busy) return;
  var undo = guess && { S: JSON.stringify(S), F: Object.assign({}, F), tab: tab };
  busy = true; if (guess) { guess(); done(); done = null; } draw(true);
  api(req).then(function (r) { busy = false; take(r); if (done) done(); draw(true); })
    .catch(function (e) { busy = false; if (undo) { S = JSON.parse(undo.S); F = undo.F; tab = undo.tab; saveForm(); } if (e.signedOut) signOut(); toast(e.message); draw(true); });
}
function poll() {
  if (DEMO || busy || !token || document.hidden) return;
  api({ action: 'state' }).then(function (r) { if (!busy && take(r)) draw(); }).catch(function (e) { if (e.signedOut) { signOut(); draw(true); } });
}
function signOut() { token = null; S = null; door = null; store.set('token', null); F = {}; saveForm(); if (DEMO) seedDemo(); else knock(); }
function keepCode(c) {
  code = c; if (DEMO) return;
  store.set('code', c);
  // Keeping the code in the address means the home screen icon opens the right party.
  if (new URLSearchParams(location.search).get('party') !== c) history.replaceState(null, '', '?party=' + c);
}
function knock() {
  api({ action: 'peek', code: code }).then(function (r) { door = r; if (r.valid) keepCode(code); draw(true); })
    .catch(function (e) { door = { error: e.message }; draw(true); });
}
function saveForm() { if (!DEMO) { var f = Object.assign({}, F); delete f.photo; delete f.pin; store.set('form', f); } }

/* ---------- small helpers ---------- */
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
function by(list, id) { return list.filter(function (x) { return x.id === id; })[0]; }
function P(id) { return by(S.players, id) || { name: 'Someone', color: '#C9C3E8', glass: 'martini' }; }
function D(id) { return by(S.drinks, id); }
function ing(id) { var h = by(S.party.hat, id); return h ? h.name : '?'; }
function names(ids) { var n = ids.map(function (i) { return esc(P(i).name); }); return n.length < 2 ? n.join('') : n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1]; }
function toast(m) { var t = $('#toast'); t.textContent = m; t.className = 'show'; clearTimeout(toast.t); toast.t = setTimeout(function () { t.className = ''; }, 3200); }
var SHAPES = {
  martini: ['M13.5 16H34.5L24 27Z', 'M8 10H40L24 27ZM24 27V41M15 41H33'],
  coupe: ['M9 16H39C37 23 31 26 24 26S11 23 9 16Z', 'M8 12H40C40 22 33 26 24 26S8 22 8 12ZM24 26V41M15 41H33'],
  highball: ['M14.6 17H33.4L32 41H16Z', 'M14 7H34L32 41H16Z'],
  rocks: ['M11.2 25H36.8L35 40H13Z', 'M10 16H38L35 40H13Z'],
  flute: ['M17.7 13H30.3C30.6 20 29 26.5 24 28C19 26.5 17.4 20 17.7 13Z', 'M18 6H30C31 18 30 26 24 28C18 26 17 18 18 6ZM24 28V41M17 41H31'],
  hurricane: ['M19 20H29C29 24 33 26 33 31C33 36 28 37 24 37S15 36 15 31C15 26 19 24 19 20Z', 'M16 6H32C32 14 29 16 29 20C29 24 33 26 33 31C33 36 28 37 24 37S15 36 15 31C15 26 19 24 19 20C19 16 16 14 16 6ZM24 37V42M16 42H32']
};
function glass(p, size, hollow) {
  var s = SHAPES[p.glass] || SHAPES.martini;
  return '<svg class="glass" aria-hidden="true" width="' + size + '" height="' + size + '" viewBox="0 0 48 48">' +
    (hollow ? '' : '<path d="' + s[0] + '" fill="' + p.color + '"/>') +
    '<path d="' + s[1] + '" fill="none" stroke="#F4F1FF" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>';
}
function icon(d) { return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="' + d + '"/></svg>'; }
function btn(label, a, cls, extra) { return '<button class="btn ' + (cls || '') + '" data-a="' + a + '" ' + (extra || '') + (busy ? ' disabled' : '') + '>' + label + '</button>'; }
// Asks "sure?" by changing the button on the first tap.
function sure(label, ask, a, extra) { var k = a + (extra || ''); return armed === k ? btn(ask, a, 'hot', extra) : btn(label, 'arm', 'alt', 'data-k="' + esc(k) + '"'); }
function photo(d) {
  if (!d.photo) return '<div class="nophoto">' + glass(P(d.id), 110) + '</div>';
  return pic(d.photo, 'photo', d.name || 'Cocktail') || '<div class="nophoto soft sm">Loading photo...</div>';
}
// Photos come from the backend in batches, and are kept on the phone so they only download once.
var want = [], fetching = false;
function pic(id, cls, alt) {
  if (photos[id]) return '<img class="' + cls + '" alt="' + esc(alt) + '" src="' + photos[id] + '">';
  if (photos[id] === undefined) { photos[id] = null; want.push(id); setTimeout(fetchPhotos, 30); }
  return '';
}
function shelfOf() { return !DEMO && window.caches ? caches.open('cc-photos') : Promise.reject(); }
function keep(id, data) { photos[id] = data; shelfOf().then(function (c) { return c.put('photo-' + id, new Response(data)); }).catch(function () {}); }
function fetchPhotos() {
  if (fetching || !want.length || !token) return;
  fetching = true; var ids = want.splice(0, 8);
  Promise.all(ids.map(function (id) { return shelfOf().then(function (c) { return c.match('photo-' + id); }).then(function (r) { return r && r.text(); }).then(function (t) { if (t) photos[id] = t; }).catch(function () {}); }))
    .then(function () { var need = ids.filter(function (id) { return !photos[id]; }); return need.length ? api({ action: 'photos', ids: need }) : { photos: {} }; })
    .then(function (r) { Object.keys(r.photos).forEach(function (id) { keep(id, r.photos[id]); }); })
    .catch(function () { setTimeout(function () { ids.forEach(function (id) { if (!photos[id]) delete photos[id]; }); draw(); }, 8000); })
    .then(function () { fetching = false; draw(); fetchPhotos(); });
}
function clock() {
  var s = Math.floor((new Date(2027, 0, 1) - Date.now()) / 1000);
  if (s <= 0) return 'Happy New Year!';
  var d = Math.floor(s / 86400), z = function (n) { return ('0' + n).slice(-2); };
  return (d ? d + 'd ' : '') + z(Math.floor(s / 3600) % 24) + ':' + z(Math.floor(s / 60) % 60) + ':' + z(s % 60);
}

/* ---------- screens ---------- */
function signIn() {
  var top = '<div class="col"><h1>Mystery<br>Ingredient<br><span class="pink">Cocktail Comp</span></h1><p class="soft">Draw a secret ingredient. Make a cocktail with it. See who can taste what it is.</p></div>';
  if (!door) return '<main>' + top + '<p class="soft">Opening the bar...</p></main>';
  if (door.error) return '<main>' + top + '<div class="card"><p>' + esc(door.error) + '</p>' + btn('Try again', 'retry') + '</div></main>';
  if (door.exists && !door.valid) return '<main>' + top + '<form class="card" data-f="code"><label>Party code' +
    '<input class="code" name="code" maxlength="4" autocomplete="off" autocapitalize="characters" value="' + esc(F.code) + '"></label>' +
    (code ? '<p class="pink sm">That code did not work. Check it with the host.</p>' : '<p class="soft sm">The host has it. It is also in the invite link.</p>') + '<button class="btn">Go to the party</button></form></main>';
  var who = F.who && by(door.players || [], F.who);
  var pin = '<label>' + (who ? 'Your PIN' : 'Choose a 4 digit PIN') + '<input name="pin" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" value="' + esc(F.pin) + '">' + '</label>';
  if (who) return '<main>' + top + '<form class="card" data-f="login"><div class="row">' + glass(who, 44) + '<h2>Hi ' + esc(who.name) + '</h2></div>' + pin +
    '<button class="btn"' + (busy ? ' disabled' : '') + '>Sign in</button><button type="button" class="link" data-a="who">That is not me</button></form></main>';
  var standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  return '<main>' + top + (standalone || DEMO ? '' : '<p class="soft sm">Tip: add this page to your home screen first, then join from there. ' + installHow() + '</p>') +
    '<form class="card" data-f="' + (door.exists ? 'join' : 'create') + '"><h2>' + (door.exists ? 'Join the party' : 'Set up the party') + '</h2>' +
    (door.exists ? '' : '<p class="soft sm">You are first in, so you will be the host.</p>') +
    '<label>Your name<input name="name" maxlength="16" autocomplete="off" value="' + esc(F.name) + '"></label>' +
    '<div class="lab">Your glass<div class="pick">' + Engine.GLASSES.map(function (g) {
      return '<button type="button" data-a="glass" data-v="' + g + '" aria-label="' + g + '" aria-pressed="' + (g === (F.glass || 'martini')) + '" class="' + (g === (F.glass || 'martini') ? 'on' : '') + '">' + glass({ glass: g, color: '#F5C451' }, 38) + '</button>'; }).join('') + '</div></div>' +
    pin + '<p class="soft sm">The PIN signs you back in on another phone. Don&#39;t use your bank PIN.</p><button class="btn"' + (busy ? ' disabled' : '') + '>' + (door.exists ? 'Join' : 'Create party') + '</button></form>' +
    (door.players && door.players.length ? '<section><h3>Already joined? Tap your name</h3><div class="chips">' + door.players.map(function (p) {
      return '<button class="chip" style="background:var(--card)" data-a="who" data-v="' + p.id + '">' + glass(p, 26) + esc(p.name) + '</button>'; }).join('') + '</div></section>' : '') + '</main>';
}
function installHow() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) ? 'In Safari, tap Share, then Add to Home Screen.' : 'In Chrome, tap the menu, then Add to Home screen.';
}

function voteCard(d) {
  var v = F.vote && F.vote.id === d.id ? F.vote : (F.vote = Object.assign({ id: d.id }, d.mine || {})), sent = d.mine && !F.editing;
  var maker = P(d.id), out = S.players.filter(function (p) { return p.id !== d.id && d.voted.indexOf(p.id) < 0; }).map(function (p) { return p.id; });
  var h = '<section><h2>On the bar now</h2><div class="card">' + photo(d) + '<div><h2>' + esc(d.name) + '</h2><p class="soft">by ' + esc(maker.name) + '</p></div>' + (d.about ? '<p>' + esc(d.about) + '</p>' : '');
  var waiting = '<p class="soft">' + (out.length ? 'Still to vote: ' + names(out) + '.' : 'All votes are in!') + '</p>';
  if (d.id === S.me.id) h += waiting + btn('Reveal the ingredient', 'reveal', out.length ? 'alt' : '', 'data-v="' + d.id + '"') + (d.voted.length ? '' : '<button class="link" data-a="unserve" data-v="' + d.id + '">Take it back off the bar</button>');
  else if (sent) {
    h += '<p><b class="gold">Your vote is in.</b> You guessed ' + esc(ing(d.mine.guess)) + '.</p>' + waiting + '<button class="link" data-a="edit">Change my vote</button>';
    if (S.party.host === S.me.id) h += sure('Reveal for ' + esc(maker.name), 'Tap again to reveal', 'reveal', 'data-v="' + d.id + '"');
  } else {
    h += [['taste', 'Taste', 'var(--gold)'], ['looks', 'Looks', 'var(--pink)'], ['creativity', 'Creativity', 'var(--teal)']].map(function (c) {
      var b = ''; for (var i = 1; i <= 10; i++) b += '<button type="button" data-a="score" data-c="' + c[0] + '" data-v="' + i + '" aria-label="' + c[1] + ' ' + i + '" aria-pressed="' + (v[c[0]] === i) + '" class="' + (i <= (v[c[0]] || 0) ? 'on' : '') + '">' + i + '</button>';
      return '<div class="lab"><div class="row"><span class="grow">' + c[1] + '</span><span>' + (v[c[0]] ? v[c[0]] + ' / 10' : '') + '</span></div><div class="score" style="--c:' + c[2] + '">' + b + '</div></div>'; }).join('');
    h += '<div class="lab">What is the secret ingredient?</div>' + S.party.families.map(function (f, n) {
      var l = S.party.hat.filter(function (x) { return x.fam === n; }); if (!l.length) return '';
      return '<div><div class="fam">' + f + '</div><div class="chips">' + l.map(function (x) { return '<button type="button" data-a="guess" data-v="' + x.id + '" aria-pressed="' + (v.guess === x.id) + '" class="' + (v.guess === x.id ? 'on' : '') + '">' + esc(x.name) + '</button>'; }).join('') + '</div></div>'; }).join('');
    h += btn(busy ? 'Sending...' : d.mine ? 'Save my vote' : 'Lock in my vote', 'vote', '', 'data-v="' + d.id + '"');
  }
  return h + '</div></section>';
}
function revealed(d) {
  return '<div class="card">' + photo(d) + '<div><h2>' + esc(d.name) + '</h2><p class="soft">by ' + esc(P(d.id).name) + '</p></div>' + (d.about ? '<p>' + esc(d.about) + '</p>' : '') +
    '<div class="reveal"><p class="sm">The secret ingredient was</p><p class="big">' + esc(ing(d.ingredient)) + '</p></div><div class="list">' +
    d.guesses.map(function (g) { return '<div class="row">' + glass(P(g.by), 28) + '<span class="grow">' + esc(P(g.by).name) + ' said ' + esc(ing(g.guess)) + '</span><span class="pts">+' + g.points + '</span></div>'; }).join('') + '</div></div>';
}
function bar() {
  var live = S.drinks.filter(function (d) { return d.status === 'live'; })[0], me = D(S.me.id), h = '<main><p class="count">Until midnight <b id="clock">' + clock() + '</b></p>';
  if (live) h += voteCard(live);
  else {
    var next = S.party.phase === 'done' ? ['The comp is done', 'See who won.', 'See the results', 'scores'] :
      !S.me.ingredient ? ['Your ingredient is waiting', 'Pick a slip from the hat. Don&#39;t tell anyone what you get.', 'Go to the hat', 'mine'] :
      me.status === 'mixing' ? ['The bar is open', 'Serve when your cocktail is ready. Voting opens as soon as you do.', 'Go to my cocktail', 'mine'] :
      S.drinks.every(function (d) { return d.status === 'revealed'; }) ? ['That was the last drink', 'The host can crown the winner now.', 'See the scores', 'scores'] : ['Waiting for the next drink', 'It will show up here when someone serves.', '', ''];
    h += '<section class="card"><h1 style="font-size:34px">' + next[0] + '</h1><p class="soft">' + next[1] + '</p>' + (next[2] ? btn(next[2], 'tab', '', 'data-v="' + next[3] + '"') : '') + '</section>';
  }
  var done = S.drinks.filter(function (d) { return d.status === 'revealed'; }).sort(function (a, b) { return b.at - a.at; });
  h += '<section><h2>The line-up</h2><div class="shelf">' + S.players.map(function (p) {
    var d = D(p.id), t = d.status === 'live' ? 'On the bar' : d.status === 'revealed' ? 'Served' : p.drawn ? 'Mixing' : 'Yet to draw';
    return '<div class="' + (d.status === 'mixing' ? 'wait' : '') + '">' + glass(p, 60, !p.drawn) + '<b>' + esc(p.name) + '</b><span class="soft">' + t + '</span></div>'; }).join('') + '</div></section>';
  if (S.players.length < 2) h += '<section class="card"><h3>Invite your friends</h3><p class="soft">Party code: <b class="gold">' + esc(S.party.code) + '</b></p>' + btn('Share the invite', 'share') + '</section>';
  if (done.length) h += '<section><h2>Tasted so far</h2>' + done.map(revealed).join('') + '</section>';
  return h + '</main>';
}
var HAT = '<svg viewBox="0 0 240 190" aria-hidden="true"><g stroke="#12102B" stroke-width="2"><path d="M80 62L92 14L124 22L114 66Z" fill="#FFF6DC"/><path d="M116 60L132 6L160 18L146 66Z" fill="#7FE0D0"/><path d="M142 64L166 26L190 42L168 74Z" fill="#FF7A9C"/></g><ellipse cx="120" cy="62" rx="66" ry="14" fill="#0B0920"/><path d="M54 62C54 78 186 78 186 62L176 158H64Z" fill="#4A3FA0"/><path d="M60.500 124C90 136 150 136 179.500 124L177 148C150 160 90 160 63 148Z" fill="#F5C451"/><path d="M54 62C54 78 186 78 186 62" fill="none" stroke="#6E62CC" stroke-width="4"/><path d="M12 152C40 190 200 190 228 152C214 146 190 156 176 158C150 170 90 170 64 158C50 156 26 146 12 152Z" fill="#5B4FBA"/></svg>';
function mine() {
  var d = D(S.me.id), h = '<main>';
  if (!S.me.ingredient) return h + '<div class="col mid"><h1>Pick from the hat</h1><p class="soft">Hide your screen. ' + S.party.hat.length + ' ingredients went in and nobody gets the same one.</p></div>' +
    '<button class="hat ' + (shaking ? 'shake' : '') + '" data-a="draw" aria-label="Draw an ingredient"' + (shaking || busy ? ' disabled' : '') + '>' + HAT + '</button>' + btn(shaking ? 'Shuffling...' : 'Draw my ingredient', 'draw', '', shaking ? 'disabled' : '') + '</main>';
  h += '<section class="mid"><h2>Your secret ingredient</h2><button class="slip ' + (fresh ? 'up' : '') + '" id="slip" aria-label="Hold to peek at your ingredient"><span id="secret">Hold to peek</span></button>' +
    (d.status === 'mixing' && !S.me.swapped ? sure('Swap it (one chance)', 'Sure? You can&#39;t get it back', 'swap') : '') + '</section>';
  if (d.status !== 'mixing') return h + '<section>' + (d.status === 'live' ? '<h2>Your drink is on the bar</h2><p class="soft">See who has voted on the Bar tab.</p>' + btn('Go to the bar', 'tab', '', 'data-v="bar"') : '<h2>Your cocktail</h2>' + revealed(d) + '<form class="card" data-f="recipe"><label>Recipe<textarea name="recipe" rows="5" maxlength="800">' + esc(F.recipe == null ? d.recipe : F.recipe) + '</textarea></label><button class="btn"' + (busy ? ' disabled' : '') + '>Save to the recipe book</button></form>') + '</section></main>';
  var name = F.name2 == null ? d.name : F.name2, about = F.about == null ? d.about : F.about;
  return h + '<form class="card" data-f="drink"><h2>Your cocktail</h2><label>Name<input name="name2" maxlength="40" autocomplete="off" placeholder="The Midnight Naartjie" value="' + esc(name) + '"></label>' +
    '<label>Description (no spoilers)<textarea name="about" rows="2" maxlength="160" placeholder="What is the story?">' + esc(about) + '</textarea></label>' +
    '<label>Recipe<textarea name="recipe" rows="4" maxlength="800" placeholder="50ml gin&#10;A squeeze of lemon&#10;Shake with ice">' + esc(F.recipe == null ? d.recipe : F.recipe) + '</textarea></label><p class="soft sm">Your recipe stays hidden until the reveal. You can add it later too.</p>' +
    '<div class="lab">Photo' + (F.photo ? '<img class="photo" alt="Your cocktail" src="' + F.photo + '">' : d.photo ? photo(d) : '') +
    '<label class="btn alt" style="display:grid;place-items:center" for="file">' + (F.photo || d.photo ? 'Change photo' : 'Add a photo') + '</label><input class="hide" type="file" id="file" accept="image/*"></div>' +
    '<button class="btn alt"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Saving...' : 'Save for later') + '</button>' + btn(busy ? 'One moment...' : 'Serve it now', 'serve', '', 'type="button"') + '<p class="soft sm">Pour everyone a taster before you tap Serve.</p></form></main>';
}
function scores() {
  var h = '<main>', host = S.party.host === S.me.id;
  if (S.results) {
    var T = S.results.table, n = T.length, shown = step >= n ? n : step, last = T[n - 1];
    h += '<div class="mid"><h1>The results</h1></div>';
    if (shown >= n) {
      var win = T.filter(function (r) { return r.rank === 1; }).map(function (r) { return r.id; });
      h += '<div class="crown pop">' + glass(Object.assign({}, P(win[0]), { color: '#F5C451' }), 96) + '<p><b>Mixologist of 2027</b></p><h1>' + names(win) + '</h1><p>' + T[0].total + ' points</p></div>';
    } else h += '<p class="mid soft">Counting the votes...</p>';
    h += '<div class="list">' + T.map(function (r, i) {
      if (i < n - shown) return '<div class="row soft"><span class="pts">' + r.rank + '</span><span class="grow">...</span></div>';
      return '<div class="pop"><div class="row"><span class="pts">' + r.rank + '</span>' + glass(P(r.id), 34) + '<b class="grow">' + esc(P(r.id).name) + '</b><span class="pts">' + r.total + '</span></div><p class="soft sm">' +
        (r.served ? 'Taste ' + r.taste + ', looks ' + r.looks + ', creativity ' + r.creativity : 'Did not serve') + ', guesses +' + r.guess + (r.served ? ', guessed by others +' + r.maker : '') + '</p></div>'; }).join('') + '</div>';
    if (shown >= n) {
      if (n > 1 && last.total < T[0].total) h += '<div class="card"><h3>On breakfast duty for New Year&#39;s Day</h3><p>' + names(T.filter(function (r) { return r.rank === last.rank; }).map(function (r) { return r.id; })) + '</p></div>';
      h += '<section><h2>Awards</h2><div class="list">' + S.results.awards.map(function (a) { return '<div class="row"><div class="grow"><b>' + a.title + '</b><p class="soft">' + names(a.ids) + '</p></div><span class="gold">' + a.value + '</span></div>'; }).join('') + '</div></section>' + btn('Play the results again', 'replay', 'alt');
    }
    return h + '</main>';
  }
  var L = S.players.slice().sort(function (a, b) { return b.points - a.points; }), left = S.drinks.filter(function (d) { return d.status === 'mixing'; }).length;
  h += '<div class="col"><h1>Scores so far</h1><p class="soft">These are guessing points only. The votes for taste, looks and creativity stay sealed until the end.</p></div><div class="list">' +
    L.map(function (p) { return '<div class="row">' + glass(p, 34) + '<b class="grow">' + esc(p.name) + '</b><span class="pts">' + p.points + '</span></div>'; }).join('') + '</div>';
  if (host) h += S.drinks.some(function (d) { return d.status === 'revealed'; }) ? '<section class="card"><h3>Ready for the big moment?</h3><p class="soft">' + (left ? left + (left > 1 ? ' people have' : ' person has') + ' not served yet.' : 'Every drink is in.') + '</p>' + sure('Crown the winner', 'Tap again to open the votes', 'finish') + '</section>' : '';
  return h + '</main>';
}
function albumTab() {
  var h = '<main><h1>The album</h1><div class="seg">' + [['photos', 'Photo wall'], ['recipes', 'Recipe book']].map(function (t) { return '<button data-a="album" data-v="' + t[0] + '" aria-pressed="' + (album === t[0]) + '" class="' + (album === t[0] ? 'on' : '') + '">' + t[1] + '</button>'; }).join('') + '</div>';
  if (album === 'photos') {
    var W = S.wall.slice().reverse();
    h += '<section><label class="btn" for="wall">' + (sending ? 'Adding ' + sending + (sending > 1 ? ' photos...' : ' photo...') : 'Add photos') + '</label><input class="hide" type="file" id="wall" accept="image/*" multiple' + (sending ? ' disabled' : '') + '>' +
      (W.length ? '<div class="wall">' + W.map(function (w) { return '<button data-a="open" data-v="' + w.id + '" aria-label="Open photo by ' + esc(P(w.by).name) + '">' + pic(w.thumb, '', w.caption || 'Photo by ' + P(w.by).name) + '</button>'; }).join('') + '</div>' : '<p class="soft">No photos yet. Everyone can add as many as they like, all night.</p>') + '</section>';
  } else {
    var R = S.drinks.filter(function (d) { return d.status === 'revealed'; });
    h += R.length ? R.map(function (d) {
      return '<article class="card">' + photo(d) + '<div><h2>' + esc(d.name) + '</h2><p class="soft">by ' + esc(P(d.id).name) + '. Secret ingredient: ' + esc(ing(d.ingredient)) + '</p></div>' +
        (d.recipe ? '<p class="recipe">' + esc(d.recipe) + '</p>' : '<p class="soft">' + (d.id === S.me.id ? 'You have not added your recipe yet.' : 'No recipe yet. Give ' + esc(P(d.id).name) + ' a nudge.') + '</p>') +
        (d.id === S.me.id ? btn(d.recipe ? 'Edit my recipe' : 'Add my recipe', 'tab', 'alt', 'data-v="mine"') : '') + '</article>'; }).join('') : '<p class="soft">Recipes land here after each drink is revealed.</p>';
  }
  return h + '</main>';
}
function viewer() {
  var w = by(S.wall, big); if (!w) { big = null; return ''; }
  var full = pic(w.photo, '', w.caption || 'Photo') || pic(w.thumb, '', w.caption || 'Photo'), own = w.by === S.me.id || S.party.host === S.me.id;
  return '<div class="viewer" role="dialog" aria-modal="true" aria-label="Photo"><div class="frame">' + full + '</div><p><b>' + esc(P(w.by).name) + '</b>' + (w.caption ? ' ' + esc(w.caption) : '') + '</p>' + (S.wall.length > 1 ? '<div class="row">' + btn('Newer', 'step', 'alt', 'data-v="1"') + btn('Older', 'step', 'alt', 'data-v="-1"') + '</div>' : '') +
    '<div class="row">' + (DEMO ? '' : btn('Save', 'save', 'alt')) + (own ? sure('Delete', 'Sure?', 'wallRemove', 'data-v="' + w.id + '"') : '') + btn('Close', 'close') + '</div></div>';
}
function party() {
  var host = S.party.host === S.me.id, drawn = S.players.some(function (p) { return p.drawn; });
  var h = '<main><h1>The party</h1><section class="card"><div class="row"><span class="grow">Party code</span><span class="big gold" style="font-size:30px;letter-spacing:.12em">' + esc(S.party.code) + '</span></div>' + btn('Share the invite', 'share') + '<p class="soft sm">' + installHow() + '</p></section>' +
    '<section><h2>How it works</h2><div class="list"><p>Draw a secret ingredient from the hat. Tell no one.</p><p>Make a cocktail for the group with it as the star.</p><p>Give it a fun name, add a photo and serve it up.</p><p>Everyone tastes, votes and guesses. Then reveal!</p></div></section>' +
    '<section><h2>Points</h2><div class="list">' + [['Guess the ingredient', '+3'], ['Close guess, same flavour family', '+1'], ['Maker, per person who guesses right', '+1'], ['Taste, average vote', '/10'], ['Looks, average vote', '/10'], ['Creativity, average vote', '/10']].map(function (r) {
      return '<div class="row"><span class="grow">' + r[0] + '</span><span class="pts">' + r[1] + '</span></div>'; }).join('') + '</div><p>Highest score is crowned Mixologist of 2027. Lowest score makes breakfast on New Year&#39;s Day.</p></section>';
  h += '<section><h2>In the hat</h2><p class="soft">' + (host ? drawn ? 'You can still add ingredients. Removing is locked now that people have drawn.' : 'Tap one to take it out. Remove anything you can&#39;t get, or that someone is allergic to.' : 'Allergic to something? Tell the host before anyone draws.') + '</p>' + S.party.families.map(function (f, n) {
    var l = S.party.hat.filter(function (x) { return x.fam === n; }); if (!l.length) return '';
    return '<div><div class="fam">' + f + '</div><div class="chips">' + l.map(function (x) { return host && !drawn ? '<button style="background:var(--card)" data-a="hatRemove" data-v="' + x.id + '" aria-label="Remove ' + esc(x.name) + '">' + esc(x.name) + ' <span aria-hidden="true">&times;</span></button>' : '<span class="chip" style="background:var(--card)">' + esc(x.name) + '</span>'; }).join('') + '</div></div>'; }).join('');
  if (host) h += '<form class="card" data-f="hatAdd"><label>Add an ingredient<input name="item" maxlength="24" autocomplete="off" value="' + esc(F.item) + '"></label><label>Flavour family<select name="fam">' + S.party.families.map(function (f, n) { return '<option value="' + n + '"' + (Number(F.fam || 0) === n ? ' selected' : '') + '>' + f + '</option>'; }).join('') + '</select></label><button class="btn"' + (busy ? ' disabled' : '') + '>Add to the hat</button></form>';
  h += '</section>';
  if (host) {
    var can = S.players.filter(function (p) { return p.id !== S.me.id && D(p.id).status === 'mixing'; });
    h += '<section><h2>Host tools</h2>' + (S.party.phase === 'done' ? btn('Reopen the comp', 'reopen', 'alt') : '') +
      (S.party.phase === 'done' ? '' : can.map(function (p) { return sure('Remove ' + esc(p.name), 'Tap again to remove ' + esc(p.name), 'kick', 'data-v="' + p.id + '"'); }).join('')) +
      sure('Start over', 'This wipes everything. Tap again', 'reset') + '</section>';
  }
  return h + (DEMO ? '' : btn('Sign out on this phone', 'out', 'alt')) + '</main>';
}

function draw(force) {
  var f = document.activeElement;
  if (!force && f && /INPUT|TEXTAREA|SELECT/.test(f.tagName)) { dirty = true; return; }
  dirty = false;
  var name = f && f.name, at = name && f.selectionStart, y = scrollY, h = '';
  if (DEMO && S) h += '<div class="demo"><span><b>Demo.</b> Nothing is saved and the friends are made up. Switch players to see each side.</span><select id="as" aria-label="Play as">' + S.players.map(function (p) { return '<option value="' + p.id + '"' + (p.id === S.me.id ? ' selected' : '') + '>Playing as ' + esc(p.name) + '</option>'; }).join('') + '</select></div>';
  if (!S) h += token ? '<main class="boot">Opening the bar...</main>' : signIn();
  else {
    h += { bar: bar, mine: mine, scores: scores, album: albumTab, party: party }[tab]();
    var L = S.drinks.filter(function (d) { return d.status === 'live'; })[0], dot = L && L.id !== S.me.id && !L.mine;
    h += '<nav aria-label="Main"><div>' + [['bar', 'Bar', 'M4 5h16l-8 9zM12 14v6M8 20h8'], ['mine', 'My drink', 'M6 4h12l-1.500 16h-9zM6.600 10h10.800M14 4l2-3'], ['scores', 'Scores', 'M5 20V11h4v9M10 20V5h4v15M15 20v-6h4v6M3 20h18'], ['album', 'Album', 'M4 4h16v16H4zM4 16l5-5 4 4 3-3 4 4M15 8.500h.01'], ['party', 'Party', 'M9 11a3.500 3.500 0 1 0 0-7a3.500 3.500 0 0 0 0 7M2.500 20c0-4 3-6 6.500-6s6.500 2 6.500 6M16 4.500a3.500 3.500 0 0 1 0 6.500M18 14.500c2.200.8 3.500 2.700 3.500 5.500']].map(function (t) {
      return '<button data-a="tab" data-v="' + t[0] + '"' + (tab === t[0] ? ' aria-current="page"' : '') + '>' + icon(t[2]) + t[1] + (t[0] === 'bar' && dot ? '<i></i>' : '') + '</button>'; }).join('') + '</div></nav>';
    if (big) h += viewer();
  }
  $('#app').innerHTML = h; fresh = false;
  if (name) { var e = $('[name="' + name + '"]'); if (e) { e.focus({ preventScroll: true }); try { e.setSelectionRange(at, at); } catch (x) {} } }
  scrollTo(0, y);
}

/* ---------- actions ---------- */
function go(t) { tab = t; big = null; armed = ''; draw(true); scrollTo(0, 0); }
function saveDrink(serve) {
  var d = D(S.me.id), pic1 = F.photo, req = { action: serve ? 'serve' : 'drink', name: F.name2 == null ? d.name : F.name2, about: F.about == null ? d.about : F.about, recipe: F.recipe == null ? d.recipe : F.recipe, photo: F.photo || '' };
  if (!req.name.trim() && serve) return toast('Give your cocktail a name first.');
  act(req, function () {
    ['recipe', 'name2', 'about', 'photo'].forEach(function (k) { delete F[k]; }); saveForm();
    if (serve) { tab = 'bar'; setTimeout(function () { scrollTo(0, 0); }, 0); }
    toast(serve ? 'Your drink is on the bar' : 'Saved');
  }, function () {
    var m = D(S.me.id); m.name = req.name; m.about = req.about; m.recipe = req.recipe;
    if (pic1) { photos.local = pic1; m.photo = 'local'; }
    if (serve) m.status = 'live';
  });
}
var A = {
  tab: function (e) { go(e.v); }, retry: function () { door = null; draw(true); knock(); },
  arm: function (e) { armed = e.k; draw(true); clearTimeout(A.t); A.t = setTimeout(function () { if (armed) { armed = ''; draw(); } }, 4000); },
  who: function (e) { F.who = e.v || ''; F.pin = ''; draw(true); }, glass: function (e) { F.glass = e.v; draw(true); },
  draw: function () {
    if (busy) return;
    shaking = true; draw(true);
    // Ask for the ingredient while the hat is still shaking.
    var pause = new Promise(function (ok) { setTimeout(ok, matchMedia('(prefers-reduced-motion:reduce)').matches ? 0 : 1500); });
    busy = true;
    Promise.all([api({ action: 'draw' }), pause]).then(function (r) { busy = shaking = false; take(r[0]); fresh = true; draw(true); })
      .catch(function (e) { busy = shaking = false; if (e.signedOut) signOut(); toast(e.message); draw(true); });
  },
  swap: function () { act({ action: 'swap' }, function () { fresh = true; toast('Swapped. Hold to peek.'); }); },
  score: function (e) { F.vote[e.c] = Number(e.v); saveForm(); draw(true); }, guess: function (e) { F.vote.guess = e.v; saveForm(); draw(true); },
  edit: function () { F.editing = true; draw(true); },
  vote: function (e) {
    var v = F.vote, ready = v.taste && v.looks && v.creativity;
    if (!ready || !v.guess) return toast(ready ? 'Pick your guess for the secret ingredient.' : 'Score taste, looks and creativity first.');
    act(Object.assign({ action: 'vote', drink: e.v }, v, { id: undefined }), function () { F.editing = false; F.vote = null; saveForm(); toast('Vote locked in'); },
      function () { var d = D(e.v); d.mine = { taste: v.taste, looks: v.looks, creativity: v.creativity, guess: v.guess }; if (d.voted.indexOf(S.me.id) < 0) d.voted.push(S.me.id); });
  },
  serve: function () { saveDrink(true); },
  unserve: function (e) { act({ action: 'unserve', drink: e.v }); },
  reveal: function (e) { act({ action: 'reveal', drink: e.v }, function () { party_(); }); },
  finish: function () { act({ action: 'finish' }); }, reopen: function () { act({ action: 'reopen' }); }, reset: function () { act({ action: 'reset' }, function () { tab = 'bar'; }); },
  kick: function (e) { act({ action: 'kick', id: e.v }); }, hatRemove: function (e) { act({ action: 'hatRemove', id: e.v }); },
  album: function (e) { album = e.v; draw(true); }, open: function (e) { big = e.v; draw(true); }, close: function () { big = null; draw(true); },
  step: function (e) { var i = S.wall.map(function (w) { return w.id; }).indexOf(big), n = S.wall.length; big = S.wall[(i + Number(e.v) + n) % n].id; draw(true); },
  wallRemove: function (e) { act({ action: 'wallRemove', id: e.v }, function () { big = null; toast('Photo removed'); }, function () { S.wall = S.wall.filter(function (w) { return w.id !== e.v; }); }); },
  save: function () {
    var w = by(S.wall, big), data = photos[w.photo]; if (!data) return toast('Still loading, one moment.');
    var raw = atob(data.split(',')[1]), u = new Uint8Array(raw.length); for (var i = 0; i < raw.length; i++) u[i] = raw.charCodeAt(i);
    var file = new File([u], 'cocktail-comp-' + w.id + '.jpg', { type: 'image/jpeg' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) return navigator.share({ files: [file] }).catch(function () {});
    var l = document.createElement('a'); l.href = URL.createObjectURL(file); l.download = file.name; l.click();
  },
  replay: function () { step = 0; runFinale(); draw(true); scrollTo(0, 0); }, out: function () { signOut(); draw(true); },
  share: function () {
    var url = location.origin + location.pathname + '?party=' + S.party.code, msg = 'You are in for the New Year\'s Eve cocktail comp. Join here and draw your secret ingredient:';
    if (navigator.share && !DEMO) navigator.share({ text: msg, url: url }).catch(function () {});
    else if (navigator.clipboard) navigator.clipboard.writeText(msg + ' ' + url).then(function () { toast('Invite copied'); }, function () { toast('Party code: ' + S.party.code); });
    else toast('Party code: ' + S.party.code);
  }
};
var SEND = {
  code: function () { code = (F.code || '').trim().toUpperCase(); door = null; draw(true); knock(); },
  login: function () { act({ action: 'login', code: code, id: F.who, pin: F.pin }, function () { F = {}; }); },
  join: function () { act({ action: 'join', code: code, name: F.name, pin: F.pin, glass: F.glass }, function () { F = {}; tab = 'mine'; }); },
  create: function () { act({ action: 'create', name: F.name, pin: F.pin, glass: F.glass }, function () { F = {}; tab = 'party'; }); },
  drink: function () { saveDrink(); },
  recipe: function () { var d = D(S.me.id); act({ action: 'recipe', recipe: F.recipe == null ? d.recipe : F.recipe }, function () { delete F.recipe; saveForm(); toast('Recipe saved'); }); },
  hatAdd: function () { act({ action: 'hatAdd', name: F.item, fam: F.fam || 0 }, function () { F.item = ''; toast('Added to the hat'); }); }
};
document.addEventListener('click', function (ev) {
  var b = ev.target.closest('[data-a]'); if (!b || b.disabled) return;
  ev.preventDefault(); var a = b.dataset.a; if (a !== 'arm') armed = ''; A[a](b.dataset);
});
document.addEventListener('submit', function (ev) { ev.preventDefault(); if (document.activeElement) document.activeElement.blur(); SEND[ev.target.dataset.f](); });
document.addEventListener('input', function (ev) { if (ev.target.name) { F[ev.target.name] = ev.target.value; saveForm(); } });
document.addEventListener('focusout', function () { setTimeout(function () { if (dirty) draw(); }, 250); });
document.addEventListener('change', function (ev) {
  if (ev.target.id === 'as') { token = by(demoDb.players, ev.target.value).token; F = {}; api({ action: 'state' }).then(function (r) { take(r); draw(true); }); }
  if (ev.target.id === 'file' && ev.target.files[0]) shrink(ev.target.files[0], 1100).then(function (d) { F.photo = d; draw(true); }, function (e) { toast(e.message); });
  if (ev.target.id === 'wall' && ev.target.files.length) addWall([].slice.call(ev.target.files));
});
function shrink(file, max) {
  return new Promise(function (ok, no) {
    var url = URL.createObjectURL(file), im = new Image();
    im.onload = function () {
      var k = Math.min(1, max / Math.max(im.width, im.height)), c = document.createElement('canvas');
      c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(url); ok(c.toDataURL('image/jpeg', .8));
    };
    im.onerror = function () { no(new Error('That photo could not be opened. Try another one.')); };
    im.src = url;
  });
}
// Sends one photo at a time, so a weak signal loses at most one.
function addWall(files) {
  sending = files.length; draw(true); var failed = 0, why = '';
  files.reduce(function (p, f) {
    return p.then(function () { return Promise.all([shrink(f, 1500), shrink(f, 360)]); })
      .then(function (d) { return api({ action: 'wallAdd', photo: d[0], thumb: d[1] }).then(function (r) { var w = r.state.wall[r.state.wall.length - 1]; keep(w.photo, d[0]); keep(w.thumb, d[1]); take(r); }); })
      .catch(function (e) { failed++; why = e.message; if (e.signedOut) signOut(); }).then(function () { sending--; draw(true); });
  }, Promise.resolve()).then(function () { toast(failed ? failed + ' not added. ' + why : 'Added to the wall'); });
}
// Hold the slip to see your ingredient, let go to hide it.
function peek(on) { var s = $('#secret'); if (s && S) { s.className = on ? 'big' : ''; s.textContent = on ? ing(S.me.ingredient) : 'Hold to peek'; } }
document.addEventListener('pointerdown', function (e) { if (e.target.closest('#slip')) peek(true); });
['pointerup', 'pointercancel', 'blur'].forEach(function (n) { window.addEventListener(n, function () { peek(false); }); });
document.addEventListener('keydown', function (e) { if (e.target.id === 'slip' && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); peek(true); } });
document.addEventListener('keyup', function () { peek(false); });
document.addEventListener('contextmenu', function (e) { if (e.target.closest('#slip')) e.preventDefault(); });

function runFinale() {
  clearTimeout(runFinale.t); var n = S.results.table.length;
  runFinale.t = setTimeout(function () { if (!S || !S.results) return; step++; draw(); if (step >= n) party_(); else runFinale(); }, step === n - 1 ? 2600 : 1500);
}
function party_() {
  if (matchMedia('(prefers-reduced-motion:reduce)').matches) return;
  var c = document.createElement('canvas'); c.id = 'confetti'; c.width = innerWidth; c.height = innerHeight; document.body.appendChild(c);
  var g = c.getContext('2d'), col = ['#F5C451', '#FF7A9C', '#7FE0D0', '#B79CFF'], t0 = performance.now(), b = [];
  for (var i = 0; i < 120; i++) b.push({ x: Math.random() * c.width, y: -Math.random() * c.height * .6, v: 2.5 + Math.random() * 4, w: 5 + Math.random() * 7, r: Math.random() * 6, c: col[i % 4] });
  (function f(t) {
    g.clearRect(0, 0, c.width, c.height);
    b.forEach(function (p) { p.y += p.v; p.r += .08; g.save(); g.translate(p.x + Math.sin(p.r) * 12, p.y); g.rotate(p.r); g.fillStyle = p.c; g.fillRect(-p.w / 2, -p.w / 4, p.w, p.w / 2); g.restore(); });
    if (t - t0 < 4500) requestAnimationFrame(f); else c.remove();
  })(t0);
}

/* ---------- demo party ---------- */
function seedDemo() {
  demoDb = Engine.empty(); photos = {};
  var x = demoCtx(), call = function (t, r) { r.token = t; return Engine.handle(demoDb, r, x); };
  var host = Engine.handle(demoDb, { action: 'create', name: 'You', pin: '0000', glass: 'coupe' }, x), T = [host.token];
  ['Ava', 'Ben', 'Chloe', 'Dan', 'Emma'].forEach(function (n, i) { T.push(Engine.handle(demoDb, { action: 'join', code: demoDb.party.code, name: n, pin: '0000', glass: Engine.GLASSES[(i + 2) % 6] }, x).token); });
  for (var i = 1; i < 5; i++) call(T[i], { action: 'draw' });
  var ids = demoDb.players.map(function (p) { return p.id; });
  demoDb.players[1].ingredient = 'h0'; demoDb.players[2].ingredient = 'h4'; demoDb.players[3].ingredient = 'h12'; demoDb.players[4].ingredient = 'h20';
  function serve(n, name, about) { call(T[n], { action: 'drink', name: name, about: about }); call(T[n], { action: 'serve' }); }
  function vote(n, d, a, g) { call(T[n], { action: 'vote', drink: ids[d], taste: a[0], looks: a[1], creativity: a[2], guess: g }); }
  serve(1, 'Berry Bad Idea', 'Pink, fizzy and over too soon.');
  vote(0, 1, [8, 7, 6], 'h1'); vote(2, 1, [7, 8, 6], 'h0'); vote(3, 1, [9, 7, 7], 'h0'); vote(4, 1, [6, 8, 5], 'h8'); vote(5, 1, [8, 9, 7], 'h0');
  call(T[1], { action: 'reveal', drink: ids[1] });
  serve(2, 'Passion Project', 'Two weeks of planning, ten minutes of making.');
  vote(3, 2, [8, 6, 9], 'h4'); vote(4, 2, [7, 7, 8], 'h3');
  token = T[0]; take(call(T[0], { action: 'state' }));
}

/* ---------- start ---------- */
if (DEMO) { seedDemo(); draw(true); }
else if (token) { draw(true); api({ action: 'state' }).then(function (r) { take(r); draw(true); }).catch(function (e) { if (e.signedOut) { signOut(); draw(true); } else { token = null; door = { error: e.message }; draw(true); token = store.get('token'); } }); }
else { draw(true); knock(); }
A.retry = function () { if (token) location.reload(); else { door = null; draw(true); knock(); } };
setInterval(function () { var c = $('#clock'); if (c) c.textContent = clock(); }, 1000);
setInterval(poll, 4000);
document.addEventListener('visibilitychange', poll);
if ('serviceWorker' in navigator && !DEMO) navigator.serviceWorker.register('sw.js').catch(function () {});
})();
