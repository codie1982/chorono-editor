'use client'

import { useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { ChronoScene, Layer } from '@/lib/types'
import type { ModifierRecord } from '@/lib/modifiers/types'
import type { SurfaceMaskController } from '@/lib/mesh2d/surfaceMask/controller'
import { dynamicMeshSourceKey, isDynamicMeshTarget } from '@/lib/mesh2d/surfaceMask/dynamicBake'
import { readDynamicMeshAsset, readDynamicMeshSettings, type DynamicMeshTarget } from '@/lib/mesh2d/surfaceMask/dynamicMask'
import { importMaskBitmap } from '@/lib/mesh2d/surfaceMask/importMaskBitmap'
import { SelectControl } from '../inputs/NativeFieldControls'
import ScrubInput from '../inputs/ScrubInput'
import { SurfaceMaskPreview } from '../PropertiesPanel/SurfaceMaskPreview'
import { WelcomeIcon } from '../welcome/WelcomeIcon'
import { EditIconButton } from './EditIconButton'
import type { GeometryEditPanelProps } from './GeometryEditPanel'

const field = 'flex min-w-0 flex-col gap-1'
type EditorActions = Pick<GeometryEditPanelProps, 'dispatchCommand' | 'getDocumentSignal' | 'isTransactionActive'>

/** Per-row contact recipe and preview for the existing document BakeService.
 * Numeric inputs and target list changes use modifier history. Preview-only
 * state stays in the job and the sole applied artifact is the owned clip. */
export function DynamicMeshPanel({ controller, layer, row, scene, timeMs, edit, disabled, onChange }: {
  controller: SurfaceMaskController; layer: Layer; row: ModifierRecord; scene: ChronoScene
  timeMs: number; edit: EditorActions; disabled: boolean; onChange(values: Readonly<Record<string, unknown>>): void
}) {
  const binding = useMemo(() => readDynamicMeshSettings(row), [row])
  const request = useMemo(() => ({ layerId: layer.id, modifierId: row.id }), [layer.id, row.id])
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  const job = snapshot?.source.ownerId === layer.id && controller.getDynamicRequest()?.modifierId === row.id ? snapshot : undefined
  const active = job?.status === 'queued' || job?.status === 'running' || job?.status === 'committing'
  const prepared = job?.status === 'preview-ready' && job.preview?.version === 2 ? job.preview : undefined
  const saved = useMemo(() => {
    if (!binding.assetId) return {}
    try {
      const clip = readDynamicMeshAsset(scene.assets.find(asset => asset.id === binding.assetId))
      const stale = !row.enabled || dynamicMeshSourceKey(scene, request) !== clip.sourceKey
      return { clip, notice: stale && row.enabled ? 'Contact inputs changed. Prepare a new bake to update this map.' : undefined }
    } catch (error) { return { notice: error instanceof Error ? error.message : String(error) } }
  }, [binding.assetId, row.enabled, request, scene])
  const [notice, setNotice] = useState('')
  const canvas = useRef<HTMLCanvasElement>()
  const recipe = binding.recipe, clip = prepared ?? saved.clip
  const imageOptions = scene.assets.filter(asset => asset.type === 'image').map(asset => <option key={asset.id} value={asset.id}>{asset.name}</option>)
  const candidates = scene.layers.filter(candidate => isDynamicMeshTarget(candidate, layer.id) && !recipe.targets.some(target => target.layerId === candidate.id))
  const replace = (targetId: string, patch?: Partial<DynamicMeshTarget>) => onChange({
    targets: patch ? recipe.targets.map(target => target.layerId === targetId ? { ...target, ...patch } : target)
      : recipe.targets.filter(target => target.layerId !== targetId),
  })
  const errors = (operation: () => void | Promise<void>) => {
    setNotice('')
    try { void Promise.resolve(operation()).catch(error => setNotice(error instanceof Error ? error.message : String(error))) }
    catch (error) { setNotice(error instanceof Error ? error.message : String(error)) }
  }
  const draw = (node: HTMLCanvasElement) => { canvas.current = node }
  return <section className="space-y-3" aria-label="Dynamic Mesh contact map">
    <fieldset className="space-y-2" disabled={disabled || active}>
      <legend className="font-medium">Contact targets</legend>
      <SelectControl className="w-full" aria-label="Add contact target" value="" disabled={recipe.targets.length >= 16 || !candidates.length}
        onChange={event => onChange({ targets: [...recipe.targets, { layerId: event.target.value }] })}>
        <option value="">Add target…</option>
        {candidates.map(candidate => <option key={candidate.id} value={candidate.id}>{candidate.name} · {candidate.type}</option>)}
      </SelectControl>
      {recipe.targets.map(target => {
        const source = scene.layers.find(candidate => candidate.id === target.layerId)
        const name = source?.name ?? 'Missing target'
        return <div key={target.layerId} className="space-y-2 rounded border border-gray-700 p-2">
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate" title={name}>{name}</span>
            <EditIconButton label={`Remove target ${name}`} icon={<WelcomeIcon name="trash" size={16} />} onClick={() => replace(target.layerId)} />
          </div>
          <label className={field}>Contact pattern
            <SelectControl value={target.maskAssetId ?? ''} aria-label={`${name} contact pattern`}
              onChange={event => replace(target.layerId, { maskAssetId: event.target.value || undefined })}>
              <option value="">Use target alpha</option>{imageOptions}
            </SelectControl>
          </label>
          {source?.type === 'particleEmitter' && <div>Particle radius (px)<ScrubInput fieldLabel={`${name} particle radius`} value={target.radiusPx ?? 4}
            min={.25} max={512} step={.25} onChange={radiusPx => replace(target.layerId, { radiusPx })} />
            {!source.particleEmitter?.playback?.enabled && <p className="text-amber-300">Apply a 2D particle bake first.</p>}
          </div>}
        </div>
      })}
    </fieldset>
    <fieldset className="grid grid-cols-2 gap-2" disabled={disabled || active}>
      <legend className="font-medium">Bake range</legend>
      <div>Start (ms)<ScrubInput fieldLabel="Contact start (ms)" value={recipe.startMs} min={0}
        max={scene.composition.durationMs} onChange={startMs => onChange({ startMs })} /></div>
      <div>End (ms)<ScrubInput fieldLabel="Contact end (ms)" value={recipe.endMs || scene.composition.durationMs} min={0}
        max={scene.composition.durationMs} onChange={endMs => onChange({ endMs })} /></div>
      <label className={field + ' col-span-2'}>Map resolution
        <SelectControl value={recipe.resolution} onChange={event => onChange({ resolution: Number(event.target.value) })}>
          {[128, 256, 512].map(size => <option key={size} value={size}>{size} × {size}</option>)}
        </SelectControl>
      </label>
    </fieldset>
    <fieldset className="grid grid-cols-2 gap-2" disabled={disabled}>
      <legend className="font-medium">Texture blend</legend>
      <label className={field}>White · Texture A
        <SelectControl value={binding.textureAId ?? ''} onChange={event => onChange({ textureAId: event.target.value || undefined })}>
          <option value="">Choose image</option>{imageOptions}
        </SelectControl>
      </label>
      <label className={field}>Black · Texture B
        <SelectControl value={binding.textureBId ?? ''} onChange={event => onChange({ textureBId: event.target.value || undefined })}>
          <option value="">Choose image</option>{imageOptions}
        </SelectControl>
      </label>
    </fieldset>
    <div className="grid grid-cols-[5rem_1fr] items-start gap-3">
      <SurfaceMaskPreview clip={clip} resolution={recipe.resolution} timeMs={timeMs} onCanvas={draw} />
      <div className="min-w-0 space-y-2">
        <div className="flex flex-wrap gap-1">
          <EditIconButton label="Prepare contact map" icon={<WelcomeIcon name="play" size={16} />}
            disabled={disabled || active || !row.enabled || !recipe.targets.length} onClick={() => errors(() => controller.startDynamic(request))} />
          {active && <EditIconButton label="Cancel contact bake" icon={<WelcomeIcon name="stop" size={16} />} onClick={() => controller.cancel()} />}
          {prepared && <>
            <EditIconButton label="Apply contact bake" icon={<WelcomeIcon name="save" size={16} />} onClick={() => errors(() => controller.apply())} disabled={disabled} />
            <EditIconButton label="Discard contact preview" icon={<WelcomeIcon name="trash" size={16} />} onClick={() => controller.discard()} />
          </>}
          {clip && <EditIconButton label="Save contact map as PNG asset" icon={<WelcomeIcon name="download" size={16} />}
            onClick={() => errors(async () => {
              if (!canvas.current) return
              await importMaskBitmap(canvas.current, `${layer.name} contact ${Math.round(timeMs)} ms.png`,
                edit.getDocumentSignal(), () => !edit.isTransactionActive(), edit.dispatchCommand)
              setNotice('Contact map saved as a PNG asset.')
            })} />}
        </div>
        <p role="status" className="text-gray-300">{notice || job?.error || job?.progress.message || saved.notice || (clip ? 'Contact map' : 'White until contact is baked.')}</p>
      </div>
    </div>
  </section>
}
