/*
 * Drawing the "under the city" world on a 2D canvas context, in pixel-stage
 * units (480 x 300). Only `fillRect`, `strokeRect`, `clearRect`, `drawImage`
 * and a few properties are used.
 *
 * Original to study.machine. Ported from an earlier unpublished design sketch
 * of the same project. Colors that carry meaning (statuses, tables, event
 * types) come from core/palette.js; the scenery keeps the sketch's colors.
 */

import { PALETTE, statusColor, tableColor, laneColor, UI_COLORS } from '../../core/palette.js';
import { WORLD, pipesOf, hash01, tankLevel } from './world.js';

/**
 * The scenery's colors: sky, street, basement, pipes and buildings. They
 * carry no meaning; everything that does is drawn in the shared palette.
 * @type {Readonly<Record<string, string>>}
 */
export const SCENERY = Object.freeze({
  skyTop: '#93b8d3',
  skyMid: '#a3c4dc',
  skyLow: '#b6d1e3',
  cloud: '#eef4f8',
  cloudShade: '#d6e3ec',
  skyline: '#9ab4c6',
  plaza: '#bdb7a6',
  plazaLine: '#aaa493',
  curb: '#7b7f86',
  road: '#3c3f44',
  roadLine: '#d6b84a',
  soil: '#6b4a2b',
  soilLight: '#8a6239',
  soilDark: '#3a2814',
  basement: '#1f2329',
  brick: '#191c21',
  floor: '#121820',
  floorLine: '#1b2533',
  pipe: '#47505c',
  pipeLight: '#6b7480',
  pipeDark: '#2a2f36',
  wallA: '#c3c7cb',
  wallB: '#d4d0c4',
  siteTrim: '#1f3a6e',
  glass: '#3d4a5a',
  glassLit: '#ffe9a3',
  door: '#2a2d33',
  doorInside: '#4a4f57',
  doorShut: '#7b7f86',
  flag: '#ffffff',
  cross: '#c23b32',
  sponsorWall: '#8d9096',
  sponsorTrim: '#2a2d33',
  labWall: '#e6e2d6',
  labTrim: '#3f8f3a',
  labGlass: '#6f8f7a',
  dmWall: '#2f4a7a',
  dmTrim: '#15171a',
  dmGlass: '#8fa3b8',
  mast: '#2a2d33',
  park: '#5f9a45',
  parkEdge: '#4c823a',
  tree: '#3f7a32',
  treeTop: '#4c8f3c',
  trunk: '#6b4a2b',
  area: '#6aa84f',
  areaEdge: '#86c06a',
  areaSide: '#3f6e2f',
  station: '#c3c7cb',
  stationLight: '#ffffff',
  stationDark: '#2a2d33',
  screen: '#10210f',
  screenOn: '#8dff7a',
  bar: '#3f8f3a',
  tankShell: '#7b7f86',
  tankInside: '#0a111b',
  tankRib: '#47505c',
  tankShine: 'rgba(255,255,255,.35)',
  cartEdge: '#15171a',
  skin: '#e9c9a5',
  legs: '#2a2d33',
  edgeLight: 'rgba(255,255,255,.35)',
  edgeDark: 'rgba(0,0,0,.3)',
  flashWhite: '#ffffff',
  signPlate: '#f6f3ea',
  badgeEdge: '#15171a',
  camera: '#2a2d33',
  lens: '#8fa3b8',
});

/**
 * A 3 x 5 pixel font, just the letters the building signs use. Each letter
 * is five rows of three bits, top row first, left pixel the high bit.
 */
const GLYPHS = Object.freeze({
  A: [2, 5, 7, 5, 5],
  B: [6, 5, 6, 5, 6],
  D: [6, 5, 5, 5, 6],
  L: [4, 4, 4, 4, 7],
  M: [5, 7, 7, 5, 5],
  N: [6, 5, 5, 5, 5],
  P: [6, 5, 6, 4, 4],
  S: [3, 4, 2, 1, 6],
});

/** Paint a short sign in the 3 x 5 font, 4 px a letter, with a light plate behind it. */
function sign(g, text, cx, y, color) {
  const w = text.length * 4 + 1;
  const x = Math.round(cx - w / 2);
  rect(g, x - 1, y - 1, w + 1, 7, SCENERY.signPlate);
  g.fillStyle = color;
  for (let i = 0; i < text.length; i++) {
    const rows = GLYPHS[text[i]];
    if (!rows) continue;
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 3; c++) if (rows[r] & (4 >> c)) g.fillRect(x + i * 4 + c, y + r, 1, 1);
    }
  }
}

function rect(g, x, y, w, h, c) {
  g.fillStyle = c;
  g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function vpipe(g, x, y0, y1) {
  rect(g, x - 1, y0, 3, y1 - y0, SCENERY.pipe);
  rect(g, x - 1, y0, 1, y1 - y0, SCENERY.pipeLight);
  rect(g, x + 1, y0, 1, y1 - y0, SCENERY.pipeDark);
}

function hpipe(g, x0, x1, y) {
  rect(g, x0 - 1, y - 1, x1 - x0 + 3, 3, SCENERY.pipe);
  rect(g, x0 - 1, y - 1, x1 - x0 + 3, 1, SCENERY.pipeLight);
  rect(g, x0 - 1, y + 1, x1 - x0 + 3, 1, SCENERY.pipeDark);
}

function building(g, b, wall, trim, win) {
  const G = WORLD.ground;
  rect(g, b.x, b.top, b.w, G - b.top, wall);
  rect(g, b.x, b.top, b.w, 2, trim);
  rect(g, b.x, b.top, 1, G - b.top, SCENERY.edgeLight);
  rect(g, b.x + b.w - 1, b.top, 1, G - b.top, SCENERY.edgeDark);
  for (let y = b.top + 11; y < G - 12; y += 6) {
    for (let x = b.x + 3; x < b.x + b.w - 4; x += 5) rect(g, x, y, 3, 3, win);
  }
  rect(g, b.door - 3, G - 9, 7, 9, SCENERY.door);
  rect(g, b.door - 2, G - 8, 5, 8, SCENERY.doorInside);
}

/**
 * Draw everything that never changes for a study: sky, skyline, street,
 * basement, buildings, park, pipes, station shells and tank shells.
 *
 * @param {CanvasRenderingContext2D} g
 * @param {object} world  From `buildWorld`.
 * @param {object} [palette=PALETTE]
 * @returns {void}
 */
export function paintStatic(g, world, palette = PALETTE) {
  const W = WORLD;
  const G = W.ground;
  // sky, clouds and a far skyline
  rect(g, 0, 0, W.width, 24, SCENERY.skyTop);
  rect(g, 0, 24, W.width, 30, SCENERY.skyMid);
  rect(g, 0, 54, W.width, G - 54, SCENERY.skyLow);
  for (const [cx, cy] of [[30, 12], [150, 8], [250, 16], [420, 10]]) {
    rect(g, cx, cy, 16, 3, SCENERY.cloud);
    rect(g, cx + 3, cy - 2, 9, 2, SCENERY.cloud);
    rect(g, cx + 2, cy + 3, 12, 1, SCENERY.cloudShade);
  }
  for (let x = 0; x < W.width; x += 9) {
    const hh = 14 + Math.floor(hash01('skyline|' + x) * 22);
    rect(g, x, G - hh, 8, hh, SCENERY.skyline);
  }
  // plaza, road, soil
  rect(g, 0, G, W.width, 10, SCENERY.plaza);
  for (let x = 0; x < W.width; x += 8) rect(g, x, G, 1, 10, SCENERY.plazaLine);
  rect(g, 0, G + 5, W.width, 1, SCENERY.plazaLine);
  rect(g, 0, W.roadTop - 1, W.width, 1, SCENERY.curb);
  rect(g, 0, W.roadTop, W.width, 9, SCENERY.road);
  for (let x = 2; x < W.width; x += 10) rect(g, x, W.roadTop + 4, 5, 1, SCENERY.roadLine);
  rect(g, 0, 119, W.width, 4, SCENERY.soil);
  rect(g, 0, 119, W.width, 1, SCENERY.soilLight);
  rect(g, 0, 122, W.width, 1, SCENERY.soilDark);
  // basement brick and floor
  rect(g, 0, W.basementTop, W.width, W.height - W.basementTop, SCENERY.basement);
  for (let y = W.basementTop + 3; y < W.height; y += 6) {
    rect(g, 0, y, W.width, 1, SCENERY.brick);
    for (let x = (y / 6) % 2 ? 0 : 6; x < W.width; x += 12) rect(g, x, y + 1, 1, 5, SCENERY.brick);
  }
  rect(g, 0, W.height - 8, W.width, 8, SCENERY.floor);
  for (let x = 0; x < W.width; x += 6) rect(g, x, W.height - 8, 3, 1, SCENERY.floorLine);

  // buildings
  building(g, world.sponsor, SCENERY.sponsorWall, SCENERY.sponsorTrim, SCENERY.glass);
  sign(g, 'SPN', world.sponsor.door, world.sponsor.top + 4, SCENERY.sponsorTrim);
  world.sites.forEach((s, i) => {
    building(g, s, i % 2 ? SCENERY.wallB : SCENERY.wallA, SCENERY.siteTrim, SCENERY.glass);
    if (s.w >= 8) {
      // a small clinic flag on the roof
      rect(g, s.x + s.w - 6, s.top - 5, 5, 5, SCENERY.flag);
      rect(g, s.x + s.w - 4, s.top - 4, 1, 3, SCENERY.cross);
      rect(g, s.x + s.w - 5, s.top - 3, 3, 1, SCENERY.cross);
    }
  });
  building(g, world.lab, SCENERY.labWall, SCENERY.labTrim, SCENERY.labGlass);
  sign(g, 'LAB', world.lab.door, world.lab.top + 4, SCENERY.labTrim);
  building(g, world.dm, SCENERY.dmWall, SCENERY.dmTrim, SCENERY.dmGlass);
  sign(g, 'DM', world.dm.door, world.dm.top + 4, SCENERY.siteTrim);
  rect(g, world.dm.door + 14, world.dm.top - 10, 1, 10, SCENERY.mast);
  rect(g, world.dm.door + 13, world.dm.top - 11, 3, 1, SCENERY.cross);

  // the park, one area per final outcome
  const parkX = world.areas.length ? world.areas[0].x - 1 : 358;
  rect(g, parkX, 48, W.width - parkX, G - 48, SCENERY.park);
  rect(g, parkX, 48, W.width - parkX, 2, SCENERY.parkEdge);
  for (let x = parkX + 4; x < W.width - 2; x += 13) {
    const ty = 50 + Math.floor(hash01('tree|' + x) * 4);
    rect(g, x, ty, 9, 7, SCENERY.tree);
    rect(g, x + 2, ty - 2, 5, 2, SCENERY.treeTop);
    rect(g, x + 4, ty + 7, 1, 3, SCENERY.trunk);
  }
  for (const a of world.areas) {
    rect(g, a.x, 61, a.w, G - 61, SCENERY.area);
    rect(g, a.x, 60, a.w, 1, SCENERY.areaEdge);
    rect(g, a.x - 1, 60, 1, G - 60, SCENERY.areaSide);
  }

  // pipes, as the cartridges run
  const pipes = pipesOf(world);
  for (const [x0, x1, y] of pipes.h) hpipe(g, x0, x1, y);
  for (const [x, y0, y1] of pipes.v) vpipe(g, x, y0, y1);
  // a badge on each site's shaft, in the color of the site level
  for (const s of world.sites) {
    rect(g, s.door - 3, W.basementTop - 1, 7, 7, SCENERY.badgeEdge);
    rect(g, s.door - 2, W.basementTop, 5, 5, laneColor('site', palette));
  }

  // stations: a grey box with a stripe in the color of its event type
  for (const s of world.stations.values()) {
    const top = W.stationTop;
    const h = W.stationHeight;
    rect(g, s.x, top, s.w, h, SCENERY.station);
    rect(g, s.x, top, s.w, 1, SCENERY.stationLight);
    rect(g, s.x, top, 1, h, SCENERY.stationLight);
    rect(g, s.x, top + h - 1, s.w, 1, SCENERY.stationDark);
    rect(g, s.x + s.w - 1, top, 1, h, SCENERY.stationDark);
    rect(g, s.x + 1, top + 1, s.w - 2, 3, laneColor(s.id, palette));
    rect(g, s.x + 2, top + 6, s.w - 4, 7, SCENERY.screen);
    if (s.id === 'snapshot' && s.w >= 10) {
      // a small camera on the snapshot station's screen
      const cx = s.x + Math.floor(s.w / 2);
      rect(g, cx - 3, top + 7, 6, 5, SCENERY.camera);
      rect(g, cx - 1, top + 8, 2, 3, SCENERY.lens);
    }
  }

  // tank shells
  for (const t of world.tanks) {
    rect(g, t.x, W.tankTop, t.w, W.tankBottom - W.tankTop, SCENERY.tankShell);
    rect(g, t.x + 1, W.tankTop + 1, t.w - 2, W.tankBottom - W.tankTop - 2, SCENERY.tankInside);
    for (let y = W.tankTop + 8; y < W.tankBottom - 2; y += 8) rect(g, t.x + t.w - 3, y, 2, 1, SCENERY.tankRib);
    rect(g, t.x - 1, W.tankBottom, t.w + 2, 2, SCENERY.tankRib);
  }
}

function person(g, x, y, color) {
  rect(g, x + 1, y, 1, 1, SCENERY.skin);
  rect(g, x, y + 1, 3, 2, color);
  rect(g, x, y + 3, 1, 1, SCENERY.legs);
  rect(g, x + 2, y + 3, 1, 1, SCENERY.legs);
}

/**
 * Draw what changes from day to day and frame to frame, over the static layer.
 *
 * @param {CanvasRenderingContext2D} g
 * @param {object} world  From `buildWorld`.
 * @param {object} frame
 * @param {object} frame.scene        From `sceneAt`.
 * @param {Array<{id: string, x: number, y: number, status: string}>} frame.people  People where they are now.
 * @param {Array<{x: number, y: number, table: string, mine: boolean}>} frame.carts  Cartridges on their way.
 * @param {Record<string, number>} [frame.inFlight]  Cartridges on their way, per table (not in the tank yet).
 * @param {?string} [frame.follow]     The participant followed.
 * @param {Record<string, number>} [frame.stationFlash]
 * @param {Record<string, number>} [frame.tankFlash]
 * @param {number} [frame.dmFlash]
 * @param {object} [palette=PALETTE]
 * @returns {void}
 */
export function paintDynamic(g, world, frame, palette = PALETTE) {
  const W = WORLD;
  const G = W.ground;
  const focus = (palette.ui && palette.ui.focus) || UI_COLORS.focus;
  const scene = frame.scene;
  const fol = frame.follow || null;
  const stationFlash = frame.stationFlash || {};
  const tankFlash = frame.tankFlash || {};
  const inFlight = frame.inFlight || {};

  // site doors and lit windows
  world.sites.forEach((s, i) => {
    const st = scene.sites[i];
    if (!st.open) {
      rect(g, s.door - 2, G - 8, 5, 8, SCENERY.doorShut);
      rect(g, s.door - 2, G - 5, 5, 1, SCENERY.door);
    }
    for (let k = 0; k < st.lit; k++) rect(g, s.windows[k][0], s.windows[k][1], 3, 3, SCENERY.glassLit);
  });

  // data management flashes when a snapshot is taken
  if (frame.dmFlash > 0) {
    const on = Math.floor(frame.dmFlash * 10) % 2 === 0;
    const dm = world.dm;
    for (let y = dm.top + 11; y < G - 12; y += 6) {
      for (let x = dm.x + 3; x < dm.x + dm.w - 4; x += 5) rect(g, x, y, 3, 3, on ? SCENERY.flashWhite : focus);
    }
  }

  // stations: a screen that lights when they handle an event, and a bar that grows with the events so far
  scene.stations.forEach((st) => {
    const s = world.stations.get(st.id);
    if (!s) return;
    const f = stationFlash[st.id] || 0;
    if (f > 0) rect(g, s.x + 2, W.stationTop + 6, s.w - 4, 7, f > 0.5 ? focus : SCENERY.screenOn);
    const bars = Math.min(s.w - 6, Math.ceil(Math.log(1 + st.events) * 1.6));
    if (bars > 0) rect(g, s.x + 3, W.stationTop + 15, bars, 1, SCENERY.bar);
    if (f > 0.5) {
      g.strokeStyle = focus;
      g.lineWidth = 1;
      g.strokeRect(s.x - 1.5, W.stationTop - 1.5, s.w + 3, W.stationHeight + 3);
    }
  });

  // tanks fill as rows land
  scene.tanks.forEach((t, i) => {
    const geo = world.tanks[i];
    const landed = Math.max(0, t.count - (inFlight[t.table] || 0));
    const h = tankLevel(landed, world.maxTotal);
    if (h > 0) {
      rect(g, geo.x + 1, W.tankBottom - 1 - h, geo.w - 2, h, tableColor(t.table, palette));
      rect(g, geo.x + 1, W.tankBottom - 1 - h, geo.w - 2, 1, SCENERY.flashWhite);
      for (let y = W.tankBottom - 4; y > W.tankBottom - 1 - h; y -= 4) {
        if (geo.w > 6) rect(g, geo.x + 3 + (y % 8 ? 0 : Math.min(6, geo.w - 6)), y, 2, 1, SCENERY.tankShine);
      }
    }
    if ((tankFlash[t.table] || 0) > 0) {
      g.strokeStyle = focus;
      g.lineWidth = 1;
      g.strokeRect(geo.x - 1.5, W.tankTop - 1.5, geo.w + 3, W.tankBottom - W.tankTop + 3);
    }
  });

  // cartridges: one per row, colored by its table; the followed person's framed
  const mine = [];
  g.globalAlpha = fol ? 0.45 : 1;
  for (const c of frame.carts) {
    if (c.mine) {
      mine.push(c);
      continue;
    }
    rect(g, c.x - 1, c.y - 1, 3, 3, SCENERY.cartEdge);
    rect(g, c.x - 1, c.y - 1, 2, 2, tableColor(c.table, palette));
  }
  g.globalAlpha = 1;
  for (const c of mine) {
    rect(g, c.x - 3, c.y - 3, 7, 7, focus);
    rect(g, c.x - 2, c.y - 2, 5, 5, SCENERY.cartEdge);
    rect(g, c.x - 1, c.y - 1, 3, 3, tableColor(c.table, palette));
  }

  // people, colored by status; everyone else dims while one is followed
  let followed = null;
  g.globalAlpha = fol ? 0.3 : 1;
  for (const p of frame.people) {
    if (fol && p.id === fol) {
      followed = p;
      continue;
    }
    person(g, Math.round(p.x), Math.round(p.y), statusColor(p.status, palette));
  }
  g.globalAlpha = 1;
  if (followed) {
    const x = Math.round(followed.x);
    const y = Math.round(followed.y);
    g.strokeStyle = focus;
    g.lineWidth = 1;
    g.strokeRect(x - 1.5, y - 1.5, 6, 7);
    rect(g, x, y - 6, 3, 1, focus);
    rect(g, x + 1, y - 5, 1, 2, focus);
    person(g, x, y, statusColor(followed.status, palette));
  }
}
