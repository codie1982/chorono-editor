'use client'

import { useMemo } from 'react'
import { BakeJobStatusCard } from '@/components/bake/BakeJobStatusCard'
import { compilePhysicsFluidBake } from '@/lib/simulation/fluid/PhysicsFluidBake'
import type { ChronoScene, Layer } from '@/lib/types'
import type { PhysicsFluidAuthoring, PhysicsWorldSettings } from '@/lib/types/physics'
import { labelClass } from '../PhysicsFormControls'
import { meshPhysicsButtonClass } from '../PhysicsMeshBakeControls'
import { LiquidDiagram, PhysicsFluidPreview } from './PhysicsFluidPreview'
import type { PhysicsFluidBakeController } from './usePhysicsFluidBake'

/** Present the detached worker result and publish only on Apply. A stale
 * source draft cannot be applied, even when the previous cache remains ready. */
export function PhysicsFluidBakeControls({ scene, source, draft, layer, timing, disabled, controller, onRun }: {
  scene: ChronoScene
  source: PhysicsFluidAuthoring
  draft: PhysicsFluidAuthoring
  layer?: Layer
  timing: PhysicsWorldSettings
  disabled: boolean
  controller: PhysicsFluidBakeController
  onRun(action: () => void | Promise<void>): void
}) {
  const snapshot = controller.targetId === source.id ? controller.snapshot : undefined
  const active = snapshot?.status === 'queued' || snapshot?.status === 'running'
  const applying = snapshot?.status === 'committing'
  const preview = snapshot?.status === 'preview-ready' ? snapshot.preview : undefined
  const playback = layer?.fluidPlayback
  const status = useMemo(() => {
    if (!playback) return undefined
    if (!scene.assets.some(asset => asset.id === playback.assetId && asset.type === 'fluidPlayback'))
      return 'Liquid playback asset is unavailable.'
    try {
      if (compilePhysicsFluidBake(scene, source.id).source.revision === playback.recipeHash)
        return 'Baked playback is current.'
    } catch { /* A missing world dependency must not erase a valid prior cache. */ }
    return 'Baked playback is older than the Liquid source.'
  }, [playback, scene, source.id])
  const stillEditing = draft !== source
  return <section aria-label="Liquid preview and bake" className="space-y-2">
    <div className="flex flex-wrap gap-2">
      {active ? <button type="button" className={meshPhysicsButtonClass} onClick={controller.cancel}>Cancel Liquid Preview</button>
        : <button type="button" className={meshPhysicsButtonClass} disabled={disabled || applying || stillEditing || !layer}
          onClick={() => onRun(() => controller.start(source.id))}>Preview Liquid</button>}
      <button type="button" className={meshPhysicsButtonClass} disabled={!snapshot || active || applying}
        onClick={controller.discard}>Discard Liquid Preview</button>
      <button type="button" className={`${meshPhysicsButtonClass} border-sky-500 bg-blue-700`}
        disabled={disabled || stillEditing || !preview} onClick={() => onRun(controller.apply)}>Apply Liquid Bake</button>
    </div>
    {snapshot && <BakeJobStatusCard snapshot={snapshot} sourceLabel={layer?.name}>
      {preview && <p className={labelClass}>{preview.report.sampleCount} samples · {preview.report.encodedBytes.toLocaleString()} bytes</p>}
    </BakeJobStatusCard>}
    {preview && !stillEditing
      ? <PhysicsFluidPreview key={snapshot?.id} fluid={source} preview={preview}
        startTimeMs={timing.startTimeMs} pixelsPerMeter={timing.pixelsPerMeter} />
      : <LiquidDiagram fluid={draft} label="Liquid source regions" />}
    {status && <p role="status" className="text-gray-300">{status}</p>}
    {playback && <button type="button" className={meshPhysicsButtonClass} disabled={disabled || applying}
      onClick={() => onRun(() => controller.clear(source.id))}>Clear Liquid Bake</button>}
  </section>
}
