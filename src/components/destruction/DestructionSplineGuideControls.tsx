import { SelectControl } from '@/components/inputs/NativeFieldControls'
import ScrubInput from '@/components/inputs/ScrubInput'
import { FRACTURE_MAX_TARGET_SIZE_PX, FRACTURE_MIN_TARGET_SIZE_PX } from '@/lib/fracture/FractureVariableDistribution'
import type { DestructionPreviewController } from './useDestructionPreview'

const button = 'min-h-8 rounded border border-gray-600 px-2 hover:bg-gray-800 focus-visible:outline-blue-400 disabled:opacity-45'
const field = 'min-w-0 space-y-1'
const defaultNoise = { amplitudePx: 4, frequency: 2, seed: 1 }

/** Bind one open contour to a density or physical cut recipe. Parameters
 * remain in the Destruction draft until the existing Preview/Apply flow. */
export function DestructionSplineGuideControls({ controller, drawing, onDraw, onFinish, onCancel }: {
  controller: Pick<DestructionPreviewController, 'splineGuide' | 'splineGuideLayers' | 'canEdit' | 'bindSplineGuide' | 'updateSplineGuide'>
  drawing: boolean
  onDraw(): void
  onFinish(): void
  onCancel(): void
}) {
  const { splineGuide: guide, splineGuideLayers: layers, canEdit, bindSplineGuide, updateSplineGuide } = controller
  const noise = guide.noise
  const selected = layers.find(layer => layer.id === guide.layerId)
  const disabled = !canEdit || drawing
  return <fieldset data-editor-input-scope="" className="min-w-0 space-y-2 rounded border border-gray-700 p-2">
    <legend className="px-1 font-medium">Spline guide</legend>
    {drawing ? <div className="space-y-2">
      <p role="status">Click the viewport to place points. Enter finishes the guide. Esc cancels.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button} onClick={onFinish}>Finish Guide</button>
        <button type="button" className={button} onClick={onCancel}>Cancel Drawing</button>
      </div>
    </div> : <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
      <SelectControl aria-label="Fracture spline guide" className="min-h-9 w-full" value={guide.layerId}
        disabled={disabled} onChange={event => bindSplineGuide(event.target.value)}>
        <option value="">Choose an open Spline…</option>
        {guide.layerId && !selected && <option value={guide.layerId}>Guide unavailable</option>}
        {layers.map(layer => <option key={layer.id} value={layer.id}>{layer.name}</option>)}
      </SelectControl>
      <button type="button" className={button} onClick={onDraw} disabled={disabled}>Draw Guide</button>
    </div>}
    {selected && selected.contours.length > 1 && <label className={field}>Open contour
      <SelectControl className="min-h-9 w-full" aria-label="Spline guide contour" value={guide.contourId}
        disabled={disabled} onChange={event => updateSplineGuide({ contourId: event.target.value })}>
        {!selected.contours.some(contour => contour.id === guide.contourId) && <option value={guide.contourId}>Contour unavailable</option>}
        {selected.contours.map((contour, i) => <option key={contour.id} value={contour.id}>Contour {i + 1}</option>)}
      </SelectControl>
    </label>}
    <label className={field}>Purpose
      <SelectControl className="min-h-9 w-full" aria-label="Spline guide mode" value={guide.mode} disabled={disabled}
        onChange={event => updateSplineGuide({ mode: event.target.value === 'cut' ? 'cut' : 'density' })}>
        <option value="density">Density Guide</option>
        <option value="cut">Cut</option>
      </SelectControl>
    </label>
    {guide.layerId && <>
      {guide.mode === 'density' && <div className="grid grid-cols-2 gap-2">
        <label className={field}>Start size (local px)
          <ScrubInput fieldLabel="Guide start size" value={guide.startSizePx} resetValue={18}
            min={FRACTURE_MIN_TARGET_SIZE_PX} max={FRACTURE_MAX_TARGET_SIZE_PX} disabled={disabled}
            onChange={startSizePx => updateSplineGuide({ startSizePx })} />
        </label>
        <label className={field}>End size (local px)
          <ScrubInput fieldLabel="Guide end size" value={guide.endSizePx} resetValue={60}
            min={FRACTURE_MIN_TARGET_SIZE_PX} max={FRACTURE_MAX_TARGET_SIZE_PX} disabled={disabled}
            onChange={endSizePx => updateSplineGuide({ endSizePx })} />
        </label>
        <label className={field}>Influence width (px)
          <ScrubInput fieldLabel="Guide influence width" value={guide.influenceWidthPx} resetValue={80}
            min={1} max={100_000} disabled={disabled}
            onChange={influenceWidthPx => updateSplineGuide({ influenceWidthPx })} />
        </label>
      </div>}
      <div className="flex flex-wrap gap-3">
        {guide.mode === 'density' && <label className="flex min-h-8 items-center gap-1.5">
          <input type="checkbox" aria-label="Reverse guide direction" checked={guide.reverse} disabled={disabled}
            onChange={event => updateSplineGuide({ reverse: event.target.checked })} /> Reverse direction
        </label>}
        <label className="flex min-h-8 items-center gap-1.5">
          <input type="checkbox" aria-label="Guide noise" checked={!!noise} disabled={disabled}
            onChange={event => updateSplineGuide({ noise: event.target.checked ? defaultNoise : undefined })} /> Noise
        </label>
      </div>
      {noise && <div className="grid grid-cols-2 gap-2">
        <label className={field}>Amplitude (px)
          <ScrubInput fieldLabel="Guide noise amplitude" value={noise.amplitudePx} resetValue={4}
            min={0} max={100_000} disabled={disabled}
            onChange={amplitudePx => updateSplineGuide({ noise: { ...noise, amplitudePx } })} />
        </label>
        <label className={field}>Frequency (cycles / 100 px)
          <ScrubInput fieldLabel="Guide noise frequency" value={noise.frequency} resetValue={2}
            min={0.01} max={100} step={0.05} disabled={disabled}
            onChange={frequency => updateSplineGuide({ noise: { ...noise, frequency } })} />
        </label>
        <label className={field}>Noise seed
          <ScrubInput fieldLabel="Guide noise seed" value={noise.seed} resetValue={1}
            min={0} max={0xffffffff} integer disabled={disabled}
            onChange={seed => updateSplineGuide({ noise: { ...noise, seed } })} />
        </label>
      </div>}
    </>}
  </fieldset>
}
