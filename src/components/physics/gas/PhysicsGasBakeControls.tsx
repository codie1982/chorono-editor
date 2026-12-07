'use client'

import { useMemo } from 'react'
import { BakeJobStatusCard } from '@/components/bake/BakeJobStatusCard'
import { compilePhysicsGasBake } from '@/lib/simulation/gas/PhysicsGasBake'
import type { ChronoScene, Layer } from '@/lib/types'
import type { PhysicsGasAuthoring, PhysicsWorldSettings } from '@/lib/types/physics'
import { meshPhysicsButtonClass } from '../PhysicsMeshBakeControls'
import { PhysicsGasPreview, SmokeSourceDiagram } from './PhysicsGasPreview'
import type { PhysicsGasBakeController } from './usePhysicsGasBake'

/** Inspect a detached Smoke job and publish only its current accepted
 * candidate. Prior field assets remain available during source edits. */
export function PhysicsGasBakeControls({ scene, source, draft, layer, timing, disabled, controller, onRun }: {
  scene: ChronoScene
  source: PhysicsGasAuthoring
  draft: PhysicsGasAuthoring
  layer?: Layer
  timing: PhysicsWorldSettings
  disabled: boolean
  controller: PhysicsGasBakeController
  onRun(action: () => void | Promise<void>): void
}) {
  const snapshot = controller.targetId === source.id ? controller.snapshot : undefined
  const active = snapshot?.status === 'queued' || snapshot?.status === 'running'
  const applying = snapshot?.status === 'committing'
  const preview = snapshot?.status === 'preview-ready' ? snapshot.preview : undefined
  const playback = layer?.gasPlayback
  const status = useMemo(() => {
    if (!playback) return undefined
    if (!scene.assets.some(asset => asset.id === playback.assetId && asset.type === 'gasPlayback'))
      return 'Smoke playback asset is unavailable.'
    try {
      if (compilePhysicsGasBake(scene, source.id).source.revision === playback.recipeHash)
        return 'Baked playback is current.'
    } catch { /* The previous playback can remain usable without its editable sources. */ }
    return 'Baked playback is older than the Smoke source.'
  }, [playback, scene, source.id])
  const stillEditing = draft !== source
  const diagnostics = preview?.report.diagnostics
  return <section aria-label="Smoke preview and bake" className="space-y-2">
    <div className="flex flex-wrap gap-2">
      {active ? <button type="button" className={meshPhysicsButtonClass} onClick={controller.cancel}>Cancel Smoke Preview</button>
        : <button type="button" className={meshPhysicsButtonClass} disabled={disabled || applying || stillEditing || !layer}
          onClick={() => onRun(() => controller.start(source.id))}>Preview Smoke</button>}
      <button type="button" className={meshPhysicsButtonClass} disabled={!snapshot || active || applying}
        onClick={controller.discard}>Discard Smoke Preview</button>
      <button type="button" className={`${meshPhysicsButtonClass} border-sky-500 bg-blue-700`}
        disabled={disabled || stillEditing || !preview} onClick={() => onRun(controller.apply)}>Apply Smoke Bake</button>
    </div>
    {snapshot && <BakeJobStatusCard snapshot={snapshot} sourceLabel={layer?.name}>
      {preview && diagnostics && <>
        <p className="text-gray-400">{preview.report.sampleCount} samples · {preview.clip.header.columns} × {preview.clip.header.rows} cells · {preview.report.encodedBytes.toLocaleString()} bytes</p>
        <details className="mt-2 text-gray-300">
          <summary className="cursor-pointer">Solver diagnostics</summary>
          <dl className="mt-1 grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-1">
            <dt>Divergence before and after</dt><dd>{diagnostics.divergenceBefore.toExponential(2)} → {diagnostics.divergenceAfter.toExponential(2)} 1/s</dd>
            <dt>Pressure residual</dt><dd>{diagnostics.relativePressureResidual.toExponential(2)}</dd>
            <dt>Max Courant number</dt><dd>{diagnostics.maxCfl.toFixed(3)}</dd>
            <dt>Max substeps</dt><dd>{diagnostics.maxSubsteps}</dd>
            <dt>Injected smoke per metre depth</dt><dd>{diagnostics.injectedSmokeKgPerMeter.toFixed(4)} kg/m</dd>
            <dt>Clipped emitter</dt><dd>{(diagnostics.clippedEmitterFraction * 100).toFixed(1)}%</dd>
            {diagnostics.burnedFuelKgPerMeter !== undefined && <>
              <dt>Fuel burned per metre depth</dt><dd data-smoke-burned-fuel={diagnostics.burnedFuelKgPerMeter}>{diagnostics.burnedFuelKgPerMeter.toFixed(4)} kg/m</dd>
            </>}
            {diagnostics.reactionSmokeKgPerMeter !== undefined && <>
              <dt>Reaction smoke per metre depth</dt><dd data-smoke-reaction-smoke={diagnostics.reactionSmokeKgPerMeter}>{diagnostics.reactionSmokeKgPerMeter.toFixed(4)} kg/m</dd>
            </>}
          </dl>
        </details>
      </>}
    </BakeJobStatusCard>}
    {preview && !stillEditing
      ? <PhysicsGasPreview key={snapshot?.id} preview={preview} startTimeMs={timing.startTimeMs} ambientK={source.ambientK} />
      : <SmokeSourceDiagram gas={draft} />}
    {status && <p role="status" className="text-gray-300">{status}</p>}
    {playback && <button type="button" className={meshPhysicsButtonClass} disabled={disabled || applying}
      onClick={() => onRun(() => controller.clear(source.id))}>Clear Smoke Bake</button>}
  </section>
}
