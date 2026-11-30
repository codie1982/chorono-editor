'use client'

import type { ModelSimulationRuntime } from './ModelSimulationPanel'
import { ModelParticleAction } from './ModelParticleAction'

export const modelEmitterPickLabels = {
  point: 'Click a surface or the scene ground plane to place a point.',
  object: 'Click a native object to use its pivot as the emitter.',
  surface: 'Click a polygon face on a native object to emit from its surface.',
  volume: 'Click a native box or sphere to use its interior as the emitter volume.',
} as const

/** Choose a free point/volume or arm an explicit target pick in the current 3D viewport. */
export function ModelEmitterSourceControls({ editor }: { editor: ModelSimulationRuntime }) {
  const source = editor.emitter
  if (!source) return null
  const pick = editor.pick
  return <section aria-label="Emitter Source" className="space-y-2 border-y border-[var(--desktop-line,#475569)] py-2"
    onKeyDown={event => {
      if (pick && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); editor.choose() }
    }}>
    <h4 className="font-medium">Emitter Source</h4>
    <div className="flex flex-wrap gap-2">
      <ModelParticleAction icon="plus" label="Point" hint="Emit from one editable scene position."
        aria-pressed={source.mode === 'point' && !pick} onClick={() => editor.changeSource('point')} />
      <ModelParticleAction icon="link" label="Object" hint="Pick a native object and emit from its pivot."
        aria-pressed={pick === 'object' || !pick && source.mode === 'object'} onClick={() => editor.choose('object')} />
      <ModelParticleAction icon="grid" label="Surface" hint="Pick a native polygon and emit across the selected face."
        aria-pressed={pick === 'surface' || !pick && source.mode === 'surface'} onClick={() => editor.choose('surface')} />
      <ModelParticleAction icon="box" label="Volume" hint="Emit throughout an editable box or sphere."
        aria-pressed={source.mode === 'volume' && !pick} onClick={() => editor.changeSource('volume')} />
    </div>
    {source.mode === 'point' && <ModelParticleAction icon="plus" label="Place Point in Viewport"
      hint="Pick a scene position on native geometry or at Y = 0." aria-pressed={pick === 'point'} onClick={() => editor.choose('point')} />}
    {source.mode === 'volume' && <ModelParticleAction icon="link" label="Pick Volume Object" hint="Use a native box or sphere as the volume."
      aria-pressed={pick === 'volume'} onClick={() => editor.choose('volume')} />}
    {source.binding && <p className="text-gray-300">
      {source.name ?? source.binding.objectId}{source.binding.kind === 'surface' ? ` · Face ${source.binding.faceId}` : ''}
    </p>}
    {pick && <p role="status">{modelEmitterPickLabels[pick]} Press Esc to cancel.</p>}
    {(editor.pickError || source.error) && <p role="alert" className="text-red-300">{editor.pickError || source.error}</p>}
  </section>
}
