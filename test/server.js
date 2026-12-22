// Runs backend/Code.gs with simple stand-ins for Google's services, plus the static site. For local testing.
const fs = require('fs'), http = require('http'), path = require('path'), vm = require('vm'), crypto = require('crypto');
const root = path.join(__dirname, '..');
function google() {
  const props = {}, cache = {}, files = {}, books = {};
  const sheet = n => { const g = []; let name = n; const s = { g,
    setName(x) { name = x; return s; }, getName: () => name, setFrozenRows() {}, getLastRow: () => { let i = g.length; while (i && !(g[i - 1] || []).some(c => c !== '' && c != null)) i--; return i; },
    getRange(r, c, h = 1, w = 1) { const R = { getValues: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => (g[r - 1 + i] || [])[c - 1 + j] ?? '')),
      setValues(v) { if (v.length !== h || v.some(x => x.length !== w)) throw Error('range size mismatch'); v.forEach((row, i) => row.forEach((x, j) => { (g[r - 1 + i] ||= [])[c - 1 + j] = typeof x === 'string' && x[0] === "'" ? x.slice(1) : x; })); return R; },
      setFontWeight: () => R, clearContent() { for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) if (g[r - 1 + i]) g[r - 1 + i][c - 1 + j] = ''; return R; } }; return R; } }; return s; };
  const drive = { getId: () => 'F', createFile: b => { const id = 'f' + Object.keys(files).length; files[id] = b; return { getId: () => id }; } };
  const env = { console,
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; }, getProperties: () => ({ ...props }), setProperties: o => { for (const k in o) if (Buffer.byteLength(o[k]) > 9000) throw Error('property too large'); Object.assign(props, o); } }) },
    CacheService: { getScriptCache: () => ({ get: k => cache[k] ?? null, put: (k, v) => { if (v.length > 100000) throw Error('too large'); cache[k] = String(v); }, remove: k => { delete cache[k]; } }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }), getUserLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 1 }, createTextOutput: t => ({ setMimeType: () => t }) },
    Utilities: { Charset: { UTF_8: 1 }, getUuid: () => crypto.randomUUID(), base64Encode: x => Buffer.from(x).toString('base64'), base64Decode: s => Buffer.from(s, 'base64'), newBlob: b => ({ b, getDataAsString: () => Buffer.from(b).toString('utf8'), getBytes: () => b }) },
    DriveApp: { createFolder: () => drive, getFolderById: () => drive, getFileById: id => ({ setTrashed: () => { delete files[id]; }, getBlob: () => files[id] }) },
    SpreadsheetApp: { flush() {}, openById: id => books[id], create: () => { const s = [sheet('Sheet1')]; const b = { s, getId: () => 'B', getUrl: () => 'url', getSheets: () => s, insertSheet: n => { const x = sheet(n); s.push(x); return x; }, getSheetByName: n => s.find(x => x.getName() === n) }; return books.B = b; } } };
  vm.createContext(env); vm.runInContext(fs.readFileSync(root + '/backend/Code.gs', 'utf8'), env);
  return { env, books, cache, props, post: o => JSON.parse(env.doPost({ postData: { contents: JSON.stringify(o) } })) };
}
module.exports = google;
if (require.main === module) {
  const G = google(), types = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', jpg: 'image/jpeg', woff2: 'font/woff2', webmanifest: 'application/manifest+json' };
  http.createServer((q, r) => {
    if (q.method === 'POST') { let b = ''; q.on('data', d => b += d).on('end', () => { r.setHeader('content-type', 'application/json'); r.end(G.env.doPost({ postData: { contents: b } })); }); return; }
    let p = q.url.split('?')[0]; if (p.endsWith('/')) p += 'index.html';
    if (p === '/config.js') { r.setHeader('content-type', types.js); return r.end(process.env.DEMO ? "var API_URL='';" : "var API_URL='/api';"); }
    const f = path.join(root, path.normalize(p)); if (!fs.existsSync(f)) { r.statusCode = 404; return r.end(); }
    r.setHeader('content-type', types[f.split('.').pop()] || 'text/plain'); r.end(fs.readFileSync(f));
  }).listen(process.env.PORT || 8350, () => console.log('http://localhost:' + (process.env.PORT || 8350)));
}
