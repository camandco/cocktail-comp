// ---------------------------------------------------------------------------
// Google side: keeps the game in a Google Sheet and the photos in Google Drive.
// The Sheet ("NYE Cocktail Comp") is created in your Drive on first use.
// The last column of each tab is what the app reads. It is scrambled on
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
    if (READS[req.action]) {
      var hit = CacheService.getScriptCache().get('db');
      return reply(Engine.handle(hit ? JSON.parse(hit) : locked(function () { var d = load(); remember(d); return d; }), req, ctx));
    }
    return reply(locked(function () {
      var db = load(), before = snapshot(db);
      var out = Engine.handle(db, req, ctx);
      save(db, before);
      remember(db);
      return out;
    }));
  } catch (err) {
    if (!err.user) console.error(err.stack || err);
    var o = { ok: false, error: err.user ? err.message : 'Something went wrong. Please try again.' };
    if (err.extra) for (var k in err.extra) o[k] = err.extra[k];
    return reply(o);
  }
}

// Run this once from the editor to give permission and create the Sheet.
function setup() { folder(); console.log('Ready. Your Sheet: ' + book().getUrl()); }

function reply(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function locked(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { SpreadsheetApp.flush(); lock.releaseLock(); }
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

function remember(db) { try { CacheService.getScriptCache().put('db', JSON.stringify(db), 600); } catch (e) { CacheService.getScriptCache().remove('db'); } }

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
function snapshot(db) { var o = {}; Object.keys(TABS).forEach(function (t) { o[t] = JSON.stringify(rowsOf(db, t)); }); return o; }

function load() {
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

function save(db, before) {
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
    if (JSON.stringify(rows) === before[t]) return;
    var sh = ss.getSheetByName(t), wide = TABS[t].length + 1, last = sh.getLastRow();
    if (rows.length) sh.getRange(2, 1, rows.length, wide).setValues(rows.map(function (r) {
      // The apostrophe makes Sheets treat what people type as text, never as a formula.
      return show[t](r).map(function (c) { return typeof c === 'string' ? "'" + c : c; }).concat(pack(r));
    }));
    if (last > rows.length + 1) sh.getRange(rows.length + 2, 1, last - rows.length - 1, wide).clearContent();
  });
}
