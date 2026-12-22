// Runs the backend in Cloudflare's own local runtime, plus the static site. For local testing.
const fs = require('fs'), http = require('http'), path = require('path'), { Miniflare } = require('miniflare');
const root = path.join(__dirname, '..');
module.exports = function () {
  const mf = new Miniflare({ modules: true, scriptPath: root + '/worker/worker.js', compatibilityDate: '2026-06-01', d1Databases: ['DB'] });
  return { mf, raw: async b => (await mf.dispatchFetch('http://x/', { method: 'POST', body: b })).text(), async post(o) { return JSON.parse(await this.raw(JSON.stringify(o))); } };
};
if (require.main === module) {
  const G = module.exports(), port = process.env.PORT || 8350;
  const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', jpg: 'image/jpeg', woff2: 'font/woff2', webmanifest: 'application/manifest+json' };
  http.createServer((q, r) => {
    if (q.method === 'POST') { let b = ''; q.on('data', d => b += d).on('end', async () => { r.setHeader('content-type', 'application/json'); r.end(await G.raw(b)); }); return; }
    let p = q.url.split('?')[0]; if (p.endsWith('/')) p += 'index.html';
    if (p === '/config.js') { r.setHeader('content-type', types.js); return r.end(process.env.DEMO ? "var API_URL='';" : "var API_URL='/api';"); }
    const f = path.join(root, path.normalize(p)); if (!fs.existsSync(f)) { r.statusCode = 404; return r.end(); }
    r.setHeader('content-type', types[f.split('.').pop()] || 'text/plain'); r.end(fs.readFileSync(f));
  }).listen(port, () => console.log('http://localhost:' + port));
}
