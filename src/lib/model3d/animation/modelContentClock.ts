import type { ChronoScene, Layer } from '../../types'
import type { ModelParameter } from '../content/types'
import type { Model3DData } from '../types'
import { computeLocalTime, type OverrideMap } from '../../evaluator'
import { materializeLayerOverrides } from '../../render/materializeOverrides'
import { resolveInstanceLayer } from '../../clone/InstanceResolver'
import { modelCandidates } from './modelCandidates'
import { applyModelInstanceInputs } from '../content/modelInstanceInputs'
import { assertModelClipOwnership, modelOwnedChannels } from './modelClipOwnership'
import { readModelChannelValue, sampleModelChannel } from './modelChannels'
import { orderedModelRigParameters } from '../rig/modelRigWires'
import { orderedModelWireDrivers } from '../wiring/modelWireSource'
import { primitiveRenderPath } from './modelPrimitiveChannels'
import { sceneCameraRenderPath } from './modelSceneCameraChannels'
/** Deterministic native clip time/turntable frame in composition milliseconds.
 * No per-instance rAF, source writes, wall clock or accumulated integration.
 * Authored native-time tracks take authority over automatic playback. */
export function modelContentClock(scene: ChronoScene, timeMs: number, base: OverrideMap): OverrideMap {
  let result = base
  const { layers, index } = modelCandidates(scene.layers)
  for (const item of layers) {
    if (item.type !== 'model3d') continue
    const layer = resolveInstanceLayer(item, scene.layers, 0, index)
    if (!layer?.model3d?.content) continue
    assertModelClipOwnership(scene, layer)
    const elapsed = Math.max(0, timeMs - (item.startMs ?? 0)), owned = modelOwnedChannels(layer), c = layer.model3d.content
    const clip = layer.model3d.animation?.clips.find(clip => clip.id === layer.model3d!.animation!.activeClipId)
    const contentTime = clip ? computeLocalTime(clip, elapsed) : elapsed
    const put = (path: string, value: number) => { if (result === base) result = new Map(base); result.set(`layers.${item.id}.${path}`, value) }
    put('model3d.content.timeMs', contentTime)
    for (const [id, i] of Object.entries(c.instances)) {
      const n = i.native, path = `model3d.content.instances.${id}.native.timeMs`
      if (!n || n.mode !== 'play' || owned.has(path)) continue
      if (scene.parameterWires?.some(w => w.enabled && w.target.layerId === item.id && w.target.propertyPath === path)
        || Object.hasOwn(layer.propertyExpressions?.fields ?? {}, path) || Object.hasOwn(layer.paramBindings ?? {}, path)
        || scene.bindings?.some(b => b.target.type === 'layerProperty' && b.target.layerId === item.id && b.target.property === path)) throw new Error('Automatic native clip time conflicts with an external driver.')
      if (base.has(`layers.${item.id}.${path}`)) continue
      const duration = n.outMs - n.inMs, local = contentTime * n.speed
      put(path, n.inMs + (n.loop ? local % duration : Math.min(duration, local)))
    }
  }
  return result
}
/** Apply the legacy input mapping to the sampled value and declared bounds. */
function sampleExposedParameter(parameter: ModelParameter, source: unknown) {
  const { wire, value, min, max, type, target } = parameter
  const driven = typeof source === 'number' && wire ? source * wire.multiplier + wire.offset : value
  if (type === 'number' && typeof driven === 'number' && Number.isFinite(driven))
    return sampleModelChannel(target, Math.min(max, Math.max(min, driven)))
  if (type === 'boolean' && typeof driven === 'boolean') return sampleModelChannel(target, driven)
  throw new Error('Invalid evaluated 3D parameter type.')
}

/** Borrow the authored topology and write only evaluated render addresses.
 * The previous frame stage may use stable paths (detail clips/crossfade) or
 * already-projected paths (saved clips). Both address the same channel, and
 * targets already owned by either spelling retain their original authority. */
function applyModelWireFrame(authored: Model3DData, sampled: Layer, owned: ReadonlySet<string>, base: OverrideMap, result: OverrideMap): OverrideMap {
  const data = sampled.model3d!
  const sampledParameters = data.content?.parameters !== authored.content?.parameters
    ? new Map(Object.values(data.content?.parameters ?? {}).map(parameter => [parameter.target, parameter])) : undefined
  const address = (path: string) => `layers.${sampled.id}.${path}`
  const renderedAddress = (path: string) => address(sceneCameraRenderPath(data, primitiveRenderPath(data, path)))
  const read = (path: string) => result.get(address(path)) ?? result.get(renderedAddress(path)) ?? readModelChannelValue(sampled, path)
  for (const driver of orderedModelWireDrivers(authored)) {
    const path = driver.kind === 'wire' ? driver.wire.target : driver.parameter.target
    const key = renderedAddress(path)
    if (owned.has(path) || base.has(address(path)) || base.has(key)) throw new Error('A 3D parameter conflicts with another channel writer.')
    let value: ReturnType<typeof sampleModelChannel>
    if (driver.kind === 'wire') {
      const { source, multiplier, offset } = driver.wire
      const sampledSource = read(source)
      if (typeof sampledSource !== 'number' || !Number.isFinite(sampledSource)) throw new Error(`3D Wire source has no finite numeric value: ${source}`)
      value = sampleModelChannel(path, sampledSource * multiplier + offset)
    } else {
      const parameter = sampledParameters?.get(path) ?? driver.parameter
      value = sampleExposedParameter(parameter, parameter.wire ? read(parameter.wire.source) : undefined)
    }
    if (result === base) result = new Map(base)
    result.set(key, value)
  }
  return result
}

/** Apply legacy exposed parameters and 3D scene wires after Timeline, binding
 * and expression evaluation. Scene wires and legacy controls share a same-frame
 * dependency plan when used together. Inputs remain immutable and instance
 * copies read their own sampled values. */
export function modelParameterFrame(scene: ChronoScene, base: OverrideMap): OverrideMap {
  let result = base
  const { layers, index } = modelCandidates(scene.layers)
  for (const item of layers) {
    if (item.type !== 'model3d') continue
    const layer = resolveInstanceLayer(item, scene.layers, 0, index)
    const authored = layer?.model3d
    if (!layer || !authored) continue
    const activeWires = authored.wires?.connections.some(wire => wire.enabled)
    if (!activeWires && (!authored.content || !Object.keys(authored.content.parameters).length)) continue
    const sampled = materializeLayerOverrides(layer, base), owned = modelOwnedChannels(layer)
    const data = item.instanceOf ? applyModelInstanceInputs(sampled.model3d, sampled.model3dInputValues, true)! : sampled.model3d!
    if (activeWires) {
      assertModelClipOwnership(scene, layer)
      result = applyModelWireFrame(authored, { ...sampled, model3d: data }, owned, base, result)
      continue
    }
    for (const p of orderedModelRigParameters(data.content!)) {
      const target = `layers.${item.id}.${p.target}`
      if (owned.has(p.target) || base.has(target)) throw new Error('An exposed 3D parameter conflicts with another channel writer.')
      const source = p.wire ? result.get(`layers.${item.id}.${p.wire.source}`) ?? readModelChannelValue({ ...sampled, model3d: data }, p.wire.source) : undefined
      if (result === base) result = new Map(base)
      result.set(target, sampleExposedParameter(p, source))
    }
  }
  return result
}
