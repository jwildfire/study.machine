/**
 * The stage: one 960 x 600 box, scaled as a whole to fit its host element.
 *
 * - The box is letterboxed and centered in the host, and never reflowed: it is
 *   always laid out at 960 x 600 and shrunk or grown with a CSS transform.
 * - Pixel views get a 480 x 300 canvas shown at 2x with nearest-neighbor
 *   scaling (`image-rendering: pixelated`). They draw in 480 x 300 units.
 * - Vector views get a canvas whose backing store is 960 x 600 times the device
 *   pixel ratio; its context is pre-scaled so they draw in 960 x 600 units.
 * - A ResizeObserver refits the box when the host changes size.
 *
 * Shared styling lives in `core/stage.css`, which the host page links. The few
 * properties the stage cannot work without are also set from script on the
 * elements it creates, so a view still lays out if the stylesheet is missing.
 *
 * @module core/stage
 */

/** Logical stage width in CSS pixels. */
export const STAGE_WIDTH = 960;
/** Logical stage height in CSS pixels. */
export const STAGE_HEIGHT = 600;
/** Pixel-mode drawing width (shown at 2x). */
export const PIXEL_WIDTH = 480;
/** Pixel-mode drawing height (shown at 2x). */
export const PIXEL_HEIGHT = 300;

/**
 * Work out how to fit the stage into a box: the largest uniform scale that
 * fits, and the offsets that center it.
 *
 * @param {number} boxWidth             Host width in CSS pixels.
 * @param {number} boxHeight            Host height in CSS pixels. 0 or less means
 *                                      "no height yet": fit by width alone.
 * @param {number} [stageWidth=960]
 * @param {number} [stageHeight=600]
 * @returns {{scale: number, offsetX: number, offsetY: number, width: number, height: number}}
 *   `width` and `height` are the scaled stage size in CSS pixels.
 */
export function computeFit(boxWidth, boxHeight, stageWidth = STAGE_WIDTH, stageHeight = STAGE_HEIGHT) {
  const bw = Number.isFinite(boxWidth) && boxWidth > 0 ? boxWidth : 0;
  const bh = Number.isFinite(boxHeight) && boxHeight > 0 ? boxHeight : 0;
  if (bw === 0) return { scale: 0, offsetX: 0, offsetY: 0, width: 0, height: 0 };
  const scale = bh === 0 ? bw / stageWidth : Math.min(bw / stageWidth, bh / stageHeight);
  const width = stageWidth * scale;
  const height = stageHeight * scale;
  const offsetX = (bw - width) / 2;
  const offsetY = bh === 0 ? 0 : (bh - height) / 2;
  return { scale, offsetX, offsetY, width, height };
}

/**
 * Work out the canvas sizes for a mode.
 *
 * @param {boolean} pixel     Pixel mode or vector mode.
 * @param {number} [dpr=1]    Device pixel ratio (vector mode only).
 * @returns {{width: number, height: number, canvasWidth: number, canvasHeight: number, ctxScale: number}}
 *   `width`/`height`: the units a view draws in. `canvasWidth`/`canvasHeight`:
 *   the backing store. `ctxScale`: the scale already applied to the context.
 */
export function canvasSize(pixel, dpr = 1) {
  if (pixel) {
    return { width: PIXEL_WIDTH, height: PIXEL_HEIGHT, canvasWidth: PIXEL_WIDTH, canvasHeight: PIXEL_HEIGHT, ctxScale: 1 };
  }
  const ratio = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  return {
    width: STAGE_WIDTH,
    height: STAGE_HEIGHT,
    canvasWidth: Math.round(STAGE_WIDTH * ratio),
    canvasHeight: Math.round(STAGE_HEIGHT * ratio),
    ctxScale: ratio,
  };
}

/**
 * Turn a pointer position into drawing units.
 *
 * @param {number} clientX       Pointer x, as in a MouseEvent.
 * @param {number} clientY       Pointer y.
 * @param {{left: number, top: number, width: number, height: number}} rect
 *   The on-screen box of the stage (`getBoundingClientRect()` of the stage root,
 *   which includes the scale transform).
 * @param {number} width         Drawing width (480 or 960).
 * @param {number} height        Drawing height (300 or 600).
 * @returns {{x: number, y: number, inside: boolean}}
 */
export function toStageCoords(clientX, clientY, rect, width, height) {
  if (!rect || !(rect.width > 0) || !(rect.height > 0)) return { x: NaN, y: NaN, inside: false };
  const x = ((clientX - rect.left) / rect.width) * width;
  const y = ((clientY - rect.top) / rect.height) * height;
  return { x, y, inside: x >= 0 && y >= 0 && x < width && y < height };
}

/**
 * @typedef {object} Stage
 * @property {HTMLElement} root            The 960 x 600 box. Views may add elements to it.
 * @property {HTMLCanvasElement} canvas    The drawing canvas.
 * @property {CanvasRenderingContext2D|null} ctx  Its 2D context, pre-scaled.
 * @property {number} width                Drawing width: 480 (pixel) or 960 (vector).
 * @property {number} height               Drawing height: 300 (pixel) or 600 (vector).
 * @property {boolean} pixel               Pixel mode or vector mode.
 * @property {(clientX: number, clientY: number) => {x: number, y: number, inside: boolean}} toStage
 *   Pointer position to drawing units.
 * @property {(fn: (fit: ReturnType<typeof computeFit>) => void) => (() => void)} onResize
 *   Listen for refits. Returns a function that removes the listener.
 * @property {() => ReturnType<typeof computeFit>} fit  Refit now and return the result.
 * @property {() => void} destroy          Remove everything the stage added and stop observing.
 */

/**
 * Make a stage inside `el`. Only `el` is touched: the stage adds one child
 * (the frame) and removes it again on `destroy()`.
 *
 * @param {HTMLElement} el                   The host element.
 * @param {{pixel?: boolean, devicePixelRatio?: number}} [options]
 *   `pixel`: pixel mode (default false). `devicePixelRatio`: override for tests;
 *   defaults to the window's ratio.
 * @returns {Stage}
 */
export function createStage(el, options = {}) {
  if (!el || typeof el.appendChild !== 'function') throw new TypeError('createStage: needs an element');
  const doc = el.ownerDocument;
  const view = doc.defaultView || {};
  const pixel = Boolean(options.pixel);
  const dpr = options.devicePixelRatio ?? view.devicePixelRatio ?? 1;
  const size = canvasSize(pixel, dpr);

  const frame = doc.createElement('div');
  frame.setAttribute('class', 'sm-stage-frame');
  frame.style.setProperty('position', 'relative');
  frame.style.setProperty('overflow', 'hidden');
  // Fill the host. When the host has no set height, `height: 100%` falls back
  // to auto and the aspect ratio gives the frame the stage's shape instead.
  frame.style.setProperty('width', '100%');
  frame.style.setProperty('height', '100%');
  frame.style.setProperty('aspect-ratio', `${STAGE_WIDTH} / ${STAGE_HEIGHT}`);

  const root = doc.createElement('div');
  root.setAttribute('class', pixel ? 'sm-stage sm-stage-pixel' : 'sm-stage sm-stage-vector');
  root.style.setProperty('position', 'absolute');
  root.style.setProperty('left', '0');
  root.style.setProperty('top', '0');
  root.style.setProperty('width', STAGE_WIDTH + 'px');
  root.style.setProperty('height', STAGE_HEIGHT + 'px');
  root.style.setProperty('transform-origin', '0 0');

  const canvas = doc.createElement('canvas');
  canvas.setAttribute('class', 'sm-stage-canvas');
  canvas.width = size.canvasWidth;
  canvas.height = size.canvasHeight;
  canvas.style.setProperty('position', 'absolute');
  canvas.style.setProperty('left', '0');
  canvas.style.setProperty('top', '0');
  canvas.style.setProperty('width', STAGE_WIDTH + 'px');
  canvas.style.setProperty('height', STAGE_HEIGHT + 'px');
  if (pixel) canvas.style.setProperty('image-rendering', 'pixelated');

  const ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
  if (ctx) {
    if (typeof ctx.setTransform === 'function') ctx.setTransform(size.ctxScale, 0, 0, size.ctxScale, 0, 0);
    if (pixel) ctx.imageSmoothingEnabled = false;
  }

  root.appendChild(canvas);
  frame.appendChild(root);
  el.appendChild(frame);

  const listeners = new Set();
  let last = null;
  let destroyed = false;

  function fit() {
    if (destroyed) return last;
    const box = computeFit(frame.clientWidth, frame.clientHeight);
    root.style.setProperty('transform', `translate(${box.offsetX}px, ${box.offsetY}px) scale(${box.scale})`);
    last = box;
    for (const fn of Array.from(listeners)) fn(box);
    return box;
  }

  let observer = null;
  if (typeof view.ResizeObserver === 'function') {
    observer = new view.ResizeObserver(() => fit());
    observer.observe(frame);
  }
  fit();

  return {
    root,
    canvas,
    ctx,
    width: size.width,
    height: size.height,
    pixel,
    toStage(clientX, clientY) {
      const rect = typeof root.getBoundingClientRect === 'function' ? root.getBoundingClientRect() : null;
      return toStageCoords(clientX, clientY, rect, size.width, size.height);
    },
    onResize(fn) {
      if (typeof fn !== 'function') throw new TypeError('stage.onResize: needs a function');
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    fit,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (observer) observer.disconnect();
      listeners.clear();
      if (frame.parentNode === el) el.removeChild(frame);
    },
  };
}
