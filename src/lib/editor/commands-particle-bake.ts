import type { Asset, ChronoScene } from '@/lib/types'
import type { EditorCommand } from './commands-keyframe'
import { isParticleBakeCurrent, type ParticleBakeRecipe } from '@/lib/particles/bake/ParticleBakeAdapter'
import type { ParticlePlaybackBinding } from '@/lib/particles/playback/ParticlePlaybackClip'

/** Atomically publish one verified typed asset/binding. Rechecks source and accepted generation; one Undo restores the previous playback without reconstructing a solver job. URL ownership belongs to the document source pool. */
export function makeApplyParticleBakeCmd(recipe: ParticleBakeRecipe, asset: Asset, generationId: string): EditorCommand {
  if (asset.type !== 'particlePlayback' || !generationId) throw new Error('Invalid particle bake asset/generation')
  let before: ParticlePlaybackBinding | undefined
  let beforeAssets: Asset[] | undefined
  return {
    label: 'Apply particle playback',
    execute(scene) {
      if (!isParticleBakeCurrent(scene, recipe)) throw new Error('Particle source or playback generation changed; prepare a new bake')
      if (scene.assets.some(candidate => candidate.id === asset.id)) throw new Error('Particle playback asset ID already exists')
      beforeAssets = scene.assets
      const previous = scene.layers.find(layer => layer.id === recipe.layerId)?.particleEmitter?.playback?.assetId
      const shared = previous && scene.layers.some(layer => layer.id !== recipe.layerId && layer.particleEmitter?.playback?.assetId === previous)
      return { ...scene, assets: [...scene.assets.filter(candidate => shared || candidate.id !== previous || candidate.type !== 'particlePlayback'), asset], layers: scene.layers.map(layer => {
        if (layer.id !== recipe.layerId) return layer
        before = layer.particleEmitter!.playback
        return { ...layer, particleEmitter: { ...layer.particleEmitter!, playback: { version: 1, assetId: asset.id, generationId, enabled: true,
          sourceHash: recipe.sourceHash, dependencyHash: recipe.dependencyHash,
          ...(recipe.parameterTimelineHash ? { parameterTimelineHash: recipe.parameterTimelineHash } : {}) } } }
      }) }
    },
    undo(scene) { return { ...scene, assets: beforeAssets ?? scene.assets.filter(candidate => candidate.id !== asset.id), layers: scene.layers.map(layer => layer.id === recipe.layerId
      ? { ...layer, particleEmitter: { ...layer.particleEmitter!, playback: before } } : layer) } },
  }
}

/** Clear only the accepted binding, retaining original graph source and any shared asset. Unshared accepted bytes leave current source but remain pinned by Undo history. Undo restores the same generation. */
export function makeClearParticleBakeCmd(layerId: string): EditorCommand {
  let before: ParticlePlaybackBinding | undefined
  let beforeAssets: Asset[] | undefined
  const replace = (scene: ChronoScene, binding: ParticlePlaybackBinding | undefined) => ({ ...scene, layers: scene.layers.map(layer => layer.id === layerId && layer.particleEmitter
    ? { ...layer, particleEmitter: { ...layer.particleEmitter, playback: binding } } : layer) })
  return { label: 'Clear particle playback', execute(scene) {
    before = scene.layers.find(layer => layer.id === layerId)?.particleEmitter?.playback; beforeAssets = scene.assets
    const shared = scene.layers.some(layer => layer.id !== layerId && layer.particleEmitter?.playback?.assetId === before?.assetId)
    return replace({ ...scene, assets: scene.assets.filter(asset => shared || asset.id !== before?.assetId || asset.type !== 'particlePlayback') }, undefined)
  }, undo: scene => replace({ ...scene, assets: beforeAssets ?? scene.assets }, before) }
}
