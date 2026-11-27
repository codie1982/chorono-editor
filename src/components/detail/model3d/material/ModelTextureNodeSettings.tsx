'use client'

import { MATERIAL_IMAGE_CHANNELS, MATERIAL_PATTERN_LIMITS, type MaterialGraphNode, type MaterialImageChannel, type MaterialNormalConvention, type MaterialUvTransform } from '@/lib/model3d/material/materialGraph'
import { ModelNumber } from '../ModelNumber'
import styles from './ModelMaterialNodes.module.css'

const channelNames = { r: 'Red', g: 'Green', b: 'Blue', a: 'Alpha' }
const coordinates = [
  ['offsetU', 'Offset U', -64, 64], ['offsetV', 'Offset V', -64, 64],
  ['scaleU', 'Scale U', -64, 64], ['scaleV', 'Scale V', -64, 64],
  ['rotation', 'UV rotation (°)', -360, 360], ['pivotU', 'Pivot U', -64, 64], ['pivotV', 'Pivot V', -64, 64],
] as const satisfies readonly [keyof MaterialUvTransform, string, number, number][]

/** Edit one texture node while preserving its type, identity and connections. */
export function ModelTextureNodeSettings({ node, names, onChange }: {
  node: MaterialGraphNode; names?: readonly string[]; onChange(patch: Partial<MaterialGraphNode>): void
}) {
  if (node.kind === 'bitmap') return <label className="block space-y-1">
    <span>Bitmap image</span>
    <select className={styles.inputSelect} value={node.image} onChange={event => onChange({ image: Number(event.target.value) })}>
      <option value={-1}>Choose image</option>
      {names?.map((name, index) => name ? <option key={index} value={index}>{name}</option> : null)}
    </select>
  </label>
  if (node.kind === 'checker') return <div className="space-y-2">
    <label className={styles.color}>Color A<input type="color" value={node.colorA}
      onChange={event => onChange({ colorA: event.target.value })} /></label>
    <label className={styles.color}>Color B<input type="color" value={node.colorB}
      onChange={event => onChange({ colorB: event.target.value })} /></label>
    <ModelNumber label="Tiles U" min={1} max={MATERIAL_PATTERN_LIMITS.tiles} step={1} value={node.tilesU}
      onChange={value => onChange({ tilesU: Math.round(value) })} />
    <ModelNumber label="Tiles V" min={1} max={MATERIAL_PATTERN_LIMITS.tiles} step={1} value={node.tilesV}
      onChange={value => onChange({ tilesV: Math.round(value) })} />
  </div>
  if (node.kind === 'noise') return <div className="space-y-2">
    <ModelNumber label="Seed" min={0} max={MATERIAL_PATTERN_LIMITS.seed} step={1} value={node.seed}
      onChange={value => onChange({ seed: Math.round(value) })} />
    <ModelNumber label="Scale" min={1} max={MATERIAL_PATTERN_LIMITS.scale} step={1} value={node.scale}
      onChange={value => onChange({ scale: Math.round(value) })} />
    <ModelNumber label="Octaves" min={1} max={MATERIAL_PATTERN_LIMITS.octaves} step={1} value={node.octaves}
      onChange={value => onChange({ octaves: Math.round(value) })} />
  </div>
  if (node.kind === 'channelExtract') return <label className="block space-y-1">
    <span>Image channel</span>
    <select className={styles.inputSelect} value={node.channel} onChange={event => onChange({ channel: event.target.value as MaterialImageChannel })}>
      {MATERIAL_IMAGE_CHANNELS.map(channel => <option key={channel} value={channel}>{channelNames[channel]}</option>)}
    </select>
  </label>
  if (node.kind === 'mask') return <p className="text-xs text-slate-300">
    Connect a color texture and a coverage map. Use the material’s Mask or Blend alpha mode to show coverage on the surface.
  </p>
  if (node.kind === 'normalDecode') return <div className="space-y-2">
    <label className="block space-y-1">
      <span>Normal convention</span>
      <select className={styles.inputSelect} value={node.convention}
        onChange={event => onChange({ convention: event.target.value as MaterialNormalConvention })}>
        <option value="opengl">OpenGL (+Y)</option>
        <option value="directx">DirectX (−Y)</option>
      </select>
    </label>
    <ModelNumber label="Normal strength" min={0} max={4} step={.05} value={node.strength} onChange={strength => onChange({ strength })} />
  </div>
  if (node.kind !== 'uvTransform') return null
  const transform = node.transform
  return <div className="space-y-2">
    <label className="block space-y-1">
      <span>UV set</span>
      <select className={styles.inputSelect} value={transform.set} onChange={event => onChange({ transform: { ...transform, set: Number(event.target.value) } })}>
        {[0, 1, 2, 3].map(set => <option key={set} value={set}>UV{set}</option>)}
      </select>
    </label>
    {coordinates.map(([key, label, min, max]) => <ModelNumber key={key} label={label} value={transform[key]} min={min} max={max}
      step={key === 'rotation' ? 1 : .01} onChange={value => onChange({ transform: { ...transform, [key]:
        key.startsWith('scale') && Math.abs(value) < .001 ? .001 : value } })} />)}
  </div>
}
