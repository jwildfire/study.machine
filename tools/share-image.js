// Makes share.png, the site's 1200 x 630 link-share picture, from the real portfolio page.
//
//   PLAYWRIGHT_CORE=<path to playwright-core/index.mjs> node tools/share-image.js [base-url] [out]
//
// Serve the repository root first (for example `python3 -m http.server 8000 --bind 127.0.0.1`).
// base-url defaults to http://127.0.0.1:8000/ and out to share.png. The script opens
// demo/portfolio/ in headless Chromium, moves the clock to one turn, captures the map, sets the
// project's name and one line over it, and writes a PNG that keeps only the chunks a PNG needs
// (no text, time or color-profile chunks). It loads nothing from any other host.
import { writeFileSync } from 'node:fs';

const BASE = new URL(process.argv[2] || 'http://127.0.0.1:8000/');
const OUT = process.argv[3] || 'share.png';
const TURN = 600; // the portfolio's turn shown: most towns are open and enrolling
const WIDTH = 1200;
const HEIGHT = 630;

if (!process.env.PLAYWRIGHT_CORE) {
  console.error('Set PLAYWRIGHT_CORE to the path of playwright-core/index.mjs.');
  process.exit(1);
}
const { chromium } = await import(process.env.PLAYWRIGHT_CORE);

/** Keep only the chunks a PNG needs: IHDR, PLTE, tRNS, IDAT and IEND. */
function stripPng(buf) {
  const SIG = buf.subarray(0, 8);
  const keep = new Set(['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND']);
  const parts = [SIG];
  let at = 8;
  while (at < buf.length) {
    const len = buf.readUInt32BE(at);
    const type = buf.toString('latin1', at + 4, at + 8);
    const end = at + 12 + len;
    if (keep.has(type)) parts.push(buf.subarray(at, end));
    at = end;
  }
  return Buffer.concat(parts);
}

const card = (shot) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>share</title><style>
@font-face { font-family: "Instrument Serif"; src: url("vendor/fonts/instrument-serif-latin-400-normal.woff2") format("woff2"); }
@font-face { font-family: "Instrument Sans"; font-weight: 400 700; src: url("vendor/fonts/instrument-sans-latin-wght-normal.woff2") format("woff2"); }
@font-face { font-family: "IBM Plex Mono"; font-weight: 500; src: url("vendor/fonts/ibm-plex-mono-latin-500-normal.woff2") format("woff2"); }
html, body { margin: 0; width: ${WIDTH}px; height: ${HEIGHT}px; overflow: hidden; background: #123d60; }
.map { position: absolute; top: 0; height: ${HEIGHT}px; left: 172px; }
.shade { position: absolute; inset: 0; background: linear-gradient(90deg, #0b2237 0, #0b2237f2 390px, #0b223700 600px); }
.text { position: absolute; left: 64px; top: 0; bottom: 0; width: 470px; display: flex; flex-direction: column; justify-content: center; color: #f4f1ea; }
.mark { width: 60px; height: 69px; margin-bottom: 22px; }
h1 { font: 400 88px/0.95 "Instrument Serif", Georgia, serif; letter-spacing: -0.01em; margin: 0; }
p { font: 500 36px/1.2 "Instrument Sans", system-ui, sans-serif; margin: 22px 0 0; color: #e7e9ec; }
.rule { width: 300px; height: 9px; margin-top: 30px; background: linear-gradient(90deg,#d87972,#c78a3b,#77a95b,#00afa9,#519fdd,#988bdd,#c67bb6); border-radius: 5px; }
.note { font: 500 19px/1.4 "IBM Plex Mono", ui-monospace, monospace; color: #a9b1bb; margin-top: 22px; }
</style></head><body>
<img class="map" src="${shot}" alt="">
<div class="shade"></div>
<div class="text">
  <img class="mark" src="vendor/rainbow-hex/hex-mark.svg" alt="">
  <h1>study.machine</h1>
  <p>Simulated clinical studies, replayed day by day</p>
  <div class="rule"></div>
  <div class="note">Six views and a portfolio atlas.<br>All data simulated or made up.</div>
</div>
</body></html>`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 });
  const outside = [];
  page.on('request', (r) => { if (new URL(r.url()).origin !== BASE.origin && !r.url().startsWith('data:')) outside.push(r.url()); });
  await page.goto(new URL('demo/portfolio/', BASE).href);
  await page.waitForSelector('.demo-slider');
  await page.$eval('.demo-slider', (s, v) => { s.value = String(v); s.dispatchEvent(new Event('input', { bubbles: true })); }, TURN);
  await page.waitForTimeout(800);
  const shot = await page.locator('.pf-ocean').screenshot({ type: 'png' });

  const cardUrl = new URL('__share-card__.html', BASE).href;
  const one = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
  const html = card('data:image/png;base64,' + shot.toString('base64'));
  await one.route(cardUrl, (route) => route.fulfill({ contentType: 'text/html', body: html }));
  one.on('request', (r) => { if (new URL(r.url()).origin !== BASE.origin && !r.url().startsWith('data:')) outside.push(r.url()); });
  await one.goto(cardUrl);
  await one.evaluate(() => document.fonts.ready);
  const png = await one.screenshot({ type: 'png', clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT } });
  if (outside.length) throw new Error('requests to another host: ' + outside.join(', '));
  writeFileSync(OUT, stripPng(png));
  console.log(`wrote ${OUT}`);
} finally {
  await browser.close();
}
