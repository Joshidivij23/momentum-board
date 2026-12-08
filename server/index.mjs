/**
 * Momentum board server: serves dist/ and keeps one shared board state for every device on the LAN.
 *
 *   GET /api/state  -> { state, savedAt } (state is null until the first upload)
 *   PUT /api/state  -> merges the body into the stored state (per-record last write wins, see
 *                      src/syncMerge.js) and returns the merged result
 *
 *   GET/POST /api/read-photo -> Phase 3 photo reading (server/photoRead.mjs): this PC only, key from .env
 *
 * No other API routes. Only loopback and private-network clients are answered, and browsers on other
 * sites can't read or write the state (Host and Origin checks). Node built-ins only.
 *
 * Env: PORT (default 4173), HOST (default 0.0.0.0), DATA_DIR (default ./data).
 * .env (optional, never sent to the browser): ANTHROPIC_API_KEY, PHOTO_MODEL.
 */
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonical, mergeStates } from '../src/syncMerge.js';

// Load .env before anything reads process.env (Node 20.12+). Missing file = photo reading stays off.
try {
  process.loadEnvFile(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '.env'));
} catch {}
const { PHOTO_PATH, handlePhoto } = await import('./photoRead.mjs');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const DATA_DIR = path.resolve(ROOT, process.env.DATA_DIR ?? 'data');
const STATE_FILE = path.join(DATA_DIR, 'board-state.json');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const KEEP_BACKUPS = 5;
const MAX_BODY = 5 * 1024 * 1024;
const PORT = Number(process.env.PORT ?? 4173);
const HOST = process.env.HOST ?? '0.0.0.0';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.pdf': 'application/pdf',
  '.woff2': 'font/woff2',
};

/* ---------- who may talk to us ---------- */

/** Loopback, RFC 1918, link-local, CGNAT (Tailscale-style) and IPv6 ULA/link-local addresses. */
function isLocalAddress(raw = '') {
  const ip = raw.replace(/^::ffff:/, '').replace(/%.*$/, '').toLowerCase();
  if (ip === '::1' || ip.startsWith('127.')) return true;
  const v4 = ip.split('.').map(Number);
  if (v4.length === 4 && v4.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
    const [a, b] = v4;
    return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
      (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
  }
  return /^f[cd][0-9a-f]{2}:/.test(ip) || /^fe[89ab][0-9a-f]:/.test(ip);
}

/** Host header must name this machine (blocks DNS-rebinding pages from reading the state). */
function isAllowedHost(hostHeader = '') {
  const host = hostHeader.replace(/:\d+$/, '').replace(/^\[|\]$/g, '').toLowerCase();
  if (!host) return false;
  if (host === 'localhost' || isLocalAddress(host)) return true;
  const name = os.hostname().toLowerCase();
  return host === name || host === `${name}.local` || host === `${name}.lan`;
}

/** Writes must come from the board's own page, never from another site. */
function isSameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // same-origin fetch PUTs may omit it; cross-site browser requests always send it
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

/* ---------- state file ---------- */

async function readState() {
  try {
    return JSON.parse(await fs.readFile(STATE_FILE, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

/** Keep a copy of the current file (last KEEP_BACKUPS), then write temp + rename so a crash never leaves half a file. */
async function writeState(state) {
  await fs.mkdir(BACKUP_DIR, { recursive: true });
  if (existsSync(STATE_FILE)) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    await fs.copyFile(STATE_FILE, path.join(BACKUP_DIR, `board-state-${stamp}.json`));
    const old = (await fs.readdir(BACKUP_DIR)).filter((f) => f.startsWith('board-state-')).sort();
    for (const f of old.slice(0, Math.max(0, old.length - KEEP_BACKUPS))) await fs.rm(path.join(BACKUP_DIR, f));
  }
  const tmp = `${STATE_FILE}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(state));
  for (let attempt = 0; ; attempt++) {
    try {
      await fs.rename(tmp, STATE_FILE);
      return;
    } catch (err) {
      // Windows can briefly lock the target (antivirus, indexer): retry a few times.
      if (attempt >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) {
        await fs.rm(tmp, { force: true });
        throw err;
      }
      await new Promise((r) => setTimeout(r, 50 * (attempt + 1)));
    }
  }
}

// One write at a time, so two devices saving together are merged one after the other.
let queue = Promise.resolve();
const serialized = (fn) => (queue = queue.then(fn, fn));

/* ---------- http ---------- */

function send(res, status, body, headers = {}) {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(data);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('Body too large'), { status: 413 }));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const isBoardState = (s) => s && typeof s === 'object' && Array.isArray(s.cards) && Array.isArray(s.completed ?? []);

async function handleApi(req, res) {
  if (req.method === 'GET') {
    const state = await readState();
    return send(res, 200, { state, savedAt: state?._savedAt ?? null });
  }
  if (req.method === 'PUT') {
    if (!isSameOrigin(req)) return send(res, 403, { error: 'Cross-origin write refused' });
    if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return send(res, 415, { error: 'JSON only' });
    let incoming;
    try {
      incoming = JSON.parse(await readBody(req));
    } catch (err) {
      return send(res, err.status ?? 400, { error: err.status ? err.message : 'Invalid JSON' });
    }
    if (!isBoardState(incoming?.state)) return send(res, 400, { error: 'Expected { state: { cards: [...] } }' });
    const merged = await serialized(async () => {
      const stored = await readState();
      const next = mergeStates(incoming.state, stored);
      if (!stored || canonical(next) !== canonical(stored)) await writeState(next);
      return next;
    });
    return send(res, 200, { state: merged, savedAt: merged._savedAt ?? null });
  }
  return send(res, 405, { error: 'GET or PUT only' }, { Allow: 'GET, PUT' });
}

async function handleStatic(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Method not allowed' });
  let rel;
  try {
    rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch {
    return send(res, 400, { error: 'Bad path' });
  }
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.resolve(DIST, `.${rel}`);
  if (!file.startsWith(DIST + path.sep)) return send(res, 403, { error: 'Forbidden' });
  try {
    const body = await fs.readFile(file);
    const ext = path.extname(file).toLowerCase();
    // Hashed build assets can be cached; everything else (index.html, feeds, CVs) is always fresh.
    const cache = rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-store';
    res.writeHead(200, {
      'Content-Type': TYPES[ext] ?? 'application/octet-stream',
      'Cache-Control': cache,
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    send(res, 404, 'Not found', { 'Content-Type': 'text/plain; charset=utf-8' });
  }
}

const server = http.createServer(async (req, res) => {
  try {
    if (!isLocalAddress(req.socket.remoteAddress)) return send(res, 403, { error: 'Local network only' });
    if (!isAllowedHost(req.headers.host)) return send(res, 421, { error: 'Unknown host' });
    const pathname = (req.url ?? '/').split('?')[0];
    if (pathname === '/api/state') return await handleApi(req, res);
    if (pathname === PHOTO_PATH) return await handlePhoto(req, res, { send, readBody, isSameOrigin });
    if (pathname.startsWith('/api/')) return send(res, 404, { error: 'Not found' });
    return await handleStatic(req, res);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) send(res, 500, { error: 'Server error' });
  }
});

if (!existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/ is missing: run `npm run serve` (builds first) or `npm run build`.');
  process.exit(1);
}

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use (is "npm run preview" still running?). Stop it, or set PORT.`);
    process.exit(1);
  }
  throw err;
});

/**
 * Windows lets another server (e.g. `vite preview`) hold localhost:PORT while we bind 0.0.0.0:PORT, and
 * then the browser may reach the wrong one. Refuse to start if anything already answers on loopback.
 */
const portTaken = (host) =>
  new Promise((resolve) => {
    const sock = net.connect({ host, port: PORT });
    sock.setTimeout(500);
    sock.once('connect', () => (sock.destroy(), resolve(true)));
    sock.once('timeout', () => (sock.destroy(), resolve(false)));
    sock.once('error', () => resolve(false));
  });
if ((await portTaken('127.0.0.1')) || (await portTaken('::1'))) {
  console.error(`Port ${PORT} is already in use (is "npm run preview" still running?). Stop it, or set PORT.`);
  process.exit(1);
}

server.listen(PORT, HOST, () => {
  const lan = Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal && isLocalAddress(i.address))
    .map((i) => `http://${i.address}:${PORT}/`);
  console.log(`Momentum board on http://localhost:${PORT}/`);
  for (const url of lan) console.log(`  on your Wi-Fi: ${url}`);
  console.log(`  state file: ${STATE_FILE}`);
  console.log(process.env.ANTHROPIC_API_KEY ? '  photo reading: on (this PC only)' : '  photo reading: off (no ANTHROPIC_API_KEY in .env)');
});
