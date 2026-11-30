// Local stand-in for Vercel, used to test the production configuration before deploying.
// Serves frontend/dist over HTTPS and applies frontend/vercel.json exactly: every matching
// header rule, and rewrites whose destination host is replaced by API_ORIGIN (the local API).
//
//   API_ORIGIN=http://127.0.0.1:8130 TLS_CERT=cert.pem TLS_KEY=key.pem PORT=5190 node deploy/local-vercel-sim.mjs
//
// Differences from Vercel (documented in DEPLOYMENT.md): self-signed certificate, no CDN/edge caching.
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'frontend', 'dist');
const config = JSON.parse(fs.readFileSync(path.join(root, 'frontend', 'vercel.json'), 'utf8'));
const apiOrigin = new URL(process.env.API_ORIGIN || 'http://127.0.0.1:8130');
const port = Number(process.env.PORT || 5190);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2' };

// Vercel source patterns used in vercel.json: "/(.*)", "/assets/(.*)", "/index.html", "/api/:path*", "/health".
function toRegex(source) {
  const pattern = source.split('(.*)')
    .map((part) => part.replace(/\./g, '\\.').replace(/:(\w+)\*/g, '(?<$1>.*)'))
    .join('(.*)');
  return new RegExp(`^${pattern}$`);
}
const headerRules = (config.headers || []).map((rule) => ({ re: toRegex(rule.source), headers: rule.headers }));
const rewrites = (config.rewrites || []).map((rule) => ({ re: toRegex(rule.source), destination: rule.destination }));

function securityHeaders(pathname) {
  const out = {};
  for (const rule of headerRules) if (rule.re.test(pathname)) for (const h of rule.headers) out[h.key.toLowerCase()] = h.value;
  return out;
}

function proxy(req, res, destination, match) {
  const target = new URL(destination.replace(/:(\w+)\*/g, (_, name) => match.groups?.[name] ?? ''));
  const upstream = new URL(target.pathname + new URL(req.url, 'https://x').search, apiOrigin);
  const headers = { ...req.headers, host: upstream.host, 'x-forwarded-for': req.socket.remoteAddress, 'x-forwarded-proto': 'https' };
  const started = Date.now();
  const debug = process.env.SIM_DEBUG === '1';
  if (debug) console.log(`> ${req.method} ${req.url}`);
  const forward = http.request(upstream, { method: req.method, headers }, (reply) => {
    res.writeHead(reply.statusCode, { ...reply.headers, ...securityHeaders(new URL(req.url, 'https://x').pathname) });
    reply.pipe(res);
    if (debug) res.on('finish', () => console.log(`< ${reply.statusCode} ${req.method} ${req.url} ${Date.now() - started}ms`));
  });
  if (debug) res.on('close', () => { if (!res.writableFinished) console.log(`x closed early ${req.method} ${req.url}`); });
  forward.on('error', () => { res.writeHead(502); res.end('Bad gateway'); });
  req.pipe(forward);
}

function handler(req, res) {
  const pathname = decodeURIComponent(new URL(req.url, 'https://x').pathname);
  for (const rule of rewrites) {
    const match = rule.re.exec(pathname);
    if (match) return proxy(req, res, rule.destination, match);
  }
  let file = path.join(dist, pathname === '/' ? 'index.html' : pathname);
  if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404, securityHeaders(pathname));
    return res.end('Not found');
  }
  const served = pathname === '/' ? '/index.html' : pathname;
  res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream', ...securityHeaders(served) });
  fs.createReadStream(file).pipe(res);
}

const tls = process.env.TLS_CERT && process.env.TLS_KEY
  ? { cert: fs.readFileSync(process.env.TLS_CERT), key: fs.readFileSync(process.env.TLS_KEY) } : null;
const server = tls ? https.createServer(tls, handler) : http.createServer(handler);
server.listen(port, '127.0.0.1', () => console.log(`vercel-sim ${tls ? 'https' : 'http'}://localhost:${port} -> API ${apiOrigin.origin}`));
