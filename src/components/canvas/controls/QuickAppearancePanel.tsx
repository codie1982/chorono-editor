'use client'
import { useState } from 'react'
import { DEFAULT_PATH_STROKE } from '@/lib/defaults'
import { setMesh2DTexture } from '@/lib/mesh2d'
import type { Asset, GradientFill, Layer, PathStrokeStyle, ShapeStyle, StrokeCap } from '@/lib/types'
import { LayerImageActions, type LayerImageActionHandlers } from '@/components/paint/LayerImageActions'
import ColorInput from '@/components/inputs/ColorInput'
import ScrubInput from '@/components/inputs/ScrubInput'
import { TextInput } from '@/components/inputs/TextInput'
import { CheckboxControl, SelectControl } from '@/components/inputs/NativeFieldControls'
import { GradientRamp } from '@/components/paint/GradientRamp'
import { addGradientStop, gradientInsertionOffset, MAX_GRADIENT_STOPS } from '@/lib/paint/gradientStops'
import Mesh2DTextureControls from '@/components/PropertiesPanel/Mesh2DTextureControls'
import { ImageFitSelect } from '@/components/paint/ImagePaintControls'
import { withStrokeType, strokeType } from '@/lib/paint/paintSource'
import { canAssignLayerImage } from '@/lib/paint/layerImage'
import { splineFillChoice, withSplineFillChoice, type SplineFillChoice } from '@/lib/paint/splineFillChoice'
import { syncTextLayerSize } from '@/lib/text/measureText'

const field = 'min-w-0 w-full rounded border border-slate-600 bg-slate-900 px-1.5 py-1 text-xs text-slate-100'

/** Edit the selected layer through its regular update path. Legacy Path Stroke
 * layers render pathStroke.stroke and ignore any stale shape-style paint. */
export function QuickAppearancePanel({ layer, assets, onChange, selectedStop, onSelectStop, imageActions }: {
  layer: Layer; assets: readonly Asset[]; onChange(layer: Layer): void
  imageActions?: LayerImageActionHandlers
  selectedStop: number | null; onSelectStop(index: number | null): void
}) {
  const style = layer.style ?? {}
  const { fill, stroke } = style
  const mesh = layer.mesh2d?.appearance
  const isImage = layer.type === 'image'
  const isMesh = layer.type === 'mesh2d'
  const isSpline = layer.type === 'spline'
  const hasLineCap = isSpline || layer.type === 'path'
  const pathStroke = layer.type === 'pathStroke' ? layer.pathStroke : undefined
  const textured = isMesh && mesh?.kind === 'texture'
  const [pendingMeshImage, setPendingMeshImage] = useState(false)
  const meshImage = textured || pendingMeshImage
  const hasFill = ['shape', 'spline', 'mesh2d', 'path'].includes(layer.type)
  const audio = layer.type === 'audio'
  const canEditImage = !!imageActions && canAssignLayerImage(layer)
  const imageSource = !isMesh && imageActions && canEditImage
    ? <LayerImageActions key={layer.id} layer={layer} assets={assets} handlers={imageActions} /> : null
  const gradient = fill?.type === 'gradient' ? fill.gradient : undefined
  const splineImage = isSpline && fill?.type === 'image' && fill.image?.assetId ? fill.image : undefined
  const strokeMode = strokeType(stroke)
  const stopIndex = selectedStop !== null && gradient?.stops[selectedStop] ? selectedStop : 0
  const stop = gradient?.stops[stopIndex]
  const setStyle = (patch: Partial<ShapeStyle>) => onChange({ ...layer, style: { ...style, ...patch } })
  const setPathStroke = (patch: Partial<PathStrokeStyle>) => {
    if (pathStroke) onChange({ ...layer, pathStroke: { ...pathStroke, stroke: { ...pathStroke.stroke, ...patch } } })
  }
  const setGradient = (gradient: GradientFill) => fill && setStyle({ fill: { ...fill, gradient } })
  const amount = (label: string, value: number, commit: (value: number) => void,
    options: { min: number; max?: number; step?: number; propertyPath?: string; resetValue?: number }) => (
    <div className="quick-appearance-field">
      <span>{label}</span><ScrubInput fieldLabel={label} value={value} onChange={commit} {...options} />
    </div>
  )

  return <>
    {isImage && imageSource}
    {layer.text && <><div className="grid gap-1"><span>Text</span>
      <TextInput propertyPath="text.value" fieldLabel="Text" value={layer.text.value} multiline
        onChange={value => onChange(syncTextLayerSize({ ...layer, text: { ...layer.text!, value } }, assets))} />
      </div>
      <ColorInput propertyPath="text.color" fieldLabel="Text color" value={layer.text.color} onChange={color => onChange({ ...layer, text: { ...layer.text!, color } })} />
      {amount('Font size', layer.text.fontSize, fontSize => onChange(syncTextLayerSize({ ...layer, text: { ...layer.text!, fontSize } }, assets)),
        { min: 1, max: 1024, propertyPath: 'text.fontSize' })}
    </>}
    {hasFill && <>
      <label className="quick-appearance-field"><span>Fill type</span>
        <SelectControl className="w-full" value={meshImage ? 'image' : splineFillChoice(fill)} onChange={event => {
          const choice = event.target.value as SplineFillChoice
          if (isMesh) {
            setPendingMeshImage(choice === 'image')
            if (choice === 'image') return
            const updated = textured ? setMesh2DTexture(layer, null) : layer
            onChange({ ...updated, style: { ...style, fill: withSplineFillChoice(fill, choice) } })
            return
          }
          setStyle({ fill: withSplineFillChoice(fill, choice) })
        }}>
          <option value="none">None</option><option value="solid">Color</option><option value="gradient">Linear Gradient</option>
          <option value="radial">Radial Gradient</option><option value="angle">Angle Gradient</option><option value="reflected">Reflected Gradient</option><option value="diamond">Diamond Gradient</option>
          {(isMesh || imageSource || fill?.type === 'image') && <option value="image" disabled={!isMesh && !imageSource}>Image</option>}
          {((isSpline && imageSource) || (fill?.type === 'image' && fill.image?.repeat)) && <option value="pattern">Pattern Fill</option>}
        </SelectControl>
      </label>
      {isMesh && meshImage && <Mesh2DTextureControls compact layer={layer} allAssets={assets}
        onLayerChange={next => { setPendingMeshImage(true); onChange(next) }} imageActions={canEditImage ? imageActions : undefined} />}
      {!isMesh && fill?.type === 'image' && imageSource}
      {splineImage && fill && <>
        <label className="quick-appearance-field"><span>Fit</span>
          <ImageFitSelect className={field} value={splineImage.fit}
            onChange={fit => setStyle({ fill: { ...fill, image: { ...splineImage, fit } } })} />
        </label>
        {splineImage.repeat && amount('Pattern scale %', (splineImage.scale ?? 1) * 100,
          percent => setStyle({ fill: { ...fill, image: { ...splineImage, scale: percent / 100 } } }),
          { min: 1, max: 10000 })}
      </>}
      {!meshImage && fill && fill.type !== 'none' && amount('Fill opacity', fill.opacity ?? 100,
        opacity => setStyle({ fill: { ...fill, opacity } }), { min: 0, max: 100, propertyPath: 'style.fill.opacity' })}
      {!meshImage && fill?.type === 'solid' && <ColorInput propertyPath="style.fill.color" fieldLabel="Quick fill color" value={fill.color ?? '#3B82F6'}
        onChange={color => setStyle({ fill: { ...fill, color } })} />}
      {!meshImage && gradient && fill && <>
        <GradientRamp gradient={gradient} onChange={setGradient} onSelect={onSelectStop} selectedStop={stopIndex} />
        <div className="quick-gradient-stop flex items-center gap-1">
          {stop && <div className="min-w-0 flex-1"><ColorInput fieldLabel={`Gradient stop ${stopIndex + 1} color`} value={stop.color}
            onChange={color => setGradient({ ...gradient, stops: gradient.stops.map((item, i) => i === stopIndex ? { ...item, color } : item) })} /></div>}
          <button type="button" aria-label="Add gradient stop" title="Add gradient stop" disabled={gradient.stops.length >= MAX_GRADIENT_STOPS}
            className="shrink-0 rounded border border-slate-600 px-2 py-1 text-xs hover:bg-slate-700 disabled:opacity-40"
            onClick={() => {
              onSelectStop(gradient.stops.length)
              setGradient(addGradientStop(gradient, gradientInsertionOffset(gradient)))
            }}>+</button>
        </div>
        {gradient.type !== 'radial' && amount('Gradient angle', gradient.angle ?? 0,
          angle => setGradient({ ...gradient, angle }), { min: 0, max: 360 })}
      </>}
    </>}
    {!audio && amount('Opacity', layer.opacity, opacity => onChange({ ...layer, opacity }),
      { min: 0, max: 1, step: 0.01, propertyPath: 'opacity' })}
    {layer.video && <>
      {amount('Playback volume', layer.video.volume ?? 1, volume => onChange({ ...layer, video: { ...layer.video!, volume } }),
        { min: 0, max: 1, step: 0.05, propertyPath: 'video.volume' })}
      <label className="flex items-center gap-2"><CheckboxControl checked={!!layer.video.loop}
        onChange={event => onChange({ ...layer, video: { ...layer.video!, loop: event.target.checked } })} />Loop</label>
    </>}
    {layer.frameSequence && <>
      {amount('Frames per second', layer.frameSequence.fps, fps => onChange({ ...layer, frameSequence: { ...layer.frameSequence!, fps } }),
        { min: 1, max: 240, propertyPath: 'frameSequence.fps' })}
      <label className="flex items-center gap-2"><CheckboxControl checked={layer.frameSequence.loop ?? true}
        onChange={event => onChange({ ...layer, frameSequence: { ...layer.frameSequence!, loop: event.target.checked } })} />Loop</label>
    </>}
    {layer.repeater && amount('Copies', layer.repeater.count, count => onChange({ ...layer, repeater: { ...layer.repeater!, count: Math.round(count) } }),
      { min: 1, max: 120, propertyPath: 'repeater.count' })}
    {layer.audio && <>
      {amount('Volume', layer.audio.volume ?? 1, volume => onChange({ ...layer, audio: { ...layer.audio!, volume } }),
        { min: 0, max: 1, step: 0.05, propertyPath: 'audio.volume' })}
      <label className="flex items-center gap-2"><CheckboxControl checked={!!layer.audio.muted}
        onChange={event => onChange({ ...layer, audio: { ...layer.audio!, muted: event.target.checked } })} />Mute</label>
    </>}
    {pathStroke && <>
      <div className="grid min-w-0 gap-1"><span>Stroke color</span>
        <ColorInput propertyPath="pathStroke.stroke.color" fieldLabel="Quick stroke color"
          value={pathStroke.stroke.color} onChange={color => setPathStroke({ color })} />
      </div>
      {amount('Stroke width', pathStroke.stroke.width, width => setPathStroke({ width }),
        { min: 0, step: 0.5, propertyPath: 'pathStroke.stroke.width', resetValue: DEFAULT_PATH_STROKE.width })}
      <label className="quick-appearance-field"><span>Stroke cap</span>
        <SelectControl className="w-full" value={pathStroke.stroke.cap ?? DEFAULT_PATH_STROKE.cap}
          onChange={event => setPathStroke({ cap: event.target.value as StrokeCap })}>
          <option value="butt">Flat</option><option value="round">Round</option><option value="square">Square</option>
        </SelectControl>
      </label>
    </>}
    {hasFill && !isMesh && <>
      <label className="quick-appearance-field"><span>Stroke</span>
        <SelectControl className="w-full" value={strokeMode} onChange={event => setStyle({ stroke: withStrokeType(stroke, event.target.value as 'none' | 'solid') })}>
          <option value="none">None</option><option value="solid">Color</option>
          {(strokeMode === 'gradient' || strokeMode === 'pattern') && <option value={strokeMode} disabled>{strokeMode}</option>}
        </SelectControl>
      </label>
      {stroke && strokeMode !== 'none' && <>
        {strokeMode === 'solid' && <ColorInput propertyPath="style.stroke.color" fieldLabel="Quick stroke color" value={stroke.color} onChange={color => setStyle({ stroke: { ...stroke, color } })} />}
        {amount('Stroke width', stroke.width, width => setStyle({ stroke: { ...stroke, width } }),
          { min: 0, max: 500, propertyPath: 'style.stroke.width' })}
        {amount('Stroke opacity', stroke.opacity ?? 100, opacity => setStyle({ stroke: { ...stroke, opacity } }),
          { min: 0, max: 100, propertyPath: 'style.stroke.opacity' })}
        {hasLineCap && <label className="quick-appearance-field"><span>Line cap</span>
          <SelectControl className="w-full" value={stroke.lineCap ?? 'butt'} onChange={event => setStyle({ stroke: { ...stroke, lineCap: event.target.value as 'butt' | 'round' | 'square' } })}>
            <option value="butt">Flat</option><option value="round">Round</option><option value="square">Square</option>
          </SelectControl></label>}
      </>}
      {layer.type === 'shape' && (layer.shapeKind ?? layer.shape) === 'rect' &&
        amount('Corner radius', style.cornerRadius ?? 0, cornerRadius => setStyle({ cornerRadius }),
          { min: 0, max: Math.min(layer.size?.width ?? 0, layer.size?.height ?? 0) / 2, propertyPath: 'style.cornerRadius' })}
    </>}
  </>
}
