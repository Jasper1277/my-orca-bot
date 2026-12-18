/**
 * Static entry point for the vendored Grok Bot avatar renderer
 * (RongleCat/grok-bot-avatar-engine, MIT).
 *
 * Only the pure, DOM-free renderer is re-exported here: our panel paints each
 * avatar to an SVG string, then layers its own CSS/SVG motion (breathing,
 * blinking, pointer gaze, poke feedback) on top of that markup.
 */
export {
  appearanceOf,
  renderAvatarSvg,
} from './render.mjs'
export {
  BODIES,
  COLORS,
  COMPACT_SIZE,
  SHAPES,
  STATES,
  bodyFor,
  client,
  colorValue,
  paintOf,
  pinnedColor,
  resolveAvatar,
} from './engine.mjs'
