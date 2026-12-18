import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeFit, canvasSize, toStageCoords, createStage, STAGE_WIDTH, STAGE_HEIGHT } from '../core/stage.js';
import { createFakeDocument } from './helpers/fake-dom.js';

const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} vs ${b}`);

test('computeFit letterboxes and centers', () => {
  // exact fit
  assert.deepEqual(computeFit(960, 600), { scale: 1, offsetX: 0, offsetY: 0, width: 960, height: 600 });
  // wider box: bars left and right
  const wide = computeFit(1200, 600);
  assert.equal(wide.scale, 1);
  assert.equal(wide.offsetX, 120);
  assert.equal(wide.offsetY, 0);
  // taller box: bars top and bottom
  const tall = computeFit(480, 600);
  assert.equal(tall.scale, 0.5);
  assert.equal(tall.offsetX, 0);
  assert.equal(tall.offsetY, 150);
  // growing past 1
  const big = computeFit(1920, 1500);
  assert.equal(big.scale, 2);
  assert.equal(big.offsetY, 150);
  // the scaled stage always fits inside the box
  for (const [w, hgt] of [[333, 777], [1000, 10], [1, 1], [961, 601]]) {
    const f = computeFit(w, hgt);
    assert.ok(f.width <= w + 1e-9 && f.height <= hgt + 1e-9, `${w}x${hgt}`);
    close(f.width / f.height, STAGE_WIDTH / STAGE_HEIGHT, 'aspect');
    close(f.offsetX * 2 + f.width, w, 'centered x');
    close(f.offsetY * 2 + f.height, hgt, 'centered y');
  }
});

test('computeFit with no height fits by width; with no width it is empty', () => {
  const f = computeFit(480, 0);
  assert.equal(f.scale, 0.5);
  assert.equal(f.height, 300);
  assert.equal(f.offsetY, 0);
  assert.equal(computeFit(0, 600).scale, 0);
  assert.equal(computeFit(NaN, 600).scale, 0);
});

test('canvasSize for pixel and vector modes', () => {
  assert.deepEqual(canvasSize(true, 3), { width: 480, height: 300, canvasWidth: 480, canvasHeight: 300, ctxScale: 1 });
  assert.deepEqual(canvasSize(false, 2), { width: 960, height: 600, canvasWidth: 1920, canvasHeight: 1200, ctxScale: 2 });
  assert.deepEqual(canvasSize(false, 1.5), { width: 960, height: 600, canvasWidth: 1440, canvasHeight: 900, ctxScale: 1.5 });
  assert.equal(canvasSize(false, 0).ctxScale, 1);
  assert.equal(canvasSize(false, NaN).ctxScale, 1);
});

test('toStageCoords maps the screen box to drawing units', () => {
  const rect = { left: 100, top: 50, width: 480, height: 300 }; // a stage shown at half size
  assert.deepEqual(toStageCoords(100, 50, rect, 960, 600), { x: 0, y: 0, inside: true });
  assert.deepEqual(toStageCoords(340, 200, rect, 960, 600), { x: 480, y: 300, inside: true });
  assert.deepEqual(toStageCoords(340, 200, rect, 480, 300), { x: 240, y: 150, inside: true });
  assert.equal(toStageCoords(580, 200, rect, 960, 600).inside, false);
  assert.equal(toStageCoords(99, 200, rect, 960, 600).inside, false);
  assert.equal(toStageCoords(1, 1, null, 960, 600).inside, false);
  assert.equal(toStageCoords(1, 1, { left: 0, top: 0, width: 0, height: 0 }, 960, 600).inside, false);
});

test('createStage in pixel mode', () => {
  const doc = createFakeDocument();
  const host = doc.createElement('div');
  const stage = createStage(host, { pixel: true, devicePixelRatio: 2 });
  assert.equal(host.childNodes.length, 1);
  const frame = host.childNodes[0];
  assert.ok(frame.hasClass('sm-stage-frame'));
  assert.equal(frame.childNodes[0], stage.root);
  assert.ok(stage.root.hasClass('sm-stage-pixel'));
  assert.equal(stage.pixel, true);
  assert.equal(stage.width, 480);
  assert.equal(stage.height, 300);
  assert.equal(stage.canvas.width, 480);
  assert.equal(stage.canvas.height, 300);
  assert.equal(stage.canvas.style.getPropertyValue('width'), '960px');
  assert.equal(stage.canvas.style.getPropertyValue('height'), '600px');
  assert.equal(stage.canvas.style.getPropertyValue('image-rendering'), 'pixelated');
  assert.equal(stage.ctx.imageSmoothingEnabled, false);
  assert.equal(stage.root.style.getPropertyValue('width'), '960px');
  assert.equal(stage.root.style.getPropertyValue('transform-origin'), '0 0');
  stage.destroy();
  assert.equal(host.childNodes.length, 0);
  assert.deepEqual(doc.forbidden, []);
});

test('createStage in vector mode scales the context by the device pixel ratio', () => {
  const doc = createFakeDocument();
  const host = doc.createElement('div');
  const stage = createStage(host, { devicePixelRatio: 2 });
  assert.equal(stage.width, 960);
  assert.equal(stage.height, 600);
  assert.equal(stage.canvas.width, 1920);
  assert.equal(stage.canvas.height, 1200);
  assert.deepEqual(stage.ctx.transform, [2, 0, 0, 2, 0, 0]);
  assert.equal(stage.canvas.style.getPropertyValue('image-rendering'), '');
  stage.destroy();
});

test('createStage fits, observes resizes, maps pointers and cleans up', () => {
  const doc = createFakeDocument();
  const observers = [];
  doc.defaultView.ResizeObserver = class {
    constructor(cb) {
      this.cb = cb;
      this.observed = [];
      this.disconnected = false;
      observers.push(this);
    }
    observe(el) {
      this.observed.push(el);
    }
    disconnect() {
      this.disconnected = true;
    }
  };
  const host = doc.createElement('div');
  const stage = createStage(host, { devicePixelRatio: 1 });
  const frame = host.childNodes[0];
  assert.equal(observers.length, 1);
  assert.deepEqual(observers[0].observed, [frame]);

  const fits = [];
  const off = stage.onResize((f) => fits.push(f));
  frame.clientWidth = 1200;
  frame.clientHeight = 600;
  observers[0].cb([]);
  assert.equal(fits.length, 1);
  assert.equal(stage.root.style.getPropertyValue('transform'), 'translate(120px, 0px) scale(1)');

  frame.clientWidth = 480;
  frame.clientHeight = 600;
  observers[0].cb([]);
  assert.equal(stage.root.style.getPropertyValue('transform'), 'translate(0px, 150px) scale(0.5)');

  stage.root.rect = { left: 0, top: 150, width: 480, height: 300 };
  assert.deepEqual(stage.toStage(240, 300), { x: 480, y: 300, inside: true });

  off();
  observers[0].cb([]);
  assert.equal(fits.length, 2); // two refits seen, none after off()
  assert.throws(() => stage.onResize('x'), TypeError);

  stage.destroy();
  stage.destroy();
  assert.equal(observers[0].disconnected, true);
  assert.equal(host.childNodes.length, 0);
});

test('two stages share a host without touching each other', () => {
  const doc = createFakeDocument();
  const host = doc.createElement('div');
  const a = createStage(host, { pixel: true });
  const b = createStage(host, { pixel: false });
  assert.equal(host.childNodes.length, 2);
  a.destroy();
  assert.equal(host.childNodes.length, 1);
  assert.equal(host.childNodes[0].childNodes[0], b.root);
  b.destroy();
  assert.equal(host.childNodes.length, 0);
  assert.throws(() => createStage(null), TypeError);
});
