import { canonicalJson, hashCanonicalRecords } from '../../hash/CanonicalRecordHash'
import { defaultStillHold, renderClipLength, type RenderComposition, type RenderCompositionSource } from './renderComposition'
import { compositable, deliveredPasses, passNames, type RenderPass } from './renderPasses'

export const emptyComposition: RenderComposition = { version: 1, fps: 30, layers: [
  { id: 'object', name: 'Object', visible: true, clips: [] },
  { id: 'base', name: 'Base', visible: true, clips: [] },
] }

/** Compare persisted clip metadata independently of key order, absent
 * optional fields and the UI's initial empty composition. */
export function compositionRevision(composition: RenderComposition | null) {
  return hashCanonicalRecords('render-composition-v1', [canonicalJson(JSON.parse(JSON.stringify(composition)))])
}

type Output = RenderCompositionSource & Parameters<typeof deliveredPasses>[0]

/** Construct one immutable insertion, with derived coverage clips initially
 * hidden. Beauty appends to Base or Object unless an explicit lane is given.
 * Data-only selections align with the playhead supplied by the caller. */
export function placeRenderLayers(composition: RenderComposition, sources: ReadonlyMap<string, Output>,
  jobId: string, selected: RenderPass[], start?: number, layerId?: string) {
  const job = sources.get(jobId)
  if (!job) throw new Error('The render output is unavailable.')
  const passes = deliveredPasses(job).filter(pass => compositable(pass) && selected.includes(pass))
  if (!passes.length || passes.length !== selected.length) throw new Error('Choose existing render layers only.')
  const lane = composition.layers.find(layer => layer.id === layerId)
    ?? composition.layers.find(layer => layer.id === (job.target?.mode === 'only' ? 'object' : 'base'))
    ?? composition.layers.at(-1)
  if (!lane) throw new Error('Add a timeline layer first.')
  const position = start ?? Math.max(0, ...lane.clips.map(clip =>
    clip.start + renderClipLength(clip, sources.get(clip.jobId), composition.fps)))
  const clips = passes.map(pass => ({ pass, id: crypto.randomUUID(), jobId, start: position, inFrame: 0,
    outFrame: job.frameCount, hold: job.frameCount === 1 ? defaultStillHold(composition.fps) : 1 }))
  const coverage = clips.filter(clip => clip.pass !== 'beauty').map(clip => ({
    id: crypto.randomUUID(), name: passNames[clip.pass], visible: ['clean','outline','dof'].includes(clip.pass) && !passes.includes('beauty') && clip.pass===passes.find(p=>['clean','outline','dof'].includes(p)), clips: [clip],
  }))
  const first = clips[0]
  const layers = composition.layers.map(layer => layer === lane && first.pass === 'beauty'
    ? { ...layer, clips: [...layer.clips, first] } : layer)
  return { composition: { ...composition, layers: [...coverage, ...layers] },
    layerId: first.pass === 'beauty' ? lane.id : coverage[0].id, clip: first }
}
