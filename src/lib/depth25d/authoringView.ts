import { isSpatialMeshModifierType } from '../mesh2d/spatial25d/types'
import type { Layer } from '../types'
import type { ChronoScene } from '../types'
import { newDepth25DCamera } from './camera'
const spatialPath=(path:string)=>/^(?:depth25d|camera25d|mesh2d\.(?:spatial|spatialOperations))(?:\.|$)/.test(path)
const drivers=(layer:Layer|undefined)=>JSON.stringify([layer?.propertyExpressions?.fields,layer?.inputExpressions?.fields,layer?.paramBindings].map(fields=>Object.entries(fields??{}).filter(([path])=>spatialPath(path))))
const meshSpatialState=(layer:Layer|undefined)=>JSON.stringify({depth:layer?.mesh2d?.spatial,operations:layer?.mesh2d?.spatialOperations,modifiers:layer?.modifierStack?.modifiers.filter(m=>isSpatialMeshModifierType(m.type))??[]})
const spatialTrack=(target:string)=>/^layers\.[^.]+\.(?:depth25d|camera25d|mesh2d\.(?:spatial|spatialOperations))\./.test(target)
export type Depth25DView = 'flat2d' | 'perspective'
const previewScenes = new WeakMap<ChronoScene, ChronoScene>()

/** Editor-only inspection projection. With no authored camera, borrow one
 * default view per immutable source snapshot. Never persist this copy or its
 * synthetic camera; output always receives the original scene. */
export function depth25DInspectionScene(scene: ChronoScene, view: Depth25DView): ChronoScene {
  const settings = scene.composition.depth25d
  if (view === 'flat2d') return settings?.enabled
    ? { ...scene, composition: { ...scene.composition, depth25d: { ...settings, enabled: false } } }
    : scene
  if (settings && scene.layers.some(layer => layer.id === settings.cameraId && layer.camera25d)) {
    return settings.enabled ? scene : { ...scene, composition: { ...scene.composition, depth25d: { ...settings, enabled: true } } }
  }
  const cached = previewScenes.get(scene)
  if (cached) return cached
  const camera = newDepth25DCamera()
  const preview: ChronoScene = { ...scene, layers: [...scene.layers, camera], composition: { ...scene.composition,
    depth25d: { ...settings, schemaVersion: settings?.schemaVersion ?? 1, enabled: true, cameraId: camera.id } } }
  previewScenes.set(scene, preview)
  return preview
}
/** Central editor admission: flat inspection may preserve/delete/copy existing
 * spatial data, but cannot assign depth/tilt/camera poses or their keys. Undo,
 * load and playback are not edits and do not use this guard. copies maps new
 * IDs to existing source IDs; only unchanged copied spatial payload is admitted. */
export function assertDepth25DEditView(before: ChronoScene, after: ChronoScene, view: Depth25DView, copies: ReadonlyMap<string,string> = new Map()): void {
  if (before === after || view === 'perspective') return
  const old = new Map(before.layers.map(layer => [layer.id, layer]))
  for (const layer of after.layers) {
    const previous = old.get(layer.id)
    const copiedFrom=copies.get(layer.id), source=copiedFrom?old.get(copiedFrom):undefined
    if (!previous && source && JSON.stringify(source.depth25d)===JSON.stringify(layer.depth25d)
      && JSON.stringify(source.camera25d)===JSON.stringify(layer.camera25d) && meshSpatialState(source)===meshSpatialState(layer))continue
    if (JSON.stringify(previous?.depth25d) !== JSON.stringify(layer.depth25d)
      || JSON.stringify(previous?.camera25d) !== JSON.stringify(layer.camera25d)||meshSpatialState(previous)!==meshSpatialState(layer)||drivers(previous)!==drivers(layer)) throw new Error('Switch the viewport to Perspective before editing vertex Z, depth, tilt, spatial modifiers or camera pose.')
  }
  for(const timeline of before.timelines) {
    const updated=after.timelines.find(t=>t.id===timeline.id)
    if(!updated)continue
    for(const track of timeline.tracks)if(spatialTrack(track.target)
      &&after.layers.some(l=>l.id===track.target.split('.')[1])&&!updated.tracks.some(t=>t.target===track.target))throw new Error('Spatial keys are read-only in Flat view.')
  }
  // Missing optional collections and empty collections contribute the same
  // spatial drivers. Adding the first flat Wire must remain a flat edit.
  const includeDriver = (id = '') => !copies.has(id) || old.has(id)
  const spatialBindings = (scene: ChronoScene) => JSON.stringify([
    (scene.bindings ?? []).filter(binding => binding.target.type === 'layerProperty'
      && spatialPath(binding.target.property ?? '') && includeDriver(binding.target.layerId)),
    (scene.parameterWires ?? []).filter(wire => spatialPath(wire.target.propertyPath ?? '') && includeDriver(wire.target.layerId)),
  ])
  if (spatialBindings(before) !== spatialBindings(after)) throw new Error('Switch to Perspective before changing spatial drivers.')
  const tracks = new Map(before.timelines.flatMap(t => t.tracks.map(track => [t.id + ':' + track.target, track] as const)))
  for (const timeline of after.timelines) for (const track of timeline.tracks) {
    if (!spatialTrack(track.target)) continue
    if (copies.has(track.target.split('.')[1]) && !old.has(track.target.split('.')[1])) continue
    if (JSON.stringify(tracks.get(timeline.id + ':' + track.target)) !== JSON.stringify(track)) throw new Error('Spatial keys are read-only in the flat 2D viewport. Switch to Perspective.')
  }
}
