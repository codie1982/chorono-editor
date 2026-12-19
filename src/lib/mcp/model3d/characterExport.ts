import type { ChronoScene } from '../../types'
import { withModelContent } from '../../model3d/content/modelContent'
import { projectCharacterScene } from '../../model3d/character/characterSource'
import {
  acquireCharacterPackageDownload,
  acquireCharacterPackageFile,
} from '../../model3d/character/characterPackageIO'
import type { CharacterSampleRate } from '../../model3d/character/bakedCharacter'
import { withModelInventory } from './modelRigAuthoring'

/** Always preflight, bake and reopen before allowing bytes to leave Desktop.
 * The ordinary Character Package owns its embedded assets. Both leases end
 * here, including on cancellation, invalid bindings or a stale revision. */
export async function exportCharacter(
  scene: ChronoScene,
  args: { ownerId: string; instanceId: string; assetRevision: string; rate: CharacterSampleRate; write?: boolean },
  signal: AbortSignal
) {
  const { source, excluded } = await withModelInventory(scene, args, signal, ({ data }, inventory) => {
    if (args.assetRevision !== inventory.revision) throw Error('Character source changed. Inspect again.')
    const source = projectCharacterScene(withModelContent(data, inventory), scene, args.instanceId)
    const isolated = source.projectModelScenes![0].model3d
    const count = (clips = isolated.animation?.clips ?? []) => clips.reduce((n, c) => n + c.tracks.length, 0)
    return { source, excluded: count(data.animation?.clips ?? []) - count() }
  })
  const packagePin = await acquireCharacterPackageDownload(source, { rate: args.rate, signal })
  try {
    const { blob } = packagePin.value
    const checked = await acquireCharacterPackageFile(blob, { signal })
    try {
      const { baked, format, version, decoder } = checked.value
      const instance = source.projectModelScenes![0].model3d.content!.instances.primary
      const bytes = args.write ? new Uint8Array(await blob.arrayBuffer()) : undefined
      signal.throwIfAborted()
      return {
        bytes,
        summary: {
          format,
          version,
          decoder,
          size: blob.size,
          rate: baked.rate,
          assetRevision: baked.revision,
          dependencies: source.assets.map((a) => ({ id: a.id, type: a.type })),
          poses: instance.poseLibrary?.length ?? 0,
          nodes: baked.nodes.length,
          clips: baked.clips.map(({ values, ...clip }) => clip),
          excludedTracks: excluded,
          warnings: [
            'Scene placement, cameras and other actors are excluded. Baked playback samples local transforms and morphs at the selected rate.',
          ],
        },
      }
    } finally {
      checked.release()
    }
  } finally {
    packagePin.release()
  }
}
