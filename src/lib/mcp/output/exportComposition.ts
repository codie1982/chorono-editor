import { aePackageInScope } from '../../export/afterEffects/AePackageOutput'
import { dotLottieInScope } from '../../export/dotlottie/DotLottieOutput'
import { portableSceneInScope } from '../../export/portable'
import { outputBase64, outputBlobBase64, outputUtf8, type OutputScope } from '../../export/resources'
import { sceneTextInScope } from '../../export/text/TextOutput'
import type { ChronoScene } from '../../types'
import { formatExtensions } from './formats'

type Request = { format: keyof typeof formatExtensions; timelineId?: string; workArea?: boolean; previewOnly?: boolean }
const limit = 24 * 1024 ** 2

/** Convert with the desktop exporters in the broker's existing asset and memory
 * scope. Preview runs the same validation and measures exact bytes, without
 * publishing data. Report deliberate omissions separately from dependencies.
 * Conversion failures block publication, including unsupported visible layers. */
export async function exportComposition(scene: ChronoScene, request: Request, scope: OutputScope,
  signal = new AbortController().signal) {
  const { format, timelineId, workArea, previewOnly } = request
  const editable = format !== 'html' && format !== 'web-player-json'
  const losses: string[] = [], requirements: string[] = []
  const timeline = scene.timelines.find(t => t.id === timelineId) ?? scene.timelines[0]
  const report = { format, extension: formatExtensions[format], losses, requirements,
    ...(editable && { timelineId: timeline?.id, workArea: !!workArea }) }
  if (!editable && (timelineId !== undefined || workArea !== undefined))
    throw new Error('Web formats export the whole project. Omit timelineId and workArea.')
  if (editable) {
    if (workArea && !timeline) throw new Error('A work area requires a timeline.')
    if (scene.timelines.length > 1) losses.push('Only the chosen timeline is exported. Other timelines are omitted.')
    if (timeline?.markers?.length) losses.push('Editor markers are omitted.')
    if (scene.stateMachines?.length) losses.push('State-machine transitions are omitted.')
    if (scene.bindings?.length || scene.parameterWires?.length || scene.parameters?.length || scene.triggers?.length)
      losses.push('Interactive bindings, parameters, triggers and wires are omitted.')
    if (scene.layers.some(l => l.hidden || l.pathRole === 'motion')) losses.push('Hidden layers and motion guides are excluded.')
    if (timeline?.lottieSource) losses.push('Only the imported Lottie source group is transferred.')
    if (format === 'after-effects') requirements.push('Import the JSON package with Chorono Bridge for After Effects.')
  } else if (format === 'html') {
    requirements.push('This self-playing page loads @chorono/runtime from a CDN. Network access is required.')
    losses.push('Editable Boolean operations are flattened for playback.')
  } else {
    requirements.push('Use a Web Player supporting the embedded playbackRequirements.')
    losses.push('Editor metadata and physics recipes are omitted. Modifier stacks are compiled for playback.')
  }
  if (scene.layers.some(l => l.type === 'audio') || scene.assets.some(a => a.type === 'audio'))
    losses.push('No audio mix is delivered. Export audio separately.')
  try {
    const options = { timelineId, workArea }
    const output = format === 'after-effects' ? await aePackageInScope(scene, options, scope, signal)
      : format === 'dotlottie' ? await dotLottieInScope(scene, options, scope, signal)
      : await sceneTextInScope(format === 'html' ? await portableSceneInScope(scene, scope, signal) : scene,
        format === 'lottie' ? 'lottie-json' : format, scope, signal, { lottie: options })
    const bytes = 'blob' in output ? output.blob.size : output.byteLength
    if (bytes > limit) throw new Error('2D file exceeds the 24 MiB MCP limit.')
    scope.check(signal)
    const result = { ...report, bytes, supported: true, warnings: [...losses, ...requirements, ...output.warnings] }
    if (previewOnly) return result
    const data = 'blob' in output ? (await outputBlobBase64(scope, output.blob, limit, signal)).value
      : outputBase64(scope, outputUtf8(scope, output.text).value, limit, signal).value
    return { ...result, data }
  } catch (error) {
    scope.check(signal)
    const reason = format + ': ' + (error instanceof Error ? error.message : String(error))
    if (!previewOnly) throw new Error(reason)
    return { ...report, supported: false, warnings: [...losses, ...requirements, reason], error: reason }
  }
}
