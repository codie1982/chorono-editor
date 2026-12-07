import type { ModelCursorPreferences } from './modelCursorPreferences'

const glyphs = {
  crosshair: 'M10 2v6m0 4v6M2 10h6m4 0h6m-8-2v4m-2-2h4',
  grab: 'M5.5 17V8a1.5 1.5 0 0 1 3 0V5a1.5 1.5 0 0 1 3 0v3a1.5 1.5 0 0 1 3 0v2a1.5 1.5 0 0 1 2.5 1v3c0 2.2-1.7 4-4 4H9c-1.3 0-2.6-.4-3.5-1Z',
  grabbing: 'M4 11V8a2 2 0 0 1 4 0V6a2 2 0 0 1 4 0v2a2 2 0 0 1 4 0v5a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4v-2m4-3v3m4-3v3',
  select: 'M10 3v14M3 10h14', add: 'M3 2v12l3-3 3 5 2-1-3-5 4-1zM16 10v7m-3.5-3.5h7',
  subtract: 'M3 2v12l3-3 3 5 2-1-3-5 4-1zM12.5 13.5h7',
  vertex: 'M8 8h4v4H8zM10 2v4m0 8v4M2 10h4m8 0h4',
  edge: 'm3 17 14-14M7 7l6 6M7 7h4m2 6v-4',
  polygon: 'M4 4h12v12H4zM10 7v6m-3-3h6',
  move: 'M10 2v16M2 10h16M10 2 7.5 5M10 2l2.5 3M10 18l-2.5-3M10 18l2.5-3M2 10l3-2.5M2 10l3 2.5M18 10l-3-2.5M18 10l-3 2.5',
  rotate: 'M16.5 7a7 7 0 1 0 .5 5M16.5 7V2.5m0 4.5H12',
  scale: 'M4 16 16 4M10 4h6v6M4 10v6h6',
  orbit: 'M2.5 10a7.5 7.5 0 0 1 13-5m2 5a7.5 7.5 0 0 1-13 5m11-10V2m0 3h-3m-8 10v3m0-3h3m2.5-7a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z',
  dolly: 'M13 8a5 5 0 1 0-10 0 5 5 0 0 0 10 0Zm-1.5 3.5 5 5M8 5.5v5m-2.5-2.5h5',
  extrude: 'M4 13l6 4 6-4-6-4zM10 11V2m-3 3 3-3 3 3',
  bevel: 'M3 15h14m-12 0 3-8h4l3 8m-5-9V2m-2 2 2-2 2 2',
  inset: 'M3 3h14v14H3zM7 7h6v6H7z',
  weld: 'M3 7h4v4H3zm10 0h4v4h-4zM7 9h6m-3-3v6m-3 2 3 3 3-3',
  bridge: 'M3 5v12m14-12v12M3 8h14M3 14h14M8 8v6m4-6v6',
  chamfer: 'M4 16V8l4-4h8M4 8l4 4m0-8 4 4',
  fillet: 'M4 16v-5a7 7 0 0 1 7-7h5m-7 8 3-3',
} as const

type ModelCursorGlyph = keyof typeof glyphs
export type ModelMeshCursor = Extract<ModelCursorGlyph, 'extrude' | 'bevel' | 'inset' | 'weld' | 'bridge' | 'chamfer' | 'fillet'>
export type ModelCursorKind = ModelCursorGlyph | 'default' | 'crosshair' | 'grab' | 'grabbing'
const cached = new Map<string, string>()

const meshCursors: Readonly<Record<string, ModelMeshCursor>> = {
  'extrude-face': 'extrude', 'extrude-boundary': 'extrude', 'bevel-face': 'bevel', 'inset-face': 'inset',
  'target-weld': 'weld', bridge: 'bridge', 'chamfer-edges': 'chamfer', 'fillet-edges': 'fillet',
}

/** Use a specialized glyph only for a mesh action admitted by the tool owner. */
export function modelMeshCursor(action?: string): ModelMeshCursor | undefined {
  return action && Object.hasOwn(meshCursors, action) ? meshCursors[action] : undefined
}

/** Materialize a bitmap-sized cursor via an inline stroke glyph. CSS-pixel
 * size/hotspot are explicit. Browser cursor fallback keeps native navigation. */
export function modelCursorStyle(kind: ModelCursorKind, settings: ModelCursorPreferences): string {
  const fallback = kind === 'grab' || kind === 'grabbing' || kind === 'move' || kind === 'default' ? kind
    : kind === 'dolly' ? 'ns-resize' : 'crosshair'
  if (!settings.contextual || !Object.hasOwn(glyphs, kind)) return fallback
  const key = `${kind}:${settings.size}`, saved = cached.get(key)
  if (saved) return saved
  const path = glyphs[kind as ModelCursorGlyph], size = settings.size
  const origin = kind === 'add' || kind === 'subtract' ? [Math.round(size * .15), Math.round(size * .1)] : [Math.round(size / 2), Math.round(size / 2)]
  const markup = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 20 20"><g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="${path}" stroke="#111827" stroke-width="3.5"/><path d="${path}" stroke="#f8fafc" stroke-width="1.5"/></g></svg>`
  const value = `url("data:image/svg+xml,${encodeURIComponent(markup)}") ${origin.join(' ')}, ${fallback}`
  cached.set(key, value)
  return value
}
