import { CheckboxControl, SelectControl } from '@/components/inputs/NativeFieldControls'
import ScrubInput from '@/components/inputs/ScrubInput'
import { FRACTURE_MAX_MASK_DIMENSION, FRACTURE_MAX_MASK_GAP_PX } from '@/lib/fracture/FractureMaskTrace'
import { DEFAULT_MESH2D_TEXTURE_TRANSFORM } from '@/lib/mesh2d/Mesh2DTextureMapping'
import type { FractureMaskMap } from '@/lib/types/fracture'
import type { Mesh2DTextureTransform } from '@/lib/types/mesh2d'
import type { Asset } from '@/lib/types'
import { defaultDestructionMaskMap } from './destructionPatternDrafts'
import { fractureMaskImageExceedsLimit } from '@/lib/fracture/readFractureMaskImage'

const field = 'min-w-0 space-y-1'
const placementFields = [
  { key: 'offsetX', label: 'Offset X (local px)', fieldLabel: 'Mask offset X', step: 1 },
  { key: 'offsetY', label: 'Offset Y (local px)', fieldLabel: 'Mask offset Y', step: 1 },
  { key: 'scaleX', label: 'Scale X', fieldLabel: 'Mask scale X', step: 0.05, min: 0.001 },
  { key: 'scaleY', label: 'Scale Y', fieldLabel: 'Mask scale Y', step: 0.05, min: 0.001 },
  { key: 'rotationDeg', label: 'Rotation (°)', fieldLabel: 'Mask rotation', step: 1 },
] as const
const flipFields = [{ key: 'flipX', label: 'Flip mask X' }, { key: 'flipY', label: 'Flip mask Y' }] as const

/** Edit the Mask Map draft using existing project images and local placement.
 * Raster acquisition only starts when the user requests Preview. */
export function DestructionMaskMapControls({ mask, images, disabled, onChange }: {
  mask: FractureMaskMap
  images: readonly Asset[]
  disabled: boolean
  onChange(patch: Partial<FractureMaskMap>): void
}) {
  const selected = images.find(image => image.id === mask.assetId)
  const bound = !!selected
  const oversize = fractureMaskImageExceedsLimit(selected?.width, selected?.height)
  const updatePlacement = <K extends keyof Mesh2DTextureTransform>(key: K, value: Mesh2DTextureTransform[K]) =>
    onChange({ transform: { ...mask.transform, [key]: value } })
  return <>
    <label className={field}>Mask image
      <SelectControl className="min-h-9 w-full" aria-label="Mask image" value={mask.assetId}
        disabled={disabled} onChange={event => onChange({ assetId: event.target.value })}>
        <option value="">Choose an image</option>
        {mask.assetId && !bound && <option value={mask.assetId}>Image unavailable</option>}
        {images.map(image => <option key={image.id} value={image.id}>{image.name || image.id}</option>)}
      </SelectControl>
    </label>
    <p className={oversize ? 'text-amber-300' : 'text-gray-400'}>
      {oversize ? `Choose a mask image up to ${FRACTURE_MAX_MASK_DIMENSION} × ${FRACTURE_MAX_MASK_DIMENSION} px.`
        : selected && !selected.url ? 'Relink this image to create a preview.'
        : images.length ? 'White lines mark cracks against the black material.'
        : 'Import an image or publish one in Texture Edit to use as a mask.'}
    </p>
    <div className="grid grid-cols-2 gap-2">
      <label className={field}>Threshold
        <ScrubInput fieldLabel="Mask threshold" value={mask.threshold} resetValue={defaultDestructionMaskMap.threshold}
          min={0.001} max={1} step={0.01} disabled={disabled} onChange={threshold => onChange({ threshold })} />
      </label>
      <label className={field}>Gap tolerance (image px)
        <ScrubInput fieldLabel="Mask gap" value={mask.gapTolerancePx} resetValue={defaultDestructionMaskMap.gapTolerancePx}
          min={0} max={FRACTURE_MAX_MASK_GAP_PX} step={1} disabled={disabled} onChange={gapTolerancePx => onChange({ gapTolerancePx })} />
      </label>
    </div>
    <fieldset className="min-w-0 rounded border border-gray-700 p-2">
      <legend className="px-1">Mask placement</legend>
      <div className="grid grid-cols-2 gap-2">
        {placementFields.map(field => <label key={field.key} className="min-w-0 space-y-1">{field.label}
          <ScrubInput fieldLabel={field.fieldLabel} value={mask.transform[field.key]}
            resetValue={DEFAULT_MESH2D_TEXTURE_TRANSFORM[field.key]} step={field.step}
            min={'min' in field ? field.min : undefined} disabled={disabled}
            onChange={value => updatePlacement(field.key, value)} />
        </label>)}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
        {flipFields.map(field => <label key={field.key} className="flex min-h-8 items-center gap-2">
          <CheckboxControl aria-label={field.label} checked={mask.transform[field.key]} disabled={disabled}
            onChange={event => updatePlacement(field.key, event.target.checked)} />{field.label}
        </label>)}
      </div>
    </fieldset>
  </>
}
