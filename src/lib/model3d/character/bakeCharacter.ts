import { helperIds, helperWeight } from '../face/helpers/source'
import { Mesh } from 'three'
import type { ModelPreparedSource } from '../resources/modelInventory'
import { ModelPose } from '../render/ModelPose'
import type { Model3DData } from '../types'
import { emptyScene } from '../../defaults'
import { newModelLayer } from '../source/modelDefaults'
import { prepareRenderFrame } from '../../render/prepareRenderFrame'
import { cancelledJobError } from '../../resources/jobs'
import { assertInstanceInventory } from '../content/assertInstanceInventory'
import { bakedCharacterNodes, bakedCharacterSampleCount, bakedCharacterStride, BAKED_TRANSFORM_STRIDE,
  MAX_BAKED_CHARACTER_VALUES, CHARACTER_SAMPLE_RATES, type BakedCharacter, type CharacterSampleRate } from './bakedCharacter'
import { characterBakeSchedule, modelForCharacterBake } from './characterBakeSchedule'

export interface CharacterBakeOptions {
  readonly rate: CharacterSampleRate
  readonly signal?: AbortSignal
  readonly progress?: (completed: number, total: number) => void
  /** Reserve the destination before allocation. The output consumer owns it. */
  allocateValues(count: number): number[]
}

/** Bake one isolated imported character at an explicit local time using the
 * normal evaluated frame, native mixer, FK, face and saved 3D IK. The baker
 * owns one cloned pose until completion/abort; asset geometry remains leased
 * by its caller. Progress yields permit cancellation between small batches. */
export async function bakeCharacter(source: ModelPreparedSource, model: Model3DData, options: CharacterBakeOptions): Promise<BakedCharacter> {
  const { rate, signal, progress, allocateValues } = options
  const check = () => { if (signal?.aborted) throw cancelledJobError() }
  check()
  if (model.lookAt) throw Error('Unlink scene Look At constraints before baking an isolated character.')
  const instance = model.content?.instances.primary
  if (!instance || Object.keys(model.content!.instances).length !== 1 || !CHARACTER_SAMPLE_RATES.includes(rate))
    throw new Error('Bake requires one imported character and a supported sample rate.')
  const channels = helperIds(instance.face)
  assertInstanceInventory(instance, source.inventory)
  const nodes = bakedCharacterNodes(source.inventory), stride = bakedCharacterStride(nodes, channels)
  const schedule = characterBakeSchedule(model)
  const total = schedule.reduce((sum, clip) => sum + bakedCharacterSampleCount(clip.durationMs, rate), 0)
  if (stride < 1 || total * stride > MAX_BAKED_CHARACTER_VALUES)
    throw new Error('Character bake exceeds the sample budget. Shorten the clips or reduce the sample rate.')
  const pose = new ModelPose(source), clips: BakedCharacter['clips'][number][] = []
  let completed = 0
  try {
    const adapters = nodes.map(node => {
      const object = pose.getNode(node.id)
      if (!object) throw new Error('A baked node is missing from the prepared asset.')
      return { node, object }
    })
    for (const clip of schedule) {
      const samples = bakedCharacterSampleCount(clip.durationMs, rate), values = allocateValues(samples * stride)
      const layer = newModelLayer('character', model.assetId), scene = emptyScene()
      layer.model3d = modelForCharacterBake(model, clip.id); scene.layers = [layer]
      for (let frame = 0; frame < samples; frame++) {
        check()
        const time = samples > 1 ? clip.durationMs * frame / (samples - 1) : 0
        const sampled = prepareRenderFrame(scene, time).index.get(layer.id)!.model3d!
        pose.sample(sampled.content!.instances.primary,0,false,'primary',undefined,undefined,undefined,undefined,sampled)
        let offset = frame * stride
        for (const { node, object } of adapters) {
          object.position.toArray(values, offset)
          object.quaternion.toArray(values, offset + 3)
          object.scale.toArray(values, offset + 7)
          values[offset + 10] = object.visible ? 1 : 0
          if (object instanceof Mesh && object.morphTargetInfluences)
            for (let i = 0; i < node.morphs; i++) values[offset + BAKED_TRANSFORM_STRIDE + i] = object.morphTargetInfluences[i]
          offset += BAKED_TRANSFORM_STRIDE + node.morphs
        }
        // Capture the evaluated Wire result and jaw mask once. Geometry
        // remains shared with the editable asset, outside the sample rows.
        const face = sampled.content!.instances.primary.face
        for (const id of channels) values[offset++] = helperWeight(face!, id)
        completed++
        if (completed % 8 === 0 || completed === total) {
          progress?.(completed, total)
          await new Promise<void>(resolve => setTimeout(resolve, 0))
        }
      }
      clips.push({ ...clip, samples, values })
    }
    check()
    return { revision: source.inventory.revision, rate, nodes, clips, ...(channels.length && { helperIds: channels }) }
  } finally { pose.dispose() }
}
