/**
 * study.machine core: the public API in one place.
 *
 * - The view contract: {@link module:core/contract}
 * - The stage: {@link module:core/stage}
 * - The study object and its helpers: {@link module:core/study}
 * - The seekable replay: {@link module:core/replay}
 * - The palette: {@link module:core/palette}
 * - The DOM helper: {@link module:core/dom}
 * - The event emitter: {@link module:core/emitter}
 * - The follow panel: {@link module:core/follow-panel}
 *
 * @module core
 */

export { CONTRACT_VERSION, SELECT_KINDS, HOST_SELECT_KINDS, EVENT_TYPES, HANDLE_METHODS, STAGE_SIZE, checkView, checkHandle, checkSelect } from './contract.js';
export { createEmitter } from './emitter.js';
export { clear, toggleClass, createDom, checkProp, checkTag, SVG_NS } from './dom.js';
export { createStage, computeFit, canvasSize, toStageCoords, STAGE_WIDTH, STAGE_HEIGHT, PIXEL_WIDTH, PIXEL_HEIGHT } from './stage.js';
export {
  PALETTE,
  STATUSES,
  STATUS_COLORS,
  STATUS_NAMES,
  TABLES,
  TABLE_COLORS,
  LANE_ORDER,
  LANE_COLORS,
  UI_COLORS,
  FALLBACK_COLOR,
  statusColor,
  statusName,
  tableColor,
  laneColor,
} from './palette.js';
export {
  OUTCOMES,
  SITE_FLAGS,
  siteFlagAt,
  validateStudy,
  parseDate,
  dateOf,
  rowsForEvent,
  eventsForParticipant,
  eventById,
  participantById,
  siteById,
} from './study.js';
export { PHASES, createReplay, statusOf, phaseBounds, phaseOn } from './replay.js';
export { mountFollowPanel, layoutTimeline, factsFor, tallyRows, eventDetail, laneOrder, cellText, typeLabel, TIMELINE_DEFAULTS } from './follow-panel.js';
