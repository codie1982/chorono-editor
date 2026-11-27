import type { PropertyGroup } from '../registry/PropertySchema'
import { DEPTH25D_LIMIT } from './validation'

/** Explicit Z-only camera inspector; does not expose XY/orbit transforms. */
export function depth25DCameraGroups(): PropertyGroup[] {
  return [{ title: '2.5D Camera', schemas: [
    { id: 'cameraZ25d', path: 'depth25d.z', group: '2.5D Camera', label: 'Camera Z (px)', valueType: 'number', animatable: true, defaultValue: -1000, min: -DEPTH25D_LIMIT, max: DEPTH25D_LIMIT },
    { id: 'focal25d', path: 'camera25d.focalLength', group: '2.5D Camera', label: 'Focal distance (px)', valueType: 'number', animatable: false, defaultValue: 1000, min: 1, max: DEPTH25D_LIMIT },
    { id: 'near25d', path: 'camera25d.near', group: '2.5D Camera', label: 'Near clip (px)', valueType: 'number', animatable: false, defaultValue: 1, min: 1, max: DEPTH25D_LIMIT },
  ] }]
}
