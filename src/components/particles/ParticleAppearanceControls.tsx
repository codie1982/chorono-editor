'use client'

import { useSyncExternalStore } from 'react'
import { SelectControl } from '@/components/inputs/NativeFieldControls'
import ScrubInput from '@/components/inputs/ScrubInput'
import { particleDisplayCounts } from '@/lib/particles/appearance/particleDisplaySelection'
import { isParticleVectorPrototypeLayer } from '@/lib/particles/appearance/particlePrototypeSource'
import type { ParticleSimulationSession } from '@/lib/particles/simulation/ParticleSimulationSession'
import { MAX_PARTICLE_DISPLAY_LIMIT, type ParticleAppearancePrototype, type ParticleRenderingConfig } from '@/lib/particles/types'
import type { ChronoScene, Layer } from '@/lib/types'

const defaultLimits = { viewport: MAX_PARTICLE_DISPLAY_LIMIT, final: MAX_PARTICLE_DISPLAY_LIMIT }

/** Author 2D particle drawing settings alongside existing SchemaPanel fields.
 * Updates run through the same layer command as the current appearance.
 */
export function ParticleAppearanceControls({ scene, layer, change, session }: {
  scene: ChronoScene
  layer: Layer
  change(layer: Layer): void
  session?: ParticleSimulationSession
}) {
  const emitter = layer.particleEmitter!
  const { displayLimits = defaultLimits, prototype } = emitter.rendering
  const geometry = scene.layers.filter(isParticleVectorPrototypeLayer)
  const assets = scene.assets.filter(asset => asset.type === 'image')
  const chosen = prototype?.kind === 'sceneLayer' ? `layer:${prototype.layerId}`
    : prototype?.kind === 'image' ? `image:${prototype.assetId}` : ''
  const missing = prototype?.kind === 'sceneLayer' && !geometry.some(item => item.id === prototype.layerId)
    || prototype?.kind === 'image' && !assets.some(item => item.id === prototype.assetId)
  const update = (patch: Partial<ParticleRenderingConfig>) => change({
    ...layer, particleEmitter: { ...emitter, rendering: { ...emitter.rendering, ...patch } },
  })

  return <div className="space-y-2 border-t border-gray-700 pt-3 text-xs">
    <label className="block space-y-1">Appearance source
      <SelectControl aria-label="Particle appearance source" className="min-h-9 w-full px-2" value={chosen} aria-invalid={missing}
        onChange={event => {
          const option = event.target.value
          const next: ParticleAppearancePrototype = option.startsWith('layer:') ? { kind: 'sceneLayer', layerId: option.slice(6) }
            : option.startsWith('image:') ? { kind: 'image', assetId: option.slice(6) } : { kind: 'primitive' }
          update({ prototype: next })
        }}>
        <option value="">Emitter shape</option>
        {missing && <option value={chosen} disabled>Unavailable appearance source</option>}
        {geometry.length > 0 && <optgroup label="Scene objects">
          {geometry.map(item => <option key={item.id} value={`layer:${item.id}`}>{item.name || item.id}</option>)}
        </optgroup>}
        {assets.length > 0 && <optgroup label="Image assets">
          {assets.map(item => <option key={item.id} value={`image:${item.id}`}>{item.name || item.id}</option>)}
        </optgroup>}
      </SelectControl>
    </label>
    <div className="grid grid-cols-[repeat(auto-fit,minmax(110px,1fr))] gap-2">
      {(['viewport', 'final'] as const).map(target => {
        const label = target === 'viewport' ? 'Viewport draw limit' : 'Final draw limit'
        return <label className="block space-y-1" key={target}>{label}
          <ScrubInput fieldLabel={label} integer min={0} max={MAX_PARTICLE_DISPLAY_LIMIT} resetValue={MAX_PARTICLE_DISPLAY_LIMIT}
            value={displayLimits[target]} onChange={value => update({ displayLimits: { ...displayLimits, [target]: value } })} />
        </label>
      })}
    </div>
    {session && !missing && <ParticleAppearanceCounts session={session} layerId={layer.id} limits={displayLimits} />}
  </div>
}

/** Read one complete physics frame for the two display budgets. */
function ParticleAppearanceCounts({ session, layerId, limits }: {
  session: ParticleSimulationSession
  layerId: string
  limits: NonNullable<ParticleRenderingConfig['displayLimits']>
}) {
  useSyncExternalStore(session.subscribe, session.getRevision, session.getRevision)
  const frame = session.frame(layerId)
  if (!frame) return null
  const { alive, viewport, final } = particleDisplayCounts(frame.particles, limits)
  return <p className="text-gray-300 tabular-nums">{alive} alive · Viewport {viewport.submitted} drawn · Final {final.submitted} drawn</p>
}
