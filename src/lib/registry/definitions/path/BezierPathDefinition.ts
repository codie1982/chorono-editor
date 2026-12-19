// ── Bezier Path LayerDefinition (Pen Tool layer) ─────────────────────────────

import { bezierPathToPathDefinition } from '@/lib/path/bezierToPathDefinition'
import type { Layer } from '@/lib/types'
import type { LayerDefinition } from '../../LayerDefinition'
import type { PropertyGroup } from '../../PropertySchema'
import type { PathDefinition } from '@/lib/geometry'
import { newBezierPathLayer } from '@/lib/defaults'
import { transformGroup, appearanceGroup, strokeGroup, trimGroup } from '../sharedSchemas'

const pathGroup = (): PropertyGroup => ({
  title: 'Path',
  schemas: [
    { id: 'closed', path: 'path.closed', group: 'Path', label: 'Closed', valueType: 'boolean', animatable: false, defaultValue: false },
    // Anchor list is rendered by a custom panel widget — schema is sentinel only
  ],
  showWhen: (l) => l.type === 'path',
})

/** Convert a layer.path (BezierPath with anchor handles) to a NormalizedPathDefinition. */
export const bezierPathToNormalized = (layer: Layer): PathDefinition => {
  return layer.path ? bezierPathToPathDefinition(layer.path, 2) : { closed: false, commands: [] }
}

export const bezierPathDefinition: LayerDefinition = {
  kind:    'bezierPath',
  label:   'Bezier Path',
  iconKey: 'bezierPath',
  category: 'Path & Vector',
  createDefault: () => newBezierPathLayer(),
  propertyGroupsAreStatic: true,
  getPropertyGroups: () => [
    transformGroup(),
    appearanceGroup(),
    pathGroup(),
    strokeGroup(),
    trimGroup(),
  ],
  toPath: bezierPathToNormalized,
}
