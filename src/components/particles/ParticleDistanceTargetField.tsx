import { SelectControl } from '@/components/inputs/NativeFieldControls'
import type { ChronoScene } from '@/lib/types'
import type { ParticleNodeParameters } from '@/lib/particles/simulation/ParticleSimulationSource'

type DistanceTarget = Pick<ParticleNodeParameters, 'pointHelperId' | 'targetLayerId'>

/** Bind one editor point or IK target at a time through a single graph parameter edit. */
export function ParticleDistanceTargetField({ scene, target, className, change }: {
  scene: ChronoScene
  target: DistanceTarget
  className: string
  change: (target: DistanceTarget) => void
}) {
  const helpers = (scene.editorGuides?.helpers ?? []).flatMap((helper, index) => helper.kind === 'point'
    ? [{ id: helper.id, value: `helper:${helper.id}`, label: `Point ${index + 1}` }] : [])
  const targets = scene.layers.flatMap(layer => layer.type === 'group' && layer.bone2d?.kind === 'target'
    ? [{ id: layer.id, value: `layer:${layer.id}`, label: layer.name || layer.id }] : [])
  const selected = target.pointHelperId ? `helper:${target.pointHelperId}`
    : target.targetLayerId ? `layer:${target.targetLayerId}` : ''
  const available = helpers.some(helper => helper.value === selected) || targets.some(layer => layer.value === selected)
  return <label className="block text-xs">Distance target
    <SelectControl aria-label="Distance target" className={className} value={selected} onChange={event => {
      const selected = event.target.value
      change({
        pointHelperId: helpers.find(helper => helper.value === selected)?.id ?? '',
        targetLayerId: targets.find(target => target.value === selected)?.id ?? '',
      })
    }}>
      <option value="">Choose a point or IK target</option>
      {selected && !available && <option value={selected}>Missing target ({target.pointHelperId || target.targetLayerId})</option>}
      {helpers.length > 0 && <optgroup label="Point Helpers">
        {helpers.map(helper => <option key={helper.value} value={helper.value}>{helper.label}</option>)}
      </optgroup>}
      {targets.length > 0 && <optgroup label="IK Targets">
        {targets.map(target => <option key={target.value} value={target.value}>{target.label}</option>)}
      </optgroup>}
    </SelectControl>
  </label>
}
