import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { serviceWorker } from '../vite.config.js';

// Runs the generated service worker against a fake browser: `site` is what the network serves (missing = 404).
const SCOPE = 'https://example.com/momentum-board/';
const HTML = (js) => `<script src="/momentum-board/${js}"></script>`;

function start(version, js, site, stores = new Map()) {
  const handlers = {};
  const log = []; // cache mode of each install download
  const get = (url) => {
    const body = site[url.replace(SCOPE, '') || 'index.html'];
    return body === undefined ? new Response('', { status: 404 }) : new Response(body);
  };
  const open = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name);
    return {
      match: async (k) => m.get(typeof k === 'string' ? k : k.url)?.clone(),
      addAll: async (reqs) => {
        for (const r of reqs) {
          log.push(r.cache);
          const res = get(r.url);
          if (!res.ok) throw new Error('404');
          m.set(r.url, res);
        }
      },
    };
  };
  vm.runInNewContext(serviceWorker(version, ['index.html', js], [js]), {
    URL,
    Request,
    self: {
      registration: { scope: SCOPE },
      location: new URL(SCOPE),
      clients: { claim: () => {} },
      addEventListener: (type, fn) => (handlers[type] = fn),
    },
    caches: { open: async (n) => open(n), keys: async () => [...stores.keys()], delete: async (n) => stores.delete(n) },
    fetch: async (req) => {
      if (site.offline) throw new TypeError('offline');
      return get(req.url);
    },
  });
  const life = (type) => new Promise((ok) => handlers[type]({ waitUntil: ok })).then((p) => p);
  return {
    stores,
    log,
    install: () => life('install'),
    activate: () => life('activate'),
    load: (path, mode = 'navigate') =>
      new Promise((ok) =>
        handlers.fetch({ request: { method: 'GET', url: SCOPE + path, mode }, respondWith: ok })
      ),
  };
}

const NEW = { 'index.html': HTML('assets/new.js'), 'assets/new.js': 'new' };

async function running() {
  const site = { ...NEW };
  const sw = start('v2', 'assets/new.js', site);
  await sw.install();
  await sw.activate();
  return { sw, site };
}

test('a stale index.html from the network is never shown: HTML and JS come from the same version', async () => {
  const { sw, site } = await running();
  site['index.html'] = HTML('assets/old.js');
  assert.match(await (await sw.load('')).text(), /new\.js/);
  assert.equal(await (await sw.load('assets/new.js', 'cors')).text(), 'new');
});

test('opens offline', async () => {
  const { sw, site } = await running();
  site.offline = true;
  assert.match(await (await sw.load('')).text(), /new\.js/);
});

test('install skips the browser cache', async () => {
  const { sw } = await running();
  assert.deepEqual(sw.log, ['reload', 'reload']);
});

test('an update whose index.html is from another version is rejected and the running version is kept', async () => {
  const { sw } = await running();
  const next = start('v3', 'assets/v3.js', { 'index.html': HTML('assets/new.js'), 'assets/v3.js': 'v3' }, sw.stores);
  await assert.rejects(next.install(), /another version/);
  assert.deepEqual([...sw.stores.keys()], ['momentum-board-v2']);
});

test('a good update replaces the old cache', async () => {
  const { sw } = await running();
  const next = start('v3', 'assets/v3.js', { 'index.html': HTML('assets/v3.js'), 'assets/v3.js': 'v3' }, sw.stores);
  await next.install();
  await next.activate();
  assert.deepEqual([...sw.stores.keys()], ['momentum-board-v3']);
  assert.match(await (await next.load('')).text(), /v3\.js/);
});
