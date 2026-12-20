// Small test server for the site folder: node scripts/serve.mjs [port]
import http from 'node:http'; import { readFile } from 'node:fs/promises'; import { join, normalize, extname } from 'node:path';
const T = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png' };
http.createServer(async (q, r) => {
  try { const p = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)).replace(/^([\\/]|\.\.)+/, '') || 'index.html', b = await readFile(join('site', p)); r.writeHead(200, { 'Content-Type': T[extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); r.end(b); }
  catch { r.writeHead(404); r.end('not found'); }
}).listen(+process.argv[2] || 8124, '127.0.0.1', 511);
