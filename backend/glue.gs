// ---------------------------------------------------------------------------
// Google side: saves the game, copies it to a Google Sheet, and keeps the photos in Google Drive.
// The Sheet ("NYE Cocktail Comp") is created in your Drive on first use.
// The last column of each tab is a backup of the game. It is scrambled on
// purpose, so opening the Sheet does not spoil anyone's ingredient.
// ---------------------------------------------------------------------------
var TABS = {
  party: ['Party', 'Code', 'Status'],
  players: ['Name', 'Glass', 'Has drawn'],
  drinks: ['Maker', 'Cocktail', 'About', 'Recipe', 'Status', 'Ingredient'],
  votes: ['Drink by', 'Voter', 'Taste', 'Looks', 'Creativity', 'Guess'],
  wall: ['Added by', 'Caption', 'Photo']
};
var READS = { state: 1, peek: 1, photos: 1 };

function doGet() { return reply({ ok: true, message: 'The cocktail comp backend is running.' }); }

function doPost(e) {
  try {
    var req = JSON.parse(e.postData.contents);
    if (req.action === 'sync') return reply(sync(req));
    if (READS[req.action]) {
      var hit = CacheService.getScriptCache().get('db');
      return reply(Engine.handle(hit ? JSON.parse(hit) : locked(load), req, ctx));
    }
    return reply(locked(function () {
      var db = load(), out = Engine.handle(db, req, ctx);
      store(db);
      return out;
    }));
  } catch (err) {
    if (!err.user) console.error(err.stack || err);
    var o = { ok: false, error: err.user ? err.message : 'Something went wrong. Please try again.' };
    if (err.extra) for (var k in err.extra) o[k] = err.extra[k];
    return reply(o);
  }
}

// The game is saved in script properties, because writing to a Sheet takes seconds.
// Phones ask for a sync a few seconds after each change, which copies everything to the Sheet.
function sync(req) {
  var lock = LockService.getUserLock(); // not the script lock, so nobody waits for the Sheet
  lock.waitLock(25000);
  try {
    var db = load();
    if (db.party) Engine.handle(db, { action: 'state', token: req.token }, ctx); // players only
    save(db); SpreadsheetApp.flush();
  } finally { lock.releaseLock(); }
  return { ok: true };
}

// Run this once from the editor to give permission and create the Sheet.
function setup() { folder(); console.log('Ready. Your Sheet: ' + book().getUrl()); }

function reply(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function locked(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

var ctx = {
  id: function () { return Utilities.getUuid().replace(/-/g, '').slice(0, 12); },
  random: Math.random,
  now: function () { return Date.now(); },
  blocked: function (id) { return Number(CacheService.getScriptCache().get('pin' + id) || 0) >= 5; },
  fail: function (id) { var c = CacheService.getScriptCache(); c.put('pin' + id, String(Number(c.get('pin' + id) || 0) + 1), 60); },
  savePhoto: function (dataUrl, who) {
    var bytes = Utilities.base64Decode(dataUrl.split(',')[1]);
    return folder().createFile(Utilities.newBlob(bytes, 'image/jpeg', who + '.jpg')).getId();
  },
  removePhoto: function (id) { DriveApp.getFileById(id).setTrashed(true); },
  loadPhoto: function (id) { return 'data:image/jpeg;base64,' + Utilities.base64Encode(DriveApp.getFileById(id).getBlob().getBytes()); }
};

var CHUNK = 2800; // a property holds 9 KB, and one character can take 3 bytes

function store(db) {
  var props = PropertiesService.getScriptProperties(), s = JSON.stringify(db), o = {}, n = Math.ceil(s.length / CHUNK);
  for (var i = 0; i < n; i++) o['db' + i] = s.substr(i * CHUNK, CHUNK);
  o.dbCount = String(n);
  var cache = CacheService.getScriptCache();
  cache.remove('db');
  props.setProperties(o);
  try { cache.put('db', s, 21600); } catch (e) { /* too big for the cache: load() reads the properties instead */ }
}

function load() {
  var cache = CacheService.getScriptCache(), hit = cache.get('db');
  if (hit) return JSON.parse(hit);
  var all = PropertiesService.getScriptProperties().getProperties(), s = '';
  if (!all.dbCount) return fromSheet();
  for (var i = 0; i < Number(all.dbCount); i++) s += all['db' + i];
  try { cache.put('db', s, 21600); } catch (e) {}
  return JSON.parse(s);
}

function book() {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('sheet');
  if (id) return SpreadsheetApp.openById(id);
  var ss = SpreadsheetApp.create('NYE Cocktail Comp');
  Object.keys(TABS).forEach(function (t, i) {
    var sh = i ? ss.insertSheet(t) : ss.getSheets()[0].setName(t);
    sh.getRange(1, 1, 1, TABS[t].length + 1).setValues([TABS[t].concat('App data (do not edit)')]).setFontWeight('bold');
    sh.setFrozenRows(1);
  });
  props.setProperty('sheet', ss.getId());
  return ss;
}

function folder() {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('folder');
  if (id) return DriveApp.getFolderById(id);
  var f = DriveApp.createFolder('NYE Cocktail Comp photos');
  props.setProperty('folder', f.getId());
  return f;
}

function pack(o) { return Utilities.base64Encode(JSON.stringify(o), Utilities.Charset.UTF_8); }
function unpack(s) { return JSON.parse(Utilities.newBlob(Utilities.base64Decode(s)).getDataAsString('UTF-8')); }
function rowsOf(db, t) { return t === 'party' ? (db.party ? [db.party] : []) : db[t]; }

// Only used when nothing has been saved in the properties yet.
function fromSheet() {
  var ss = book(), db = Engine.empty();
  Object.keys(TABS).forEach(function (t) {
    var sh = ss.getSheetByName(t), n = sh.getLastRow() - 1;
    if (n < 1) return;
    var rows = sh.getRange(2, TABS[t].length + 1, n, 1).getValues()
      .filter(function (r) { return r[0]; }).map(function (r) { return unpack(r[0]); });
    if (t === 'party') db.party = rows[0] || null; else db[t] = rows;
  });
  return db;
}

function save(db) {
  var ss = book();
  var person = {}, item = {};
  db.players.forEach(function (p) { person[p.id] = p; });
  if (db.party) db.party.hat.forEach(function (h) { item[h.id] = h.name; });
  var name = function (id) { return person[id] ? person[id].name : ''; };
  var show = {
    party: function (p) { return [p.name, p.code, p.phase]; },
    players: function (p) { return [p.name, p.glass, p.ingredient ? 'yes' : 'no']; },
    drinks: function (d) { return [name(d.id), d.name, d.about, d.status === 'revealed' ? d.recipe : d.recipe ? 'secret' : '', d.status, d.status === 'revealed' ? item[person[d.id].ingredient] : 'secret']; },
    votes: function (v) { return [name(v.drink), name(v.by), v.taste, v.looks, v.creativity, item[v.guess]]; },
    wall: function (w) { return [name(w.by), w.caption, 'https://drive.google.com/file/d/' + w.photo]; }
  };
  Object.keys(TABS).forEach(function (t) {
    var rows = rowsOf(db, t);
    var sh = ss.getSheetByName(t), wide = TABS[t].length + 1, last = sh.getLastRow();
    if (rows.length) sh.getRange(2, 1, rows.length, wide).setValues(rows.map(function (r) {
      // The apostrophe makes Sheets treat what people type as text, never as a formula.
      return show[t](r).map(function (c) { return typeof c === 'string' ? "'" + c : c; }).concat(pack(r));
    }));
    if (last > rows.length + 1) sh.getRange(rows.length + 2, 1, last - rows.length - 1, wide).clearContent();
  });
}
