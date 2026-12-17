'use client'
import { useMemo } from 'react'
import type { Layer } from '@/lib/types'
import { ShapeToPathConverter } from '@/lib/geometry/ShapeToPathConverter'
import { flattenPathContours } from '@/lib/geometry/flattenPathContours'
import { boundaryMeasures, boxMeasures, circleMeasures } from '@/lib/geometry/guides/measurementGeometry'
import { formatViewportLength, viewportArea, type ViewportCalibration } from '@/lib/geometry/guides/ViewportMeasurement'
import { followPathGeometry } from '@/lib/path/followPathSource'
import { useViewportCalibration } from './useViewportCalibration'

/** Measure the authored outline before transforms, strokes and modifiers.
 * For a single contour, curves use an adaptive 0.1 local-pixel tolerance.
 * Keep open path length, omit area for invalid and ambiguous boundaries. */
export function localLayerMeasurements(layer:Layer) {
  try {
    const kind = layer.shapeKind ?? layer.shape ?? 'rect'
    const size = layer.type==='shape' ? layer.size : undefined
    if (size) {
      const {width,height}=size
      if (!(width>0 && height>0)) return
      const a={x:0,y:0}
      if (kind==='circle' || kind==='ellipse' && width===height) {
        const value = circleMeasures(a,{x:Math.min(width,height)/2,y:0})
        return {length:value.circumference,area:value.area,approximate:false}
      }
      if (kind==='rect' && !layer.style?.cornerRadius && !layer.shapeParams) {
        const value = boxMeasures(a,{x:width,y:height})
        return {length:value.perimeter,area:value.area,approximate:false}
      }
    }
    const args = size && [kind,size,layer.shapeParams,layer.style?.cornerRadius] as const
    if (args && ShapeToPathConverter.estimateCommandCount(...args)>512) return
    const path = args ? ShapeToPathConverter.convert(...args) : followPathGeometry(layer)
    if (!path || path.commands.length>512) return
    const [ring] = flattenPathContours(path,.1,512,1)
    if (!ring) return
    return {...boundaryMeasures(ring.points,ring.closed), approximate:path.commands.some(c=>c.type==='Q'||c.type==='C')}
  } catch { return }
}

/** Read-only local metrics use the same calibration as measurement helpers. */
export function LayerMeasurements({layer,override}:{layer:Layer; override?:ViewportCalibration}) {
  const calibration = useViewportCalibration(override)
  const metrics = useMemo(()=>localLayerMeasurements(layer),[layer])
  if (!metrics?.length) return null
  const mark=metrics.approximate?'≈ ':''
  return <section aria-label="Local measurements" className="grid gap-1 text-xs text-slate-300">
    <strong>Local measurements</strong>
    <p>Length {mark}{formatViewportLength(metrics.length,calibration)}</p>
    {metrics.area!==null && <p>Area {mark}{Number(viewportArea(metrics.area,calibration).toFixed(3))} {calibration.unit}²</p>}
  </section>
}
