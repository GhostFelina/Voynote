/**
 * @voynote/canvas — the neural canvas engine.
 *
 * Renderer-agnostic by construction: `Viewport`, `SpatialIndex`, `ForceLayout`
 * and `BarnesHutTree` contain no drawing code at all, so the mobile app can
 * reuse them behind a Skia renderer while the web app uses the Canvas2D one in
 * `renderer.ts`.
 */

export { Viewport, wheelToZoomFactor, type ViewportState } from './viewport';
export { SpatialIndex, BarnesHutTree } from './quadtree';
export {
  ForceLayout,
  DEFAULT_LAYOUT,
  type LayoutSettings,
  type LayoutBody,
  type LayoutLink,
} from './layout';
export { GlowCache, parseColor, rgba } from './glow';
export {
  BodyCache,
  BODY_TEXTURE_SIZE,
  drawCometTail,
  drawIrregular,
  drawRings,
  drawSlices,
  limb,
  shade,
} from './bodies';
export { paintBodyPreview, paintGalaxyPreview } from './preview';
export {
  NeuralRenderer,
  DEFAULT_RENDER_OPTIONS,
  type RenderOptions,
  type RenderStats,
  type Surface,
} from './renderer';
export { CanvasEngine, type EngineCallbacks, type EngineOptions } from './engine';
export {
  GargantuaLayer,
  GARGANTUA_INFLUENCE,
  DEFAULT_GARGANTUA,
  type GargantuaFrame,
  type GargantuaSettings,
} from './gargantua-gl';
