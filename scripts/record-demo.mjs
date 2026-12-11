/**
 * Records the README demo: drives the live public site in Chrome as a signed-out iPhone-sized visitor (example
 * cards only), then edits the takes with ffmpeg into demo.mp4 and demo.gif.
 *
 *   node scripts/record-demo.mjs <output folder>
 *
 * Needs Chrome and ffmpeg (on the PATH, or its path in FFMPEG). Not part of the app or its tests.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, devices } from 'playwright-core';

const SITE = process.env.DEMO_URL ?? 'https://joshidivij23.github.io/momentum-board/';
const FFMPEG = process.env.FFMPEG ?? 'ffmpeg';
if (!process.argv[2]) throw new Error('Usage: node scripts/record-demo.mjs <output folder>');
const OUT = resolve(process.argv[2]);
const WORK = mkdtempSync(join(tmpdir(), 'momentum-demo-'));
mkdirSync(OUT, { recursive: true });

const SCREEN = { width: 390, height: 844 };
const FPS = 60;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const easeInOut = (u) => (u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2);
const ffmpeg = (...args) => execFileSync(FFMPEG, ['-y', '-loglevel', 'error', ...args], { stdio: 'inherit', cwd: WORK });

const browser = await chromium.launch({ channel: 'chrome' });

/* ---------- recording ---------- */

/** One take: a fresh visitor with `board` (or the example cards), filmed while `act` runs. */
async function take(name, hash, board, act) {
  const context = await browser.newContext({
    ...devices['iPhone 14'],
    viewport: SCREEN,
    deviceScaleFactor: 2,
    serviceWorkers: 'block',
    timezoneId: 'America/New_York',
  });
  const page = await context.newPage();
  await page.addInitScript((state) => {
    localStorage.setItem('momentum-board/prefs', JSON.stringify({ theme: 'dark', swipeHintSeen: true }));
    if (state && !localStorage.getItem('momentum-board/v1')) localStorage.setItem('momentum-board/v1', JSON.stringify(state));
    // A soft dot where the finger is.
    const dot = document.createElement('div');
    dot.style.cssText =
      'position:fixed;left:-22px;top:-22px;width:44px;height:44px;border-radius:50%;background:rgba(255,255,255,.28);' +
      'border:1.5px solid rgba(255,255,255,.55);z-index:9999;pointer-events:none;opacity:0;transition:opacity 160ms';
    addEventListener('DOMContentLoaded', () => document.documentElement.append(dot));
    const show = (e) => {
      dot.style.opacity = 1;
      dot.style.transform = `translate(${e.touches[0].clientX}px, ${e.touches[0].clientY}px)`;
    };
    addEventListener('touchstart', show, { capture: true, passive: true });
    addEventListener('touchmove', show, { capture: true, passive: true });
    for (const t of ['touchend', 'touchcancel']) addEventListener(t, () => (dot.style.opacity = 0), { capture: true, passive: true });
  }, board);

  const cdp = await context.newCDPSession(page);
  const touch = (type, x, y) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });

  const hand = {
    page,
    /** Moves a finger along `path(0..1)` over `ms`, then holds it for `hold` ms before lifting. */
    async drag(path, ms, { ease = easeInOut, hold = 0 } = {}) {
      await touch('touchStart', ...path(0));
      const t0 = performance.now();
      for (let u = 0; u < 1; ) {
        await sleep(6);
        u = Math.min(1, (performance.now() - t0) / ms);
        await touch('touchMove', ...path(ease(u)));
      }
      await sleep(hold);
      await touch('touchEnd');
    },
    async tap(locator) {
      const b = await locator.boundingBox();
      const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
      await touch('touchStart', x, y);
      await sleep(90);
      await touch('touchEnd');
    },
    /** A slow thumb scroll that ends without a fling. */
    scroll: (dy, ms) => hand.drag((u) => [300, (dy > 0 ? 640 : 250) - dy * u], ms, { hold: 120 }),
  };

  await page.goto(SITE + hash, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await sleep(600);

  const frames = [];
  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    const file = `${name}-${String(frames.length).padStart(5, '0')}.jpg`;
    writeFileSync(join(WORK, file), Buffer.from(data, 'base64'));
    frames.push({ file, t: metadata.timestamp });
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 95, maxWidth: 2000, maxHeight: 2000, everyNthFrame: 1 });
  await sleep(300);
  const start = Date.now() / 1000;
  const marks = {};
  await act(hand, (label) => (marks[label] = Date.now() / 1000 - start));
  const length = Date.now() / 1000 - start;
  await cdp.send('Page.stopScreencast');
  await context.close();

  // Frames come only when something changes, so each is shown until the next one.
  const used = frames.filter((f, i) => (frames[i + 1]?.t ?? Infinity) > start);
  const at = (f) => Math.max(0, f.t - start);
  const list = used.flatMap((f, i) => [
    `file '${f.file}'`,
    `duration ${Math.max(0.001, (used[i + 1] ? at(used[i + 1]) : length) - at(f)).toFixed(4)}`,
  ]);
  writeFileSync(join(WORK, `${name}.txt`), ['ffconcat version 1.0', ...list, `file '${used.at(-1).file}'`].join('\n'));
  ffmpeg('-f', 'concat', '-safe', '0', '-i', `${name}.txt`, '-vf', `fps=${FPS}`, '-t', length.toFixed(3), '-c:v', 'libx264', '-crf', '12', '-pix_fmt', 'yuv420p', `${name}.mp4`);
  console.log(`${name}: ${length.toFixed(1)}s, ${used.length} frames (${(used.length / length).toFixed(0)} a second)`, marks);
  return { length, marks };
}

// Take 1: the example cards. Scroll Home, spin the dial to Deadlines, look at the list.
const one = await take('one', '', null, async ({ page, drag, tap, scroll }, mark) => {
  await sleep(900);
  mark('scroll');
  await scroll(330, 1000);
  await sleep(350);
  await scroll(300, 1000);
  await sleep(900);
  mark('dial');
  await tap(page.locator('.phone-nav-bubble'));
  await page.locator('.nav-wheel').waitFor();
  await sleep(900);
  const b = await page.locator('.nav-wheel').boundingBox();
  const [cx, cy, r] = [b.x + b.width / 2, b.y + b.height / 2, b.width * 0.35];
  // From the right of the dial over the top to the left: 165 degrees by hand, then it coasts to Deadlines.
  const arc = (u) => {
    const a = ((80 - 165 * u) * Math.PI) / 180;
    return [cx + r * Math.sin(a), cy - r * Math.cos(a)];
  };
  await drag(arc, 720, { ease: (u) => (u < 0.25 ? (2 * u * u) / 0.875 : (u - 0.125) / 0.875) });
  await page.locator('.nav-wheel').waitFor({ state: 'detached', timeout: 5000 });
  mark('opened');
  const title = await page.locator('.page-hero strong').textContent();
  if (title !== 'Deadlines') throw new Error(`the dial landed on ${title}: run it again`);
  await sleep(900);
  await scroll(390, 1100);
  await sleep(1500);
});

// Take 2: made-up cards of its own (the example ones can't be swiped).
const now = Date.now();
const card = (id, title, days) => ({
  id, title, column: 'ideas', type: 'job', notes: '', dueDate: '',
  createdAt: now - days * 864e5, lastTouched: now - days * 864e5, updatedAt: now - days * 864e5,
});
const board = {
  cards: [card('a', 'Backend Intern @ Example Co', 2), card('b', 'QA Engineer @ Example Co', 4)],
  completed: [], progress: [], demoRemoved: true,
};
const two = await take('two', '#/queue', board, async ({ page, drag, tap }, mark) => {
  const swipe = async (title, dx) => {
    const b = await page.locator('.swipe', { hasText: title }).first().boundingBox();
    const [x, y] = [dx < 0 ? b.x + b.width - 60 : b.x + 60, b.y + b.height * 0.32];
    await drag((u) => [x + dx * u, y + 4 * u], 620, { hold: 380 });
  };
  await sleep(600);
  mark('add');
  await tap(page.locator('.phone-add'));
  const field = page.locator('.modal input').first();
  await field.waitFor();
  await sleep(500);
  await field.pressSequentially('Data Analyst @ Example Co', { delay: 38 });
  await sleep(350);
  await tap(page.locator('.modal .btn-primary'));
  await sleep(1300);
  mark('close');
  await swipe('Backend Intern', -215);
  await page.locator('.toast-action').waitFor();
  await sleep(1300);
  await tap(page.locator('.toast-action'));
  await sleep(1200);
  mark('done');
  await swipe('Data Analyst', 215);
  await sleep(2200);
});

/* ---------- title card, captions and phone frame, drawn by Chrome ---------- */

const SIZE = 1080;
const PHONE = { x: 560, y: 50, w: 452, h: 980 };
const font = readFileSync(new URL('../node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2', import.meta.url));
const icon = readFileSync(new URL('../pwa/icons/icon-192.png', import.meta.url)).toString('base64');
const HOLO = 'linear-gradient(120deg,#eef0a2,#c9c8f0 55%,#d9dadd)';
const css = `
  @font-face { font-family: Geist; src: url(data:font/woff2;base64,${font.toString('base64')}) format('woff2'); font-weight: 100 900; }
  * { margin: 0; box-sizing: border-box; }
  body { width: ${SIZE}px; height: ${SIZE}px; font-family: Geist; color: #f2f2f0; background: transparent; overflow: hidden; position: relative; }
  .bg { position: absolute; inset: 0; background:
    radial-gradient(60% 50% at 95% 0%, rgba(238,240,162,.16), transparent),
    radial-gradient(70% 55% at 0% 100%, rgba(201,200,240,.18), transparent), #0e0e0f; }
  .holo { background: ${HOLO}; -webkit-background-clip: text; color: transparent; }
  .title { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: 28px; text-align: center; }
  .title img { width: 148px; border-radius: 34px; }
  .title h1 { font-size: 104px; font-weight: 700; letter-spacing: -.035em; line-height: 1.1; padding-bottom: .08em; }
  .title p { font-size: 36px; color: #a8a8ad; }
  .caption { position: absolute; left: 72px; width: 430px; top: 0; bottom: 0; display: grid; align-content: center; gap: 28px; }
  .caption i { width: 72px; height: 8px; border-radius: 4px; background: ${HOLO}; }
  .caption b { font-size: 62px; font-weight: 600; letter-spacing: -.03em; line-height: 1.1; text-wrap: balance; }
  .rim { position: absolute; left: ${PHONE.x - 11}px; top: ${PHONE.y - 11}px; width: ${PHONE.w + 22}px; height: ${PHONE.h + 22}px;
    border-radius: 65px; padding: 2px; background: ${HOLO}; opacity: .75; }
  .body { position: absolute; left: ${PHONE.x - 9}px; top: ${PHONE.y - 9}px; width: ${PHONE.w + 18}px; height: ${PHONE.h + 18}px; border-radius: 63px; background: #060607; }
  .mask { position: absolute; left: ${PHONE.x}px; top: ${PHONE.y}px; width: ${PHONE.w}px; height: ${PHONE.h}px; border-radius: 54px; background: #fff; }`;
const draw = await (await browser.newContext({ viewport: { width: SIZE, height: SIZE } })).newPage();
async function still(name, body) {
  await draw.setContent(`<style>${css}</style>${body}`);
  await draw.evaluate(async () => {
    await document.fonts.load('600 60px Geist');
    await document.fonts.ready;
  });
  await draw.screenshot({ path: join(WORK, `${name}.png`), omitBackground: true });
}
await still('title', `<div class="bg"></div><div class="title"><img src="data:image/png;base64,${icon}"><h1 class="holo">Momentum Board</h1><p>A phone-first job-search board</p></div>`);
await still('stage', '<div class="bg"></div><div class="rim"></div><div class="body"></div>');
await still('mask', '<style>body{background:#000}</style><div class="mask"></div>');

// Captions: text and when it shows, in seconds of the phone video (take 1, then take 2 after a crossfade).
const FADE = 0.4;
const TITLE = 2;
const second = one.length - FADE; // where take 2 begins
const captions = [
  ['Your next five moves', 0.3, one.marks.dial],
  ['Spin to any page', one.marks.dial + 0.2, one.length - 0.5],
  ['Swipe to close. Undo anytime.', second + two.marks.close - 0.2, second + two.marks.done - 0.2],
  ['Swipe right when it’s done', second + two.marks.done, second + two.length],
];
for (const [i, [text]] of captions.entries()) await still(`cap${i}`, `<div class="caption"><i></i><b>${text}</b></div>`);
await browser.close();

/* ---------- editing ---------- */

const total = second + two.length;
const loop = (file) => ['-loop', '1', '-framerate', String(FPS), '-t', total.toFixed(3), '-i', file];
const layers = captions.map(([, from, to], i) => {
  const f = `fade=t=in:st=${from.toFixed(2)}:d=0.35:alpha=1,fade=t=out:st=${(to - 0.35).toFixed(2)}:d=0.35:alpha=1`;
  return `[${5 + i}:v]format=rgba,${f}[c${i}];[v${i}][c${i}]overlay=eof_action=pass:format=auto[v${i + 1}]`;
});
ffmpeg(
  '-i', 'one.mp4', '-i', 'two.mp4', ...loop('stage.png'), ...loop('mask.png'), '-loop', '1', '-framerate', String(FPS), '-t', String(TITLE + FADE), '-i', 'title.png',
  ...captions.flatMap((_, i) => loop(`cap${i}.png`)),
  '-filter_complex',
  [
    `[0:v]settb=AVTB,setpts=PTS-STARTPTS[a];[1:v]settb=AVTB,setpts=PTS-STARTPTS[b]`,
    `[a][b]xfade=transition=fade:duration=${FADE}:offset=${second.toFixed(3)},scale=${PHONE.w}:${PHONE.h}:flags=lanczos,format=rgba[phone]`,
    `[3:v]crop=${PHONE.w}:${PHONE.h}:${PHONE.x}:${PHONE.y},format=gray[m]`,
    `[phone][m]alphamerge[p]`,
    `[2:v]format=rgba[s];[s][p]overlay=${PHONE.x}:${PHONE.y}:format=auto[v0]`,
    ...layers,
    `[v${captions.length}]format=yuv420p,settb=AVTB,fps=${FPS}[main]`,
    `[4:v]format=yuv420p,settb=AVTB,fps=${FPS}[t];[t][main]xfade=transition=fade:duration=${FADE}:offset=${TITLE}[out]`,
  ].join(';'),
  '-map', '[out]', '-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', join(OUT, 'demo.mp4')
);

// GIF: the dial spin, then the swipe that is undone.
const g1 = [TITLE + one.marks.dial + 0.5, TITLE + one.marks.opened + 0.9];
const g2 = [TITLE + second + two.marks.close - 0.1, TITLE + second + two.marks.done - 0.3];
const cut = ([a, b]) => `trim=${a.toFixed(2)}:${b.toFixed(2)},setpts=PTS-STARTPTS`;
ffmpeg(
  '-i', join(OUT, 'demo.mp4'), '-filter_complex',
  `[0:v]fps=20,scale=640:-1:flags=lanczos,split[x][y];[x]${cut(g1)}[x1];[y]${cut(g2)}[y1];[x1][y1]concat=n=2:v=1,split[p][q];` +
    `[p]palettegen=max_colors=160:stats_mode=diff[pal];[q][pal]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`,
  join(OUT, 'demo.gif')
);
for (const f of ['demo.mp4', 'demo.gif']) console.log(f, `${(statSync(join(OUT, f)).size / 1e6).toFixed(1)} MB`);
console.log(`demo.mp4 is ${(TITLE + total).toFixed(1)}s; working files: ${WORK}`);
