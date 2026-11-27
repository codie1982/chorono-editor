import type { ChronoScene } from '../types'
export type Depth25DView = 'flat2d' | 'perspective'
/** Editor-only inspection projection. Never persist this copy or dispatch it as
 * source; output always receives the original scene's camera-enabled setting. */
export function depth25DInspectionScene(scene: ChronoScene, view: Depth25DView): ChronoScene {
  const settings = scene.composition.depth25d
  const enabled = view === 'perspective' && scene.layers.some(layer=>layer.id===settings?.cameraId&&!!layer.camera25d)
  return !!settings?.enabled === enabled ? scene : { ...scene, composition: { ...scene.composition,
    depth25d: settings ? { ...settings, enabled } : undefined } }
}
/** Central editor admission: flat inspection may preserve/delete/copy existing
 * spatial data, but cannot assign depth/tilt/camera poses or their keys. Undo,
 * load and playback are not edits and do not use this guard. copies maps new
 * IDs to existing source IDs; only unchanged copied spatial payload is admitted. */
export function assertDepth25DEditView(before: ChronoScene, after: ChronoScene, view: Depth25DView, copies: ReadonlyMap<string,string> = new Map()): void {
  if (before === after || view==='perspective'&&after.layers.some(layer=>layer.id===after.composition.depth25d?.cameraId&&layer.camera25d)) return
  const old = new Map(before.layers.map(layer => [layer.id, layer]))
  for (const layer of after.layers) {
    const previous = old.get(layer.id)
    const copiedFrom=copies.get(layer.id), source=copiedFrom?old.get(copiedFrom):undefined
    if (!previous && source && JSON.stringify(source.depth25d)===JSON.stringify(layer.depth25d)
      && JSON.stringify(source.camera25d)===JSON.stringify(layer.camera25d))continue
    if (JSON.stringify(previous?.depth25d) !== JSON.stringify(layer.depth25d)
      || JSON.stringify(previous?.camera25d) !== JSON.stringify(layer.camera25d)) throw new Error('Switch the viewport to Perspective before editing depth, tilt or camera pose.')
  }
  for(const timeline of before.timelines) {
    const updated=after.timelines.find(t=>t.id===timeline.id)
    if(!updated)continue
    for(const track of timeline.tracks)if(/^layers\.[^.]+\.(depth25d|camera25d)\./.test(track.target)
      &&after.layers.some(l=>l.id===track.target.split('.')[1])&&!updated.tracks.some(t=>t.target===track.target))throw new Error('Spatial keys are read-only in Flat view.')
  }
  const tracks = new Map(before.timelines.flatMap(t => t.tracks.map(track => [t.id + ':' + track.target, track] as const)))
  for (const timeline of after.timelines) for (const track of timeline.tracks) {
    if (!/^layers\.[^.]+\.(depth25d|camera25d)\./.test(track.target)) continue
    if (copies.has(track.target.split('.')[1]) && !old.has(track.target.split('.')[1])) continue
    if (JSON.stringify(tracks.get(timeline.id + ':' + track.target)) !== JSON.stringify(track)) throw new Error('Spatial keys are read-only in the flat 2D viewport. Switch to Perspective.')
  }
}
