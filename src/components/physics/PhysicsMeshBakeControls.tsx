'use client'

import { useMemo } from 'react'
import { BakeJobStatusCard } from '@/components/bake/BakeJobStatusCard'
import type { ChronoScene, Layer } from '@/lib/types'
import { PhysicsMeshDeformationPreview } from './PhysicsMeshDeformationPreview'
import type { PhysicsDeformationBakeController } from './usePhysicsDeformationBake'

export const meshPhysicsButtonClass = 'min-h-9 rounded border border-gray-600 px-2 py-1 text-xs disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400'

/** Present the same detached-preview actions and playback provenance for
 * both fixed-topology physics families. Setup remains in the family panel. */
export function PhysicsMeshBakeControls({ family, scene, layer, targetId, disabled, controller, readRevision, onRun, onRemove }: {
  family: 'Rope' | 'Cloth'
  scene: ChronoScene
  layer?: Layer
  targetId: string
  disabled: boolean
  controller: PhysicsDeformationBakeController
  readRevision(scene: ChronoScene, targetId: string): string
  onRun(action: () => void | Promise<void>): void
  onRemove(): void
}) {
  const snapshot = controller.targetId === targetId ? controller.snapshot : undefined
  const preview = snapshot?.preview?.report.topologyHash === layer?.mesh2d?.geometry.topology.topologyHash
    ? snapshot?.preview : undefined
  const active = snapshot?.status === 'queued' || snapshot?.status === 'running'
  const applying = snapshot?.status === 'committing'
  const playback = layer?.mesh2d?.deformation
  const playbackStatus = useMemo(() => {
    if (!playback) return undefined
    if (!scene.assets.some(asset => asset.id === playback.assetId)) return 'Baked playback asset is unavailable.'
    if (!playback.sourceRecipeHash) return 'Mesh deformation playback is available.'
    try {
      if (readRevision(scene, targetId) === playback.sourceRecipeHash) return 'Baked playback is current.'
    } catch { /* Unavailable source does not remove the previous playback. */ }
    return `Baked playback is older than the ${family} source.`
  }, [scene, targetId, family, playback, readRevision])

  return <>
    {snapshot && <BakeJobStatusCard snapshot={snapshot} sourceLabel={layer?.name} />}
    {preview && layer && <PhysicsMeshDeformationPreview scene={scene} layer={layer} preview={preview} family={family} />}
    {playbackStatus && <p role="status" className="text-gray-300">{playbackStatus}</p>}
    <div className="flex flex-wrap gap-2">
      {active ? <button type="button" className={meshPhysicsButtonClass} onClick={controller.cancel}>Cancel {family} Preview</button>
        : <button type="button" className={meshPhysicsButtonClass} disabled={disabled || applying || !layer}
          onClick={() => onRun(() => controller.start(targetId))}>{family} Preview</button>}
      <button type="button" className={meshPhysicsButtonClass} disabled={!snapshot || active || applying}
        onClick={controller.discard}>Discard {family} Preview</button>
      <button type="button" className={`${meshPhysicsButtonClass} border-blue-500 bg-blue-700`}
        disabled={disabled || !preview || snapshot?.status !== 'preview-ready'}
        onClick={() => onRun(controller.apply)}>Apply {family} Bake</button>
      {playback?.sourceRecipeHash && <button type="button" className={meshPhysicsButtonClass} disabled={disabled || applying}
        onClick={() => onRun(() => controller.clear(targetId))}>Clear {family} Bake</button>}
      <button type="button" className={meshPhysicsButtonClass} disabled={disabled || applying}
        onClick={() => onRun(onRemove)}>Remove {family} Setup</button>
    </div>
  </>
}
