'use client'

import type { MODEL_TEXTURE_INPUTS } from '@/lib/model3d/material/materialTextureInputs'

export type ModelTextureInputSpec = (typeof MODEL_TEXTURE_INPUTS)[number]
export interface ModelTextureChoices {
  sampling?: readonly string[]
  names: readonly string[]
  colorSpaces: readonly ('srgb' | 'linear')[]
}

/** Choose an imported texture for a single PBR socket with the matching color space. */
export function ModelTextureInput({ input: [, label, space], textures, value, onChange }: {
  input: ModelTextureInputSpec; textures: ModelTextureChoices; value: number; onChange(index: number): void
}) {
  return <label className="block min-w-0 space-y-1">
    <span className="text-slate-400">{label} <span className="text-[10px] uppercase">{space}</span></span>
    <select aria-label={`${label} texture`} value={value} onChange={event => onChange(Number(event.target.value))}
      className="w-full rounded border border-slate-600 bg-slate-800 px-2 py-1.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-400">
      <option value={-1}>None</option>
      {textures.names.map((name, index) => <option key={index} value={index} disabled={textures.colorSpaces[index] !== space}>{name}</option>)}
    </select>
    {textures.sampling?.[value] && <span className="block break-words text-[11px] text-slate-300">Source · {textures.sampling[value]}</span>}
  </label>
}
