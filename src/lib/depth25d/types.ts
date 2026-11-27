/** Portable opt-in planar perspective. No 3D workspace/camera is referenced. */
export interface Depth25DSettings { readonly schemaVersion: 1; readonly enabled: boolean; readonly cameraId: string }
/** Layer-local depth in composition pixels; inherited depths add, unaffected by XY scale. */
export interface Depth25DLayer { readonly z: number }
/** An empty group is a nonvisual Z camera controller. Its depth25d.z is the
 * absolute camera position; orientation/principal point are fixed. */
export interface Depth25DCamera { readonly schemaVersion: 1; readonly focalLength: number; readonly near: number }
