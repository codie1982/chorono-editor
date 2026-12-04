'use client'

import { useId, useState, type ReactNode } from 'react'
import { SelectControl } from '@/components/inputs/NativeFieldControls'
import ScrubInput from '@/components/inputs/ScrubInput'
import { FRACTURE_MAX_SITE_COUNT, FRACTURE_MAX_TARGET_SIZE_PX,
  FRACTURE_MIN_SITE_COUNT, FRACTURE_MIN_TARGET_SIZE_PX } from '@/lib/fracture/FractureVariableDistribution'
import { DestructionPointGuides } from './DestructionPointGuides'
import { DestructionPatternControls } from './DestructionPatternControls'
import { DestructionMaskMapControls } from './DestructionMaskMapControls'
import { DestructionSplineGuideControls } from './DestructionSplineGuideControls'
import { fractureMaskImageExceedsLimit } from '@/lib/fracture/readFractureMaskImage'
import type { DestructionPreviewController } from './useDestructionPreview'

const field = 'block space-y-1'
const button = 'min-h-9 rounded border border-gray-600 px-3 py-1 text-xs font-medium disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400'

/** Geometry authoring panel. Its preview and draft belong to the workspace,
 * so rebuilding or closing this tab does not restart the worker. */
export function DestructionPanel({ controller, legacyBakes, physics, resumePhysics, onAddGuidePoint, onAddGlassCenter, splineGuideDrawing, onDrawSplineGuide,
  onFinishSplineGuide, onCancelSplineGuide }: {
  controller: DestructionPreviewController
  legacyBakes?: ReactNode
  physics?: ReactNode
  resumePhysics?: boolean
  onAddGuidePoint(ownerWindow: Window | null): void
  onAddGlassCenter(ownerWindow: Window | null): void
  splineGuideDrawing: boolean
  onDrawSplineGuide(): void
  onFinishSplineGuide(): void
  onCancelSplineGuide(): void
}) {
  const { settings, sources, groupName, sourceLineage, snapshot, error, start, apply, cancel, update, selectSource, canEdit, preview,
    sizingMode, variable, updateVariable } = controller
  const sourceHintId = useId()
  const [view, setView] = useState<'geometry' | 'physics'>(resumePhysics ? 'physics' : 'geometry')
  const inProgress = snapshot?.status === 'queued' || snapshot?.status === 'running'
  const canCancel = inProgress || snapshot?.status === 'preview-ready'
  const sourceAvailable = sources.some(layer => layer.id === settings.sourceLayerId)
  const maskImage = settings.maskMap && controller.maskImages.find(asset => asset.id === settings.maskMap?.assetId)
  const maskAvailable = !settings.maskMap || (!!maskImage?.url && !fractureMaskImageExceedsLimit(maskImage.width, maskImage.height))
  const diagnostic = error ?? snapshot?.error
  const distributionDiagnostics = preview?.distributionDiagnostics
  const showCount = sizingMode === 'uniform' || variable.sizing === 'count'
  const densityGuide = !!controller.splineGuide.layerId && controller.splineGuide.mode === 'density'
  const cutGuide = !!controller.splineGuide.layerId && controller.splineGuide.mode === 'cut'
  return <section aria-label="Destruction" className="flex min-h-0 flex-col gap-3 overflow-y-auto p-3 text-xs text-gray-100">
    {physics && <div role="tablist" aria-label="Destruction workflow" className="flex gap-1 border-b border-gray-700">
      <button type="button" role="tab" aria-selected={view === 'geometry'} onClick={() => setView('geometry')}
        className="min-h-9 border-b-2 border-transparent px-2 aria-selected:border-blue-400 focus-visible:outline-blue-400">Geometry</button>
      <button type="button" role="tab" aria-selected={view === 'physics'} onClick={() => setView('physics')} disabled={splineGuideDrawing}
        className="min-h-9 border-b-2 border-transparent px-2 aria-selected:border-blue-400 disabled:opacity-45 focus-visible:outline-blue-400">Fracture Physics</button>
    </div>}
    {physics && view === 'physics' ? physics : <>
    <label className={field}>Source
      <SelectControl className="min-h-9 w-full" aria-label="Destruction source" value={settings.sourceLayerId}
        aria-describedby={groupName || sourceLineage ? sourceHintId : undefined}
        disabled={!canEdit || splineGuideDrawing} onChange={event => selectSource(event.target.value)}>
        <option value="">{groupName ? 'Choose a fragment' : 'Choose a layer'}</option>
        {settings.sourceLayerId && !sourceAvailable && <option value={settings.sourceLayerId}>Source unavailable</option>}
        {sources.map(layer => <option key={layer.id} value={layer.id}>{layer.name || layer.id}</option>)}
      </SelectControl>
      {sourceLineage ? <span id={sourceHintId} data-destruction-source-lineage="" className="block text-gray-300">
        Generation {sourceLineage.generationIndex + 1} · from {sourceLineage.sourceName}
      </span> : groupName && <span id={sourceHintId} className="block text-gray-300">
        {sources.length ? `Choose a fragment in ${groupName}.` : `No available fragments in ${groupName}.`}
      </span>}
    </label>
    <DestructionPatternControls controller={controller} disabled={!canEdit || splineGuideDrawing} onAddGlassCenter={onAddGlassCenter} />
    {settings.maskMap && <DestructionMaskMapControls mask={settings.maskMap} images={controller.maskImages}
      disabled={!canEdit} onChange={controller.updateMaskMap} />}
    {controller.patternKind === 'voronoi' && !cutGuide && <>
    <div className="grid grid-cols-2 gap-2">
      <label className={field}>Distribution
        <SelectControl className="min-h-9 w-full" aria-label="Fragment size distribution" value={sizingMode}
          disabled={!canEdit} onChange={event => update({ sizingMode: event.target.value === 'variable' ? 'variable' : 'uniform' })}>
          <option value="uniform" disabled={densityGuide}>Uniform</option>
          <option value="variable">Variable</option>
        </SelectControl>
      </label>
      <label className={field}>Seed
        <ScrubInput fieldLabel="Seed" value={settings.seed} resetValue={1}
          min={0} max={0xffffffff} step={1} integer disabled={!canEdit} onChange={seed => update({ seed })} />
      </label>
    </div>
    <div className="grid grid-cols-2 gap-2">
      {sizingMode === 'variable' && <label className={field}>Size control
        <SelectControl aria-label="Fragment sizing" className="min-h-9 w-full" value={variable.sizing}
          disabled={!canEdit} onChange={event => updateVariable({ sizing: event.target.value === 'targetSize' ? 'targetSize' : 'count' })}>
          <option value="count">Fragment count</option>
          <option value="targetSize">Target size</option>
        </SelectControl>
      </label>}
      {showCount && <label className={field}>Fragment count
        <ScrubInput fieldLabel="Fragment count" value={settings.fragmentCount} resetValue={12}
          min={FRACTURE_MIN_SITE_COUNT} max={FRACTURE_MAX_SITE_COUNT} step={1} integer disabled={!canEdit}
          onChange={fragmentCount => update({ fragmentCount })} />
      </label>}
    </div>
    {sizingMode === 'variable' && <>
      <div className="grid grid-cols-2 gap-2">
        <label className={field}>Min target (local px)
          <ScrubInput fieldLabel="Minimum fragment size" value={variable.minSizePx} resetValue={18}
            min={FRACTURE_MIN_TARGET_SIZE_PX} max={variable.maxSizePx} disabled={!canEdit}
            onChange={minSizePx => updateVariable({ minSizePx })} />
        </label>
        <label className={field}>Max target (local px)
          <ScrubInput fieldLabel="Maximum fragment size" value={variable.maxSizePx} resetValue={60}
            min={variable.minSizePx} max={FRACTURE_MAX_TARGET_SIZE_PX} disabled={!canEdit}
            onChange={maxSizePx => updateVariable({ maxSizePx })} />
        </label>
      </div>
      <DestructionPointGuides controller={splineGuideDrawing ? { ...controller, canAddGuide: false, canEdit: false } : controller} onPlace={onAddGuidePoint} />
    </>}
    </>}
    {controller.patternKind === 'voronoi' && <DestructionSplineGuideControls controller={controller} drawing={splineGuideDrawing}
      onDraw={onDrawSplineGuide} onFinish={onFinishSplineGuide} onCancel={onCancelSplineGuide} />}
    <div className="flex flex-wrap gap-2">
      <button type="button" className={button} onClick={start}
        disabled={!sourceAvailable || !maskAvailable || !canEdit || inProgress || splineGuideDrawing}>Preview</button>
      <button type="button" className={`${button} border-blue-500 bg-blue-700`} onClick={apply} disabled={!preview || !canEdit || splineGuideDrawing}>Apply Fracture</button>
      <button type="button" className={button} onClick={cancel} disabled={!canCancel}>Cancel</button>
    </div>
    {inProgress && <progress aria-label="Destruction preview progress" className="w-full" max={1} value={snapshot.progress.value} />}
    {inProgress && settings.maskMap && snapshot.progress.message && <p role="status">{snapshot.progress.message}</p>}
    {!canEdit && <p>Pause in Flat 2D to use Destruction.</p>}
    {preview && <p role="status">{preview.generation.fragments.length} fragments ready</p>}
    {distributionDiagnostics && <div data-fracture-distribution-diagnostics="" className="space-y-1 border-t border-gray-700 pt-2">
      <p>Sites {distributionDiagnostics.siteCount} / {distributionDiagnostics.requestedSiteCount} requested</p>
      <p>Realized min / median / max (local px)</p>
      <p className="font-mono">{[distributionDiagnostics.realizedMinSizePx, distributionDiagnostics.realizedMedianSizePx,
        distributionDiagnostics.realizedMaxSizePx].map(value => value.toFixed(1)).join(' / ')}</p>
      {distributionDiagnostics.warnings.map(warning => <p key={warning} className="text-amber-300">{warning}</p>)}
    </div>}
    {snapshot?.status === 'completed' && <p role="status">Fracture applied.</p>}
    {snapshot?.status === 'cancelled' && <p role="status">Preview cancelled.</p>}
    {diagnostic && <p role="alert" className="text-red-300">{diagnostic}</p>}
    {legacyBakes}
    </>}
  </section>
}
