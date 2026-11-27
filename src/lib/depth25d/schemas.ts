import type { PropertyGroup } from '../registry/PropertySchema'
import { DEPTH25D_LIMIT } from './validation'

/** Explicit optical camera Inspector; legacy group TRS stays non-optical.
 * Focal/near remain static. Missing additive source channels default to zero. */
export function depth25DCameraGroups(): PropertyGroup[] {
  return [{ title: '2.5D Camera', schemas: [
    { id: 'cameraZ25d', path: 'depth25d.z', group: '2.5D Camera', label: 'Camera Z (px)', valueType: 'number', animatable: true, defaultValue: -1000, min: -DEPTH25D_LIMIT, max: DEPTH25D_LIMIT },
    ...(['positionX','positionY','rotationXDeg','rotationYDeg','rotationZDeg'] as const).map(field => ({id:'camera25d'+field,path:'camera25d.'+field,group:'2.5D Camera',label:({'positionX':'Camera X (px)','positionY':'Camera Y (px)','rotationXDeg':'Camera X rotation (deg)','rotationYDeg':'Camera Y rotation (deg)','rotationZDeg':'Camera Z rotation (deg)'})[field],valueType:'number' as const,animatable:true,defaultValue:0,min:-DEPTH25D_LIMIT,max:DEPTH25D_LIMIT})),
    { id: 'focal25d', path: 'camera25d.focalLength', group: '2.5D Camera', label: 'Focal distance (px)', valueType: 'number', animatable: false, defaultValue: 1000, min: 1, max: DEPTH25D_LIMIT },
    { id: 'near25d', path: 'camera25d.near', group: '2.5D Camera', label: 'Near clip (px)', valueType: 'number', animatable: false, defaultValue: 1, min: 1, max: DEPTH25D_LIMIT },
  ] }]
}
