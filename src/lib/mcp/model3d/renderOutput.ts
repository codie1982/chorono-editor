import { applyModelBoxSequence } from '../../../components/canvas/model3d/modelBoxSequenceCommand'
import { sequenceAssets } from '../../model3d/render/boxSequence/manifest'
import { applyModelBoxOutput } from '../../../components/canvas/model3d/modelBoxOutputCommand'
import { modelBoxPictureCommand } from '../../../components/canvas/model3d/modelBoxPictureCommand'
import type { DesktopRenderJob } from '../../../components/desktop/desktopRender'
import type { EditorCommand } from '../../editor/commands-keyframe'
import { modelBoxSourceHash, modelBoxOutput, savedModelBoxFrame } from '../../model3d/render/modelBoxOutput'
import { selectModelBoxPicture } from '../../model3d/source/modelBoxSizing'
import { compositionRevision, emptyComposition, placeRenderLayers } from '../../model3d/render/renderOutputEdit'
import { validateRenderComposition, type RenderComposition } from '../../model3d/render/renderComposition'
import type { MCPHost } from '../editor'
import type { JsonObject } from '../protocol'
import { lookupDesktopRender } from './desktopRender'

type NativeOutput = Awaited<ReturnType<typeof lookupDesktopRender>>

/** Read only clips referencing this connection's output. Hash the full saved
 * composition to detect changes by the UI or another writer, including moves. */
export function readOutputEdits(value: RenderComposition | null, job: DesktopRenderJob) {
  const composition = value ?? emptyComposition
  return { outputRevision: compositionRevision(value), compositionFps: composition.fps,
    clips: composition.layers.flatMap((layer, layerIndex) => layer.clips.filter(clip => clip.jobId === job.id)
      .map(({ jobId: _, ...clip }) => ({ layerIndex, visible: layer.visible, pass: 'beauty', ...clip }))) }
}

/** Edit a private IPC snapshot, then compare and swap once under the native
 * composition lock. Layer-wide operations must not affect unrelated jobs. */
export async function editRenderOutput(output: NativeOutput, args: JsonObject, guard: () => void) {
  const { job, scope, api } = output
  const previous = await api.getComposition(...scope)
  if (compositionRevision(previous) !== args.expectedOutputRevision)
    throw new Error('Read the current outputRevision before editing.')
  const sources = new Map((await api.list(...scope)).filter(item => item.state === 'completed').map(item => [item.id, item]))
  let next = structuredClone(previous ?? emptyComposition)
  const changes: JsonObject[] = args.operation === 'batch' ? args.edits : [args]
  for (const change of changes) {
    next = applyClipChange(next, sources, job, change)
  }
  validateRenderComposition(next, sources)
  guard()
  await api.setComposition(...scope, next, previous)
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('chorono:render-composition', { detail: { scope, previous, next } }))
  return readOutputEdits(next, job)
}

/** Edit only the private clone. Validate all dependencies against the final batch. */
function applyClipChange(next: RenderComposition, sources: Map<string,DesktopRenderJob>, job: DesktopRenderJob, args: JsonObject) {
  if (args.operation === 'add_layers') {
    if (!args.passes?.length) throw new Error('Select one or more delivered passes.')
    next = placeRenderLayers(next, sources, job.id, args.passes, args.start).composition
  } else {
    const layer = next.layers.find(lane => lane.clips.some(clip => clip.id === args.clipId && clip.jobId === job.id))
    if (!layer) throw new Error('Choose a clip belonging to this render.')
    const clip = layer.clips.find(item => item.id === args.clipId)!
    if (args.operation === 'remove_clip') {
      layer.clips = layer.clips.filter(item => item !== clip)
      if (!layer.clips.length && clip.pass && clip.pass !== 'beauty' && !['base','object'].includes(layer.id))
        next.layers = next.layers.filter(item => item !== layer)
    } else {
      if ((args.visible !== undefined || args.layerIndex !== undefined) && layer.clips.some(item => item.jobId !== job.id))
        throw new Error('This layer is shared with another job.')
      if (args.clearInk) delete clip.ink
      if (args.ink) clip.ink = args.ink
      if (args.clearFocus) delete clip.focus
      if (args.focus) clip.focus = args.focus
      if (args.visible !== undefined) layer.visible = args.visible
      if (args.layerIndex !== undefined) {
        if (args.layerIndex >= next.layers.length) throw new Error('Choose an existing layer position.')
        next.layers.splice(next.layers.indexOf(layer), 1)
        next.layers.splice(args.layerIndex, 0, layer)
      }
      if (args.maskClipId !== undefined) {
        if (args.maskClipId && !next.layers.some(lane => lane.clips.some(item =>
          item.id === args.maskClipId && item.jobId === args.maskOutputId))) throw new Error('Choose an owned coverage clip.')
        clip.maskClipId = args.maskClipId || undefined
        clip.invertMask = false
      }
      if (args.invertMask && !clip.maskClipId) throw new Error('Bind a coverage clip first.')
      for (const key of ['opacity','blend','start','inFrame','outFrame','hold','invertMask'])
        if (args[key] !== undefined) Object.assign(clip, { [key]: args[key] })
    }
  }
  return next
}

/** Keep the active camera independent of the selected output camera. An old
 * job cannot silently replace a changed box. Live Preview must originate from
 * the actual imported frame, including the camera of a sequence cut. */
export async function applyRenderOutput(host: MCPHost, args: JsonObject, guard: () => void,
  commit: (command: EditorCommand) => JsonObject, signal?: AbortSignal) {
  const { editor } = host
  const source = editor.getScene()
  const output = await lookupDesktopRender(host, args.ref)
  const { job, scope, api } = output
  guard()
  if (job.state !== 'completed') throw new Error('Wait for a completed render.')
  if (!['live_preview', 'use_render', 'use_sequence'].includes(args.operation)) return editRenderOutput(output, args, guard)
  const layer = source.layers.find(item => item.id === scope[1] && item.type === 'model3d')
  if (!layer?.model3d || job.modelSourceHash !== modelBoxSourceHash(source, layer))
    throw new Error('Use an unchanged 2D model box source.')
  const document=editor.getDocumentSignal()
  let result: JsonObject | undefined
  const target = { scope,document,getScene:()=>editor.getScene(),getRevision:()=>editor.getRevision(),
    timeMs:job.startMs,openEditor() {},apply(command:EditorCommand) { guard(); result=commit(command) } }
  if (args.operation==='use_sequence') {
    if (editor.getRevision()!==job.revision) throw new Error('The source revision changed. Render the current box before applying.')
    const maskJob=args.maskJobId ? (await api.list(...scope)).find(item=>item.id===args.maskOutputId) : job
    if (!maskJob || maskJob.revision!==job.revision) throw new Error('Choose a current mask job in the same box.')
    guard()
    const bound=await applyModelBoxSequence(target,layer,job,args.maskPass
      ? {job:maskJob,pass:args.maskPass,invert:args.invertMask} : undefined,api,signal??document)
    return {...result,...bound}
  }
  const index = args.index ?? 0
  const frame = modelBoxOutput(layer.id, job, index)
  const cameraId = frame.cameraId
  if (!cameraId || !layer.model3d.sceneObjects?.objects.some(camera =>
    camera.kind === 'camera' && camera.id === cameraId && camera.renderable !== false)) throw new Error('Output camera unavailable.')
  if (args.operation === 'live_preview') {
    const view = layer.model3d.boxView
    if (view?.kind === 'sequence') {
      const {source: saved}=sequenceAssets(view,source.assets)
      if (saved.jobId!==job.id || saved.ownerId!==layer.id || saved.sourceHash!==job.modelSourceHash)
        throw new Error('Select the sequence currently used by this box.')
    } else if (view?.kind !== 'image' || savedModelBoxFrame(source.assets, frame)?.id !== view.assetId)
      throw new Error('Select the frame currently used by this box.')
    const next = selectModelBoxPicture(layer, { kind: 'scene-camera', cameraId }, source.assets)
    return commit(modelBoxPictureCommand(source, layer, next))
  }
  if (editor.getRevision() !== job.revision) throw new Error('The source revision changed. Render the current box before applying.')
  await applyModelBoxOutput(target, layer, job, index, false, api, signal ?? document)
  return result!
}
