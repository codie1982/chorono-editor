import type { ShapeFill } from '@/lib/types'
import { withFillType } from '@/lib/paint/paintSource'
import { paintSelectClass } from './ImagePaintControls'

/** Select a basic fill type while retaining inactive color, gradient and image values. */
export function FillTypeSelect({ fill, onChange }: { fill?: ShapeFill; onChange(value: ShapeFill): void }) {
  return <select aria-label="Fill Type" className={paintSelectClass} value={fill?.type ?? 'none'}
    onChange={event => onChange(withFillType(fill, event.target.value as ShapeFill['type']))}>
    <option value="none">None</option><option value="solid">Color</option>
    <option value="gradient">Gradient</option><option value="image">Image</option>
  </select>
}
