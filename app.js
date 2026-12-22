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
var tab = 'bar', busy = false, dirty = false, shaking = false, fresh = false, step = -1, armed = '', album = 'photos', big = null, sending = 0, mood = null;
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
    tint(r.state.players);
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
  api({ action: 'peek', code: code }).then(function (r) { tint(r.players); door = r; if (r.valid) keepCode(code); draw(true); })
    .catch(function (e) { door = { error: e.message }; draw(true); });
}
function saveForm() { if (!DEMO) { var f = Object.assign({}, F); delete f.photo; delete f.pin; store.set('form', f); } }

/* ---------- small helpers ---------- */
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
function by(list, id) { return list.filter(function (x) { return x.id === id; })[0]; }
function P(id) { return by(S.players, id) || { name: 'Someone', color: '#C5BEDD', glass: 'martini' }; }
function D(id) { return by(S.drinks, id); }
function ing(id) { var h = by(S.party.hat, id); return h ? h.name : '?'; }
function names(ids) { var n = ids.map(function (i) { return esc(P(i).name); }); return n.length < 2 ? n.join('') : n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1]; }
function toast(m) { var t = $('#toast'); t.textContent = m; t.className = 'lg show'; clearTimeout(toast.t); toast.t = setTimeout(function () { t.className = 'lg'; }, 3200); }
// Saved games store the first colour of each line. The app shows the soft one, with a deeper shade for the drink itself.
var TINT = { '#F5C451': '#E6C3B1', '#FF7A9C': '#E5D5B0', '#7FE0D0': '#B5CDBF', '#B79CFF': '#E0BDC4', '#FF9D5C': '#B4C7DC', '#B7E36A': '#CAD1AE', '#7CC4FF': '#C5BEDD', '#F49BE8': '#DBC1D3' };
var DEEP = { '#E6C3B1': '#C98F72', '#E5D5B0': '#C9A763', '#B5CDBF': '#79A58D', '#E0BDC4': '#C48793', '#B4C7DC': '#7C9DC2', '#CAD1AE': '#9CA96D', '#C5BEDD': '#9789C2', '#DBC1D3': '#B588A7' };
function tint(list) { (list || []).forEach(function (p) { p.color = TINT[p.color] || p.color; }); }
function hue(p) { return '--c:' + p.color + ';--d:' + (DEEP[p.color] || '#8E8E93'); }
// Each glass: its outline, the drink, the rim, the drink's surface, where the stem starts, and a garnish.
var GLASS = {
  martini: { body: 'M12 18L48.500 60.500Q50 62 51.500 60.500L88 18Z', drink: 'M21 28L48.500 60Q50 61.500 51.500 60L79 28Z', rim: [18, 38, 4.6], top: [28, 29, 3.6], stem: 61,
    extra: '<path d="M27 2L68 50" stroke="#A9A49B" stroke-width="1.300"/><circle cx="45" cy="23" r="7" fill="url(#ol)"/><circle cx="57" cy="37" r="7" fill="url(#ol)"/><circle cx="48.500" cy="26" r="1.700" fill="#B9544C"/><circle cx="60.500" cy="40" r="1.700" fill="#B9544C"/>' },
  coupe: { body: 'M10 22C10 46 32 58 50 58S90 46 90 22Z', drink: 'M13 33C18 49 34 57 50 57S82 49 87 33Z', rim: [22, 40, 4.8], top: [33, 37, 4.2], stem: 57,
    extra: '<path d="M40 26C41 14 50 6 61 4" stroke="#7F8B62" stroke-width="1.300" fill="none"/><circle cx="39" cy="31" r="7.500" fill="url(#ch)"/><ellipse cx="36.500" cy="28" rx="2" ry="1.300" fill="#fff" opacity=".7"/>' },
  highball: { body: 'M26 14L30 104Q30.500 109 50 109T70 104L74 14Z', drink: 'M27 34L29.900 100Q30.500 105 50 105T70.100 100L73 34Z', rim: [14, 24, 3.4], top: [34, 23, 3.2],
    extra: '<path d="M50 98L63 0" stroke="#fff" stroke-width="3.400" opacity=".9"/><path d="M50 98L63 0" stroke="#8E8E93" stroke-width=".5" opacity=".6"/><circle cx="75" cy="15" r="13" fill="#EBD58A"/><circle cx="75" cy="15" r="11" fill="#FBF3D3"/><path d="M75 4.500V25.500M64.500 15H85.500M67.500 7.500L82.500 22.500M82.500 7.500L67.500 22.500" stroke="#EBD58A" stroke-width="1.600"/>' },
  rocks: { body: 'M16 44L21.500 103Q22.500 109 50 109T78.500 103L84 44Z', drink: 'M17.800 63L21.400 99Q22.500 105 50 105T78.600 99L82.200 63Z', rim: [44, 34, 4.6], top: [63, 32.2, 4.4],
    extra: '<rect x="35" y="55" width="25" height="25" rx="5" transform="rotate(-14 47 67)" fill="#fff" fill-opacity=".62" stroke="#fff" stroke-width="1"/><path d="M61 52C63 32 80 28 91 36C84 41 75 44 71 55Z" fill="#DFA986"/><path d="M64 51C67 36 80 32 88 36" stroke="#F3D3BE" stroke-width="1.500" fill="none"/>' },
  flute: { body: 'M36 8C34 40 36 58 50 64C64 58 66 40 64 8Z', drink: 'M35.300 22C34.600 44 38 58 50 63C62 58 65.400 44 64.700 22Z', rim: [8, 14, 2.3], top: [22, 14.7, 2.2], stem: 63,
    extra: '<g fill="#fff" opacity=".85"><circle cx="46" cy="52" r="1.500"/><circle cx="53" cy="45" r="2"/><circle cx="47" cy="37" r="2.300"/><circle cx="55" cy="31" r="1.700"/></g>' },
  hurricane: { body: 'M30 10C31 28 38 32 38 44C38 56 26 62 26 78C26 92 38 98 50 98S74 92 74 78C74 62 62 56 62 44C62 32 69 28 70 10Z', drink: 'M35.500 31C37.500 36 38 40 38 44C38 56 26.500 62 26.500 78C26.500 91 38 97 50 97S73.500 91 73.500 78C73.500 62 62 56 62 44C62 40 62.500 36 64.500 31Z', rim: [10, 20, 3], top: [31, 14.5, 2.4], stem: 97,
    extra: '<path d="M52 36L73 0" stroke="#A9A49B" stroke-width="1.300"/><path d="M52 0C60 -11 86 -5 91 15Z" fill="#E3B5B9"/><path d="M71.500 7.500L64 -4.500C70 -6 77 -4 82 1Z" fill="#F1D5D6"/>' }
};
function glass(p, size, hollow) {
  var g = GLASS[p.glass] || GLASS.martini, c = p.color, d = DEEP[c] || '#8E8E93', id = 'g' + d.slice(1), small = size < 50;
  function ring(a, fill, more) { return '<ellipse cx="50" cy="' + a[0] + '" rx="' + a[1] + '" ry="' + a[2] + '" fill="' + fill + '" ' + (more || '') + '/>'; }
  return '<svg class="glass" aria-hidden="true" fill="none" width="' + size + '" height="' + size * 1.24 + '" viewBox="0 -12 100 124"><defs>' +
    '<linearGradient id="' + id + '" x1="0" y1="0" x2="0" y2="1"><stop stop-color="' + c + '"/><stop offset="1" stop-color="' + d + '"/></linearGradient>' +
    '<linearGradient id="sh"><stop stop-color="#fff" stop-opacity=".85"/><stop offset=".28" stop-color="#fff" stop-opacity=".12"/><stop offset=".7" stop-color="#fff" stop-opacity=".08"/><stop offset="1" stop-color="#fff" stop-opacity=".6"/></linearGradient>' +
    '<radialGradient id="ol" cx=".35" cy=".3"><stop stop-color="#C3CC8E"/><stop offset="1" stop-color="#83914F"/></radialGradient><radialGradient id="ch" cx=".35" cy=".3"><stop stop-color="#D07F85"/><stop offset="1" stop-color="#94404A"/></radialGradient></defs>' +
    (g.stem ? '<path d="M50 ' + g.stem + 'V106" stroke="' + d + '" stroke-opacity=".42" stroke-width="' + (small ? 6 : 4) + '"/><path d="M49.500 ' + g.stem + 'V106" stroke="#fff" stroke-width="1.600" stroke-opacity=".9"/>' + ring([107, 21, 3.4], '#fff', 'fill-opacity=".7" stroke="' + d + '" stroke-opacity=".5" stroke-width="' + (small ? 3 : 1.2) + '"') : '') +
    '<path d="' + g.body + '" fill="#fff" fill-opacity=".34"/>' +
    (hollow ? '' : '<path d="' + g.drink + '" fill="url(#' + id + ')"/>' + ring(g.top, c, 'stroke="#fff" stroke-opacity=".6" stroke-width=".8"')) +
    (hollow || small ? '' : '<g stroke-linecap="round">' + g.extra + '</g>') +
    '<path d="' + g.body + '" fill="url(#sh)" fill-opacity=".6" stroke="' + d + '" stroke-opacity=".5" stroke-width="' + (small ? 3 : 1.2) + '" stroke-linejoin="round"/>' +
    ring(g.rim, '#fff', 'fill-opacity=".28" stroke="#fff" stroke-width="' + (small ? 2.4 : 1.3) + '"') + '</svg>';
}
// Big headings shrink just enough for their longest word to fit.
function fit(text, max) { var long = Math.max.apply(null, String(text).split(' ').map(function (w) { return w.length; })); return ' style="font-size:' + Math.max(24, Math.min(max, Math.floor(560 / long))) + 'px"'; }
// A drink: its photo, or its glass, with the name on a pane of glass.
function tile(d, wide) {
  var p = P(d.id);
  return '<div class="tile ' + (wide ? 'wide' : '') + '" style="' + hue(p) + '">' + (d.photo ? photo(d) : glass(p, wide ? 150 : 210)) + '<div class="cap lg"><h2>' + esc(d.name) + '</h2><p>by ' + esc(p.name) + '</p></div></div>';
}
function icon(d) { return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="' + d + '"/></svg>'; }
function btn(label, a, cls, extra) { return '<button class="btn ' + (cls || '') + '" data-a="' + a + '" ' + (extra || '') + (busy ? ' disabled' : '') + '>' + label + '</button>'; }
// Asks "sure?" by changing the button on the first tap.
function sure(label, ask, a, extra) { var k = a + (extra || ''); return armed === k ? btn(ask, a, 'hot', extra) : btn(label, 'arm', 'alt', 'data-k="' + esc(k) + '"'); }
function photo(d) {
  if (!d.photo) return '';
  return pic(d.photo, 'photo', d.name || 'Cocktail') || '<p class="soft sm">Loading photo...</p>';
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
  return (d ? d + (d > 1 ? ' days ' : ' day ') : '') + z(Math.floor(s / 3600) % 24) + ':' + z(Math.floor(s / 60) % 60) + ':' + z(s % 60) + ' to midnight';
}

/* ---------- screens ---------- */
function signIn() {
  mood = { color: '#E6C3B1', glass: F.glass || 'martini' };
  var top = '<header class="hero">' + glass(mood, 170) + '<h1>Mystery ingredient<br>cocktail comp</h1></header>', open = '<main>' + top;
  if (!door) return open + '<p class="soft mid">Opening the bar...</p></main>';
  if (door.error) return open + '<section class="panel"><p>' + esc(door.error) + '</p>' + btn('Try again', 'retry') + '</section></main>';
  if (door.exists && !door.valid) return open + '<form class="panel" data-f="code"><label>Party code' +
    '<input class="code" name="code" maxlength="4" autocomplete="off" autocapitalize="characters" value="' + esc(F.code) + '"></label>' +
    (code ? '<p class="err sm">That code did not work. Check it with the host.</p>' : '<p class="soft sm">Ask the host for it, or open the invite link they sent.</p>') + '<button class="btn">Continue</button></form></main>';
  var who = F.who && by(door.players || [], F.who);
  var pin = '<label>' + (who ? 'Your PIN' : 'Choose a 4 digit PIN') + '<input name="pin" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" value="' + esc(F.pin) + '">' + '</label>';
  if (who) { mood = who; return '<main><header class="hero">' + glass(who, 170) + '<h1' + fit(who.name, 34) + '>Hi ' + esc(who.name) + '</h1></header><form class="panel" data-f="login">' + pin +
    '<button class="btn"' + (busy ? ' disabled' : '') + '>Sign in</button><button type="button" class="link" data-a="who">I am not ' + esc(who.name) + '</button></form></main>'; }
  var standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  return open + '<form data-f="' + (door.exists ? 'join' : 'create') + '"><p class="soft mid">' + (door.exists ? 'Draw a secret ingredient, make a cocktail with it, and see who can taste what it is.' : 'You are first in, so you will be the host.') + '</p>' +
    '<div class="panel"><label>Your name<input name="name" maxlength="16" autocomplete="off" value="' + esc(F.name) + '"></label>' +
    '<div class="lab">Your glass<div class="pick">' + Engine.GLASSES.map(function (g) {
      return '<button type="button" data-a="glass" data-v="' + g + '" aria-label="' + g + '" aria-pressed="' + (g === (F.glass || 'martini')) + '" class="' + (g === (F.glass || 'martini') ? 'on' : '') + '">' + glass({ glass: g, color: '#E6C3B1' }, 34) + '</button>'; }).join('') + '</div></div>' +
    pin + '<p class="soft sm">You need this PIN to sign in on another phone. Don&#39;t use your bank PIN.</p><button class="btn"' + (busy ? ' disabled' : '') + '>' + (door.exists ? 'Join the party' : 'Set up the party') + '</button></div>' +
    (standalone || DEMO ? '' : '<p class="soft sm mid">Want it as an app? Add it to your home screen before you join. ' + installHow() + '</p>') + '</form>' +
    (door.players && door.players.length ? '<section><h2>Already joined?</h2><div class="panel list">' + door.players.map(function (p) {
      return '<button class="row" data-a="who" data-v="' + p.id + '">' + glass(p, 30) + '<span class="grow" style="text-align:left">' + esc(p.name) + '</span></button>'; }).join('') + '</div></section>' : '') + '</main>';
}
function installHow() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) ? 'In Safari, tap Share, then Add to Home Screen.' : 'In Chrome, tap the menu, then Add to Home screen.';
}

function voteCard(d) {
  var v = F.vote && F.vote.id === d.id ? F.vote : (F.vote = Object.assign({ id: d.id }, d.mine || {})), sent = d.mine && !F.editing;
  var maker = P(d.id), out = S.players.filter(function (p) { return p.id !== d.id && d.voted.indexOf(p.id) < 0; }).map(function (p) { return p.id; });
  mood = maker;
  var h = '<section>' + tile(d) + (d.about ? '<p class="mid" style="padding:6px 12px 0">' + esc(d.about) + '</p>' : '') + '</section><section style="' + hue(maker) + '">';
  var waiting = '<p class="soft mid">' + (out.length ? 'Still to vote: ' + names(out) + '.' : 'All votes are in.') + '</p>';
  if (d.id === S.me.id) h += '<div class="panel"><h2 class="mid">' + (out.length ? 'Everyone is tasting your drink' : 'Everyone has voted') + '</h2>' + waiting + btn('Reveal the ingredient', 'reveal', out.length ? 'alt' : '', 'data-v="' + d.id + '"') + (d.voted.length ? '' : '<button class="link" data-a="unserve" data-v="' + d.id + '">Take it back off the bar</button>') + '</div>';
  else if (sent) {
    h += '<div class="panel"><h2 class="mid">Your vote is in</h2><p class="mid">You guessed ' + esc(ing(d.mine.guess).toLowerCase()) + '.</p>' + waiting;
    if (S.party.host === S.me.id) h += sure('Reveal for ' + esc(maker.name), 'Tap again to reveal', 'reveal', 'data-v="' + d.id + '"');
    h += '<button class="link" data-a="edit">Change my vote</button></div>';
  } else {
    h += '<div class="panel">' + [['taste', 'Taste'], ['looks', 'Looks'], ['creativity', 'Creativity']].map(function (c) {
      var n = v[c[0]] || 0, b = ''; for (var i = 1; i <= 10; i++) b += '<button type="button" data-a="score" data-c="' + c[0] + '" data-v="' + i + '" aria-label="' + c[1] + ' ' + i + '" aria-pressed="' + (n === i) + '" class="' + (i <= n ? 'on' : '') + (i === n ? ' at' : '') + '">' + i + '</button>';
      return '<div class="lab">' + c[1] + '<div class="score">' + b + '</div></div>'; }).join('') + '</div></section><section><h2>What is the secret ingredient?</h2><div class="panel">' +
      hatMenu(function (x) { return '<button type="button" data-a="guess" data-v="' + x.id + '" aria-pressed="' + (v.guess === x.id) + '" class="' + (v.guess === x.id ? 'on' : '') + '">' + esc(x.name) + '</button>'; }) + '</div>' +
      btn(busy ? 'Sending...' : d.mine ? 'Save my vote' : 'Lock in my vote', 'vote', '', 'data-v="' + d.id + '"');
  }
  return h + '</section>';
}
// The ingredients, grouped by flavour family.
function hatMenu(each) {
  return S.party.families.map(function (f, n) {
    var l = S.party.hat.filter(function (x) { return x.fam === n; });
    return l.length ? '<div><div class="fam">' + f + '</div><div class="chips">' + l.map(each).join('') + '</div></div>' : ''; }).join('');
}
function revealed(d) {
  return '<article class="entry">' + tile(d, !d.photo) + '<div class="panel list"><div class="secret"><p class="soft sm">The secret ingredient was</p><p class="big">' + esc(ing(d.ingredient)) + '</p></div>' +
    d.guesses.map(function (g) { return '<div class="row"><span class="grow"><b>' + esc(P(g.by).name) + '</b> guessed ' + esc(ing(g.guess).toLowerCase()) + '</span><span class="pts">' + (g.points ? '+' : '') + g.points + '</span></div>'; }).join('') + '</div></article>';
}
function bar() {
  var live = S.drinks.filter(function (d) { return d.status === 'live'; })[0], me = D(S.me.id), h = '<main>';
  mood = P(S.me.id);
  if (live) h += '<p class="time" id="clock" style="margin-bottom:-14px">' + clock() + '</p>' + voteCard(live);
  else {
    var next = S.party.phase === 'done' ? ['That is a wrap', 'See who won.', 'See the results', 'scores'] :
      !S.me.ingredient ? ['Draw your ingredient', 'Don&#39;t tell anyone what you get.', 'Go to the hat', 'mine'] :
      me.status === 'mixing' ? ['The bar is open', 'Serve your drink and voting opens.', 'Go to my drink', 'mine'] :
      S.drinks.every(function (d) { return d.status === 'revealed'; }) ? ['That was the last drink', 'The host can crown the winner now.', 'See the scores', 'scores'] : ['Waiting for the next drink', 'It shows up here as soon as someone serves.', '', ''];
    h += '<header class="hero"><p class="time" id="clock">' + clock() + '</p>' + glass(mood, 170) + '<h1>' + next[0] + '</h1><p class="soft">' + next[1] + '</p>' + (next[2] ? '<div style="padding-top:12px;width:100%">' + btn(next[2], 'tab', '', 'data-v="' + next[3] + '"') + '</div>' : '') + '</header>';
  }
  var done = S.drinks.filter(function (d) { return d.status === 'revealed'; }).sort(function (a, b) { return b.at - a.at; });
  h += '<section><h2>At the bar</h2><div class="panel counter">' + S.players.map(function (p) {
    var d = D(p.id), t = d.status === 'live' ? 'Being tasted' : d.status === 'revealed' ? 'Served' : p.drawn ? 'Mixing' : 'Yet to draw';
    return '<div>' + glass(p, 62, !p.drawn) + '<b>' + esc(p.name) + '</b><span>' + t + '</span></div>'; }).join('') + '</div></section>';
  if (S.players.length < 2) h += '<section><h2>Invite your friends</h2><p class="soft">They join with the code <b>' + esc(S.party.code) + '</b>, which is already in the invite.</p>' + btn('Share the invite', 'share', 'alt') + '</section>';
  if (done.length) h += '<section style="gap:24px"><h2 style="margin-bottom:-12px">Tasted so far</h2>' + done.map(revealed).join('') + '</section>';
  return h + '</main>';
}
var HAT = '<svg viewBox="0 0 240 206" aria-hidden="true"><defs><linearGradient id="h1"><stop stop-color="#5B5B62"/><stop offset=".22" stop-color="#3A3A3F"/><stop offset=".75" stop-color="#2A2A2E"/><stop offset="1" stop-color="#4A4A50"/></linearGradient><linearGradient id="h2" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#6A6A72"/><stop offset="1" stop-color="#37373C"/></linearGradient><linearGradient id="h3" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#fff"/><stop offset="1" stop-color="#DEDCE0"/></linearGradient></defs><ellipse cx="120" cy="198" rx="66" ry="8" fill="#000" opacity=".12"/><ellipse cx="120" cy="76" rx="100" ry="21" fill="url(#h2)"/><ellipse cx="120" cy="75" rx="66" ry="13" fill="#17171A"/><g fill="url(#h3)"><rect x="80" y="18" width="32" height="66" rx="4" transform="rotate(-10 96 50)"/><rect x="134" y="26" width="32" height="60" rx="4" transform="rotate(16 150 56)"/><rect x="106" y="4" width="33" height="80" rx="4" transform="rotate(4 122 44)"/></g><path d="M54 77C54 92 186 92 186 77L174 184C172 199 68 199 66 184Z" fill="url(#h1)"/><path d="M56.500 100C84 113 156 113 183.500 100L181 122C156 134 84 134 59 122Z" style="fill:var(--d)" opacity=".85"/><path d="M20 76C20 90 65 98 120 98S220 90 220 76C214 85 190 88 186 77C182 90 58 90 54 77C50 88 26 85 20 76Z" fill="url(#h2)"/><path d="M22 79C34 91 78 96.500 120 96.500S206 91 218 79" fill="none" stroke="#fff" stroke-opacity=".28" stroke-width="1.200"/><path d="M72 128L78 180" stroke="#fff" stroke-opacity=".16" stroke-width="5" stroke-linecap="round"/></svg>';
function mine() {
  var d = D(S.me.id), h = '<main>'; mood = P(S.me.id);
  if (!S.me.ingredient) return h + '<header class="hero"><h1>Draw your ingredient</h1><p class="soft">' + S.party.hat.length + ' in the hat, and nobody gets the same one. Hide your screen.</p></header>' +
    '<button class="hat ' + (shaking ? 'shake' : '') + '" data-a="draw" aria-label="Draw an ingredient"' + (shaking || busy ? ' disabled' : '') + '>' + HAT + '</button>' + btn(shaking ? 'Shuffling...' : 'Draw my ingredient', 'draw', '', shaking ? 'disabled' : '') + '</main>';
  h += '<section><h1>Your ingredient</h1><button class="slip lg ' + (fresh ? 'up' : '') + '" id="slip" aria-label="Touch and hold to see your ingredient"><i aria-hidden="true">Something</i><span id="secret">Touch and hold to see it</span></button>' +
    (d.status === 'mixing' && !S.me.swapped ? sure('Swap it for another', 'Tap again to swap. You only get one', 'swap') : '') + '</section>';
  var recipe = '<label>Recipe<textarea name="recipe" rows="5" maxlength="800" placeholder="50ml gin&#10;A squeeze of lemon&#10;Shake with ice">' + esc(F.recipe == null ? d.recipe : F.recipe) + '</textarea></label>';
  if (d.status === 'live') return h + '<section class="panel"><h2 class="mid">Your drink is on the bar</h2><p class="soft mid">You can see who has voted there.</p>' + btn('Go to the bar', 'tab', '', 'data-v="bar"') + '</section></main>';
  if (d.status !== 'mixing') return h + revealed(d) + '<form class="panel" data-f="recipe">' + recipe + '<button class="btn"' + (busy ? ' disabled' : '') + '>Save to the recipe book</button></form></main>';
  var name = F.name2 == null ? d.name : F.name2, about = F.about == null ? d.about : F.about;
  return h + '<form data-f="drink"><h2>Your cocktail</h2><div class="panel"><label>Name<input name="name2" maxlength="40" autocomplete="off" placeholder="The Midnight Naartjie" value="' + esc(name) + '"></label>' +
    '<label>Description, no spoilers<textarea name="about" rows="2" maxlength="160" placeholder="What is the story?">' + esc(about) + '</textarea></label>' + recipe +
    '<p class="soft sm">Your recipe stays hidden until the reveal.</p>' +
    (F.photo ? '<img class="photo" alt="Your cocktail" src="' + F.photo + '">' : d.photo ? photo(d) : '') +
    '<label class="btn alt" for="file" style="font-size:17px;font-weight:600">' + (F.photo || d.photo ? 'Change photo' : 'Add a photo') + '</label><input class="hide" type="file" id="file" accept="image/*"></div>' +
    btn(busy ? 'One moment...' : 'Serve it now', 'serve', '', 'type="button"') + '<button class="btn alt"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Saving...' : 'Save for later') + '</button><p class="soft sm mid">Pour everyone a taster before you tap Serve.</p></form></main>';
}
function pour(n, most, p) { return '<div class="pour" style="' + hue(p) + '"><i style="width:' + (most ? Math.round(n / most * 100) : 0) + '%"></i></div>'; }
function scores() {
  var h = '<main>', host = S.party.host === S.me.id; mood = P(S.me.id);
  if (S.results) {
    var T = S.results.table, n = T.length, shown = step >= n ? n : step, low = T.filter(function (r) { return r.rank === T[n - 1].rank; }).map(function (r) { return r.id; });
    if (shown >= n) {
      var win = T.filter(function (r) { return r.rank === 1; }).map(function (r) { return r.id; });
      mood = P(win[0]);
      h += '<header class="hero winner">' + glass(mood, 210) + '<h1' + fit(win.map(function (i) { return P(i).name; }).join(' '), 48) + '>' + names(win) + '</h1><p>Mixologist of 2027, with ' + T[0].total + ' points</p></header>';
    } else h += '<header class="hero"><h1>Counting the votes</h1></header>';
    h += '<div class="panel list">' + T.map(function (r, i) {
      if (i < n - shown) return '<div class="row"><span class="rank">' + (i + 1) + '</span></div>';
      return '<div class="pop"><div class="row"><span class="rank">' + r.rank + '</span><b class="grow">' + esc(P(r.id).name) + '</b><span class="pts">' + r.total + '</span></div>' + pour(r.total, T[0].total, P(r.id)) + '<p class="soft" style="margin-top:8px;font-size:14px">' +
        (r.served ? 'Taste ' + r.taste + ', looks ' + r.looks + ', creativity ' + r.creativity : 'Did not serve') + ', guesses ' + r.guess + (r.served ? ', guessed by others ' + r.maker : '') + '</p></div>'; }).join('') + '</div>';
    if (shown >= n) {
      if (n > 1 && T[n - 1].total < T[0].total) h += '<section class="panel"><h2 class="mid">' + names(low) + (low.length > 1 ? ' make' : ' makes') + ' breakfast</h2><p class="soft mid">Lowest score cooks on New Year&#39;s Day.</p></section>';
      h += '<section><h2>Awards</h2><div class="panel list">' + S.results.awards.map(function (a) { return '<div class="row"><div class="grow"><b>' + names(a.ids) + '</b><p class="soft sm">' + a.title + '</p></div><span class="soft">' + a.value + '</span></div>'; }).join('') + '</div></section>' + btn('Play the results again', 'replay', 'alt');
    }
    return h + '</main>';
  }
  var L = S.players.slice().sort(function (a, b) { return b.points - a.points; }), most = L[0].points, left = S.drinks.filter(function (d) { return d.status === 'mixing'; }).length;
  h += '<section><h1>Scores</h1><p class="soft">Only guessing points for now. Votes for taste, looks and creativity stay sealed until the end.</p><div class="panel list">' +
    L.map(function (p) { return '<div><div class="row"><b class="grow">' + esc(p.name) + '</b><span class="pts">' + p.points + '</span></div>' + pour(p.points, most, p) + '</div>'; }).join('') + '</div></section>';
  if (host && S.drinks.some(function (d) { return d.status === 'revealed'; })) h += '<section class="panel"><h2 class="mid">Finish the comp</h2><p class="soft mid">' + (left ? left + (left > 1 ? ' people have' : ' person has') + ' not served yet.' : 'Every drink is in.') + '</p>' + sure('Crown the winner', 'Tap again to open the votes', 'finish') + '</section>';
  return h + '</main>';
}
function albumTab() {
  mood = P(S.me.id);
  var h = '<main style="gap:20px"><h1>Album</h1><div class="seg">' + [['photos', 'Photo wall'], ['recipes', 'Recipe book']].map(function (t) { return '<button data-a="album" data-v="' + t[0] + '" aria-pressed="' + (album === t[0]) + '" class="' + (album === t[0] ? 'on' : '') + '">' + t[1] + '</button>'; }).join('') + '</div>';
  if (album === 'photos') {
    var W = S.wall.slice().reverse();
    h += (W.length ? '<div class="wall">' + W.map(function (w) { return '<button data-a="open" data-v="' + w.id + '" aria-label="Open photo by ' + esc(P(w.by).name) + '">' + pic(w.thumb, '', w.caption || 'Photo by ' + P(w.by).name) + '</button>'; }).join('') + '</div>' : '<p class="soft mid" style="padding:28px 20px">No photos yet. Everyone can add as many as they like, all night.</p>') +
      '<label class="btn" for="wall" style="font-size:17px;font-weight:600">' + (sending ? 'Adding ' + sending + (sending > 1 ? ' photos...' : ' photo...') : 'Add photos') + '</label><input class="hide" type="file" id="wall" accept="image/*" multiple' + (sending ? ' disabled' : '') + '>';
  } else {
    var R = S.drinks.filter(function (d) { return d.status === 'revealed'; });
    h += R.length ? R.map(function (d) {
      return '<article class="entry">' + tile(d, !d.photo) + '<div class="panel"><p class="soft sm">Made with ' + esc(ing(d.ingredient).toLowerCase()) + '</p>' +
        (d.recipe ? '<p class="recipe">' + esc(d.recipe) + '</p>' : '<p>' + (d.id === S.me.id ? 'You have not added your recipe yet.' : 'No recipe yet. Ask ' + esc(P(d.id).name) + ' to add it.') + '</p>') +
        (d.id === S.me.id ? btn(d.recipe ? 'Edit my recipe' : 'Add my recipe', 'tab', 'alt', 'data-v="mine"') : '') + '</div></article>'; }).join('') : '<p class="soft mid" style="padding:28px 20px">Each recipe lands here once its drink is revealed.</p>';
  }
  return h + '</main>';
}
function viewer() {
  var w = by(S.wall, big); if (!w) { big = null; return ''; }
  var full = pic(w.photo, '', w.caption || 'Photo') || pic(w.thumb, '', w.caption || 'Photo'), own = w.by === S.me.id || S.party.host === S.me.id;
  return '<div class="viewer" role="dialog" aria-modal="true" aria-label="Photo">' + full + '<div class="bar lg"><p class="mid"><b>' + esc(P(w.by).name) + '</b>' + (w.caption ? ' ' + esc(w.caption) : '') + '</p>' + (S.wall.length > 1 ? '<div class="row">' + btn('Newer', 'step', 'alt', 'data-v="1"') + btn('Older', 'step', 'alt', 'data-v="-1"') + '</div>' : '') +
    '<div class="row">' + (DEMO ? '' : btn('Save', 'save', 'alt')) + (own ? sure('Delete', 'Sure?', 'wallRemove', 'data-v="' + w.id + '"') : '') + btn('Close', 'close') + '</div></div></div>';
}
function party() {
  var host = S.party.host === S.me.id, drawn = S.players.some(function (p) { return p.drawn; }), done = S.party.phase === 'done'; mood = P(S.me.id);
  var h = '<main><section><h1>Party</h1><div class="panel mid"><div style="padding:8px 0 4px"><p class="soft sm">Party code</p><p class="big" style="font-size:56px;letter-spacing:.08em;margin-right:-.08em">' + esc(S.party.code) + '</p></div>' + btn('Share the invite', 'share') + '</div><p class="soft sm">To keep the app on your phone: ' + installHow() + '</p></section>' +
    '<section><h2>How it works</h2><div class="panel list"><p>Draw a secret ingredient from the hat. Tell no one.</p><p>Make a cocktail for the group with it as the star.</p><p>Give it a name, add a photo and serve it.</p><p>Everyone tastes, votes and guesses. Then you reveal it.</p></div></section>' +
    '<section><h2>Points</h2><div class="panel list">' + [['Guess the ingredient', '3'], ['Guess one from the same family', '1'], ['Each person who guesses yours', '1'], ['Taste, average vote', 'Up to 10'], ['Looks, average vote', 'Up to 10'], ['Creativity, average vote', 'Up to 10']].map(function (r) {
      return '<div class="row"><span class="grow">' + r[0] + '</span><span class="soft">' + r[1] + '</span></div>'; }).join('') + '</div><p class="soft sm">Highest score is Mixologist of 2027. Lowest score makes breakfast on New Year&#39;s Day.</p></section>';
  h += '<section><h2>In the hat</h2><div class="panel">' + hatMenu(function (x) { return host && !drawn ? '<button data-a="hatRemove" data-v="' + x.id + '" aria-label="Remove ' + esc(x.name) + '">' + esc(x.name) + '<span aria-hidden="true">&times;</span></button>' : '<i>' + esc(x.name) + '</i>'; }) + '</div><p class="soft sm">' +
    (host ? drawn ? 'You can still add ingredients. Removing is locked now that people have drawn.' : 'Tap one to take it out, if you can&#39;t get it or someone is allergic.' : 'Allergic to something? Tell the host before anyone draws.') + '</p></section>';
  if (host) {
    h += '<form data-f="hatAdd"><h2>Add an ingredient</h2><div class="panel"><label>Ingredient<input name="item" maxlength="24" autocomplete="off" value="' + esc(F.item) + '"></label><label>Flavour family<select name="fam">' + S.party.families.map(function (f, n) { return '<option value="' + n + '"' + (Number(F.fam || 0) === n ? ' selected' : '') + '>' + f + '</option>'; }).join('') + '</select></label><button class="btn alt"' + (busy ? ' disabled' : '') + '>Add to the hat</button></div></form>';
    var can = S.players.filter(function (p) { return p.id !== S.me.id && D(p.id).status === 'mixing'; });
    h += '<section><h2>Host tools</h2>' + (done ? btn('Reopen the comp', 'reopen', 'alt') : can.map(function (p) { return sure('Remove ' + esc(p.name), 'Tap again to remove ' + esc(p.name), 'kick', 'data-v="' + p.id + '"'); }).join('')) +
      sure('Start over', 'Tap again to wipe everything', 'reset') + '</section>';
  }
  return h + (DEMO ? '' : btn('Sign out on this phone', 'out', 'alt')) + '</main>';
}

function draw(force) {
  var f = document.activeElement;
  if (!force && f && /INPUT|TEXTAREA|SELECT/.test(f.tagName)) { dirty = true; return; }
  dirty = false;
  var name = f && f.name, at = name && f.selectionStart, y = scrollY, h = '';
  if (DEMO && S) h += '<div class="demo lg"><span>This is a demo with made-up friends. Nothing is saved.</span><select id="as" aria-label="Play as">' + S.players.map(function (p) { return '<option value="' + p.id + '"' + (p.id === S.me.id ? ' selected' : '') + '>Playing as ' + esc(p.name) + '</option>'; }).join('') + '</select></div>';
  if (!S) h += token ? '<main class="boot">Opening the bar...</main>' : signIn();
  else {
    h += { bar: bar, mine: mine, scores: scores, album: albumTab, party: party }[tab]();
    var L = S.drinks.filter(function (d) { return d.status === 'live'; })[0], dot = L && L.id !== S.me.id && !L.mine;
    h += '<nav class="lg" aria-label="Main"><div>' + [['bar', 'Bar', 'M4 5h16l-8 9zM12 14v6M8 20h8'], ['mine', 'My drink', 'M6 4h12l-1.500 16h-9zM6.600 10h10.800M14 4l2-3'], ['scores', 'Scores', 'M5 20V11h4v9M10 20V5h4v15M15 20v-6h4v6M3 20h18'], ['album', 'Album', 'M4 4h16v16H4zM4 16l5-5 4 4 3-3 4 4M15 8.500h.01'], ['party', 'Party', 'M9 11a3.500 3.500 0 1 0 0-7a3.500 3.500 0 0 0 0 7M2.500 20c0-4 3-6 6.500-6s6.500 2 6.500 6M16 4.500a3.500 3.500 0 0 1 0 6.500M18 14.500c2.200.8 3.500 2.700 3.500 5.500']].map(function (t) {
      return '<button data-a="tab" data-v="' + t[0] + '"' + (tab === t[0] ? ' aria-current="page"' : '') + '>' + icon(t[2]) + t[1] + (t[0] === 'bar' && dot ? '<i></i>' : '') + '</button>'; }).join('') + '</div></nav>';
    if (big) h += viewer();
  }
  $('#app').innerHTML = h; fresh = false;
  if (mood) { var root = document.documentElement.style; root.setProperty('--c', mood.color); root.setProperty('--d', DEEP[mood.color] || '#8E8E93'); }
  lens();
  if (name) { var e = $('[name="' + name + '"]'); if (e) { e.focus({ preventScroll: true }); try { e.setSelectionRange(at, at); } catch (x) {} } }
  scrollTo(0, y);
}

// Builds the map that bends light around the edge of the tab bar. Only Chrome supports this so far.
var CAN_BEND = /Chrom(e|ium)\//.test(navigator.userAgent) && !/iPhone|iPad/.test(navigator.userAgent), bent = '';
function lens() {
  var n = $('nav'); if (!CAN_BEND || !n) return;
  var w = Math.round(n.offsetWidth), h = Math.round(n.offsetHeight), key = w + 'x' + h; if (key === bent) return; bent = key;
  var map = '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '"><defs><linearGradient id="x"><stop stop-color="#f00"/><stop offset="1" stop-color="#000"/></linearGradient><linearGradient id="y" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#00f"/><stop offset="1" stop-color="#000"/></linearGradient><filter id="b"><feGaussianBlur stdDeviation="7"/></filter></defs><rect width="100%" height="100%" fill="#000"/><rect width="100%" height="100%" rx="' + h / 2 + '" fill="url(#x)"/><rect width="100%" height="100%" rx="' + h / 2 + '" fill="url(#y)" style="mix-blend-mode:screen"/><rect x="9" y="9" width="' + (w - 18) + '" height="' + (h - 18) + '" rx="' + (h - 18) / 2 + '" fill="#800080" filter="url(#b)"/></svg>';
  $('#bend').innerHTML = '<filter id="lens" x="0" y="0" width="' + w + '" height="' + h + '" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB"><feImage href="data:image/svg+xml,' + encodeURIComponent(map) + '" x="0" y="0" width="' + w + '" height="' + h + '" result="m"/><feDisplacementMap in="SourceGraphic" in2="m" scale="-46" xChannelSelector="R" yChannelSelector="B"/></filter>';
  document.documentElement.classList.add('lens');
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
function peek(on) { var s = $('#secret'); if (s && S) { s.className = on ? 'big' : ''; s.textContent = on ? ing(S.me.ingredient) : 'Touch and hold to see it'; $('#slip').classList.toggle('open', on); } }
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
  var g = c.getContext('2d'), col = ['#C98F72', '#C9A763', '#79A58D', '#9789C2', '#C48793'], t0 = performance.now(), b = [];
  for (var i = 0; i < 120; i++) b.push({ x: Math.random() * c.width, y: -Math.random() * c.height * .6, v: 2.5 + Math.random() * 4, w: 5 + Math.random() * 7, r: Math.random() * 6, c: col[i % 5] });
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
