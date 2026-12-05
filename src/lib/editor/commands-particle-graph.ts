import type { ChronoScene } from '../types'
import type { EditorCommand } from './commands-keyframe'
import { editParticleGraph, withParticleSimulation, type ParticleGraphEdit } from '../particles/simulation/ParticleGraphEditing'
import { particleParameterAddress } from '../particles/simulation/ParticleParameterChannels'

/** Remove graph nodes and their owned numeric lanes together. Node IDs, not
 * display labels or a path prefix alone, establish ownership. Undo restores
 * all previous source and Timeline identities in the same history entry. */
export function makeRemoveParticleGraphNodesCmd(layerId: string, edit: Extract<ParticleGraphEdit, { kind: 'remove' }>): EditorCommand {
  const ids = new Set(edit.ids)
  const prefix = `layers.${layerId}.`
  let previous: Pick<ChronoScene, 'layers' | 'timelines'> | undefined
  return { label: 'Remove particle graph nodes',
    execute(scene) {
      const layer = scene.layers.find(item => item.id === layerId)
      const source = layer?.particleEmitter?.simulation
      if (!layer || !source || layer.instanceOf || layer.locked || layer.frozen) throw new Error('This particle graph cannot be edited.')
      const removed = new Set(source.asset.topology.nodes.filter(node => ids.has(node.id)).map(node => node.id))
      if (!removed.size) return scene
      const edited = withParticleSimulation(layer, editParticleGraph(source, edit))
      const timelines = scene.timelines.map(timeline => {
        const tracks = timeline.tracks.filter(track => {
          const target = track.target
          const address = target.startsWith(prefix) ? particleParameterAddress(target.slice(prefix.length)) : null
          return !address || !removed.has(address.nodeId)
        })
        return tracks.length === timeline.tracks.length ? timeline : { ...timeline, tracks }
      })
      previous = { layers: scene.layers, timelines: scene.timelines }
      return { ...scene, layers: scene.layers.map(item => item.id === layerId ? edited : item), timelines }
    },
    undo: scene => previous ? { ...scene, ...previous } : scene,
  }
}
