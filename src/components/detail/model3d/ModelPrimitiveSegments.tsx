'use client'
import { useState } from 'react'
import { changePrimitiveSegments, primitiveSegmentChangeReason } from '@/lib/model3d/modeling/poly/primitiveSegmentActions'
import { primitiveSegmentControls, type PrimitiveSegmentAxis } from '@/lib/model3d/modeling/poly/primitiveSegments'
import type { PrimitiveObject } from '@/lib/model3d/modeling/poly/primitiveSource'
import type { Model3DData } from '@/lib/model3d/types'
import { ModelNumber } from './ModelNumber'

/** Show the active generator's detached source counts under Geometry.
 * Scrubbing previews the input and commits topology once on release. */
export function ModelPrimitiveSegments({ data, object, onChange }: {
  data: Model3DData; object: PrimitiveObject; onChange(data: Model3DData): void
}) {
  const [failure, setFailure] = useState<{ object: PrimitiveObject; message: string }>()
  const reason = primitiveSegmentChangeReason(data, object)
  const change = (axis: PrimitiveSegmentAxis, value: number) => {
    try {
      const next = changePrimitiveSegments(data, object.id, axis, value)
      if (next !== data) onChange(next)
      setFailure(undefined)
    } catch (error) {
      setFailure({ object, message: error instanceof Error ? error.message : String(error) })
    }
  }
  return <>
    {primitiveSegmentControls(object.geometry).map(field => <ModelNumber key={field.axis} label={field.label}
      value={field.value} min={field.min} max={field.max} step={1} integer commitScrubOnRelease
      disabled={!!reason} onChange={value => change(field.axis, value)} />)}
    {reason && <p className="text-slate-400">{reason}</p>}
    {failure?.object === object && <p role="alert" className="text-red-300">{failure.message}</p>}
  </>
}
