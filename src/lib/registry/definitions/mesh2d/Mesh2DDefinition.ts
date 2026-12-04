import { modifierStackService } from '@/lib/modifiers/scene'
import { meshModifierRestIdentity } from '@/lib/modifiers/mesh/restIdentity'
import { MESH_DEPTH_ENVELOPES } from '@/lib/mesh2d/spatial25d/channels'
import { DEFAULT_TRANSFORM } from '@/lib/defaults'
import {
  computeMesh2DLocalBounds,
  ShapeBoundaryMesh2DGenerator,
  SplineBoundaryMesh2DGenerator,
  StructuredGridMesh2DGenerator,
  type Mesh2DShapeKind,
  type ShapeBoundaryInput,
} from '@/lib/geometry'
import { writePropertyPath } from '@/lib/scene/properties/writePropertyPath'
import type { Layer } from '@/lib/types'
import type { StructuredGridMesh2DSource } from '@/lib/types/mesh2d'
import type { LayerDefinition } from '../../LayerDefinition'
import type { PropertyGroup } from '../../PropertySchema'
import { appearanceGroup, fillGroup, geometryGroup, transformGroup } from '../sharedSchemas'

let mesh2DCounter = 0
const generator = new StructuredGridMesh2DGenerator()
const defaultGridSegments = 1
const splineGenerator = new SplineBoundaryMesh2DGenerator()
const shapeGenerator = new ShapeBoundaryMesh2DGenerator()

/** Creates a complete, portable structured-grid Mesh2D layer. */
export function newStructuredGridMesh2DLayer(): Layer {
  mesh2DCounter++
  const mesh2d = generator.generate({ width: 240, height: 160, columns: defaultGridSegments, rows: defaultGridSegments })
  return {
    id: `mesh2d_${Date.now().toString(36)}_${mesh2DCounter}`,
    name: `Mesh2D Grid ${mesh2DCounter}`,
    type: 'mesh2d',
    transform: { ...DEFAULT_TRANSFORM, anchorX: 120, anchorY: 80 },
    opacity: 1,
    size: { width: 240, height: 160 },
    style: { fill: { type: 'solid', color: '#3B82F6', opacity: 100 } },
    mesh2d,
  }
}

/**
 * Regenerates one structured-grid layer from a complete source recipe.
 *
 * The operation is pure and returns a full layer snapshot suitable for one
 * `makeUpdateLayerCmd` undo step. A pivot that was centered on the previous
 * source remains centered after resizing; a custom pivot is preserved.
 * Invalid or over-budget data and changes to bound rest geometry throw.
 * An existing modifier stack is re-evaluated against the new grid recipe.
 */
export function regenerateStructuredGridMesh2DLayer(
  layer: Layer,
  source: StructuredGridMesh2DSource,
): Layer {
  if (layer.type !== 'mesh2d' || !layer.mesh2d) throw new Error('Expected a structured-grid Mesh2D layer')
  const stack = layer.modifierStack
  const input = stack?.source.kind === 'mesh2d' ? stack.source.mesh : layer.mesh2d
  const previous = input.source
  if (previous.kind !== 'structuredGrid' || stack && stack.source.kind !== 'mesh2d')
    throw new Error('Expected a structured-grid Mesh2D source')
  const mesh2d = generator.generate(source)
  const { pins, deformation, skin, spatial } = layer.mesh2d
  if ((pins?.vertexIds.length || deformation || skin || spatial)
    && meshModifierRestIdentity(input.geometry) !== meshModifierRestIdentity(mesh2d.geometry))
    throw new Error('Detach pins, skin, deformation or vertex depth before regenerating this Grid.')
  const centeredX = Math.abs(layer.transform.anchorX - previous.width / 2) <= 1e-9
  const centeredY = Math.abs(layer.transform.anchorY - previous.height / 2) <= 1e-9
  const resized: Layer = {
    ...layer,
    size: { width: source.width, height: source.height },
    transform: {
      ...layer.transform,
      anchorX: centeredX ? source.width / 2 : layer.transform.anchorX,
      anchorY: centeredY ? source.height / 2 : layer.transform.anchorY,
    },
    mesh2d: { ...layer.mesh2d, ...mesh2d },
  }
  return stack
    ? modifierStackService.execute(resized, { ...stack, source: { kind: 'mesh2d', mesh: { ...input, ...mesh2d } } })
    : resized
}

/**
 * Creates an independent Mesh2D layer from one closed spline layer.
 *
 * The spline is not replaced or mutated. Geometry and the initial transform
 * use the spline's local/source spaces, while source id + fingerprint retain a
 * regeneration link. Only serializable layer data is copied.
 */
export function newSplineBoundaryMesh2DLayer(
  sourceLayer: Layer,
  options: { flattenTolerance?: number } = {},
): Layer {
  if (sourceLayer.type !== 'spline' || !sourceLayer.spline) {
    throw new Error('Mesh2D boundary source must be a spline layer')
  }
  mesh2DCounter++
  const mesh2d = splineGenerator.generate(sourceLayer.id, sourceLayer.spline, options)
  const bounds = computeMesh2DLocalBounds(mesh2d.geometry)
  if (!bounds) throw new Error('Spline boundary produced no finite Mesh2D bounds')
  return {
    id: `mesh2d_${Date.now().toString(36)}_${mesh2DCounter}`,
    name: `${sourceLayer.name} Mesh2D`,
    type: 'mesh2d',
    transform: { ...sourceLayer.transform },
    opacity: sourceLayer.opacity,
    size: { width: bounds.width, height: bounds.height },
    style: copyMeshStyle(sourceLayer),
    blendMode: sourceLayer.blendMode,
    parentId: sourceLayer.parentId,
    startMs: sourceLayer.startMs,
    endMs: sourceLayer.endMs,
    mesh2d,
  }
}

/** Regenerates spline-derived geometry while preserving Mesh2D layer styling and placement. */
export function regenerateSplineBoundaryMesh2DLayer(
  layer: Layer,
  sourceLayer: Layer,
  options: { flattenTolerance?: number } = {},
): Layer {
  if (layer.type !== 'mesh2d' || layer.mesh2d?.source.kind !== 'splineBoundary') {
    throw new Error('Expected a spline-boundary Mesh2D layer')
  }
  if (sourceLayer.type !== 'spline' || !sourceLayer.spline || sourceLayer.id !== layer.mesh2d.source.sourceLayerId) {
    throw new Error('Mesh2D source spline is missing or does not match the stored source id')
  }
  const mesh2d = splineGenerator.generate(sourceLayer.id, sourceLayer.spline, {
    flattenTolerance: options.flattenTolerance ?? layer.mesh2d.source.flattenTolerance,
  })
  const bounds = computeMesh2DLocalBounds(mesh2d.geometry)
  if (!bounds) throw new Error('Spline boundary produced no finite Mesh2D bounds')
  return { ...layer, size: { width: bounds.width, height: bounds.height }, mesh2d: { ...mesh2d, skin: layer.mesh2d.skin, spatial:layer.mesh2d.spatial, spatialOperations:layer.mesh2d.spatialOperations } }
}

/** Returns false for a missing, invalid or changed bound spline. */
export function isSplineBoundaryMesh2DCurrent(layer: Layer, sourceLayer: Layer | undefined): boolean {
  if (layer.type !== 'mesh2d' || layer.mesh2d?.source.kind !== 'splineBoundary') return false
  if (sourceLayer?.type !== 'spline' || !sourceLayer.spline || sourceLayer.id !== layer.mesh2d.source.sourceLayerId) return false
  return splineGenerator.isCurrent(layer.mesh2d, sourceLayer.spline)
}

/** Returns whether a layer is a closed parametric shape supported by Mesh2D. */
export function canCreateShapeBoundaryMesh2D(sourceLayer: Layer | undefined): boolean {
  if (sourceLayer?.type !== 'shape' || !sourceLayer.size) return false
  return shapeGenerator.supports(shapeKindOf(sourceLayer))
}

/**
 * Creates a separate source-linked Mesh2D from a closed parametric shape.
 *
 * Shape parameters remain editable on the original layer. The mesh receives a
 * portable geometry snapshot plus a fingerprint link for explicit stale-state
 * detection and regeneration.
 */
export function newShapeBoundaryMesh2DLayer(
  sourceLayer: Layer,
  options: { flattenTolerance?: number } = {},
): Layer {
  const input = shapeBoundaryInput(sourceLayer)
  mesh2DCounter++
  const mesh2d = shapeGenerator.generate(sourceLayer.id, input, options)
  const bounds = computeMesh2DLocalBounds(mesh2d.geometry)
  if (!bounds) throw new Error('Shape boundary produced no finite Mesh2D bounds')
  return {
    id: `mesh2d_${Date.now().toString(36)}_${mesh2DCounter}`,
    name: `${sourceLayer.name} Mesh2D`,
    type: 'mesh2d',
    transform: { ...sourceLayer.transform },
    opacity: sourceLayer.opacity,
    size: { width: bounds.width, height: bounds.height },
    style: copyMeshStyle(sourceLayer),
    blendMode: sourceLayer.blendMode,
    parentId: sourceLayer.parentId,
    startMs: sourceLayer.startMs,
    endMs: sourceLayer.endMs,
    mesh2d,
  }
}

/** Regenerates shape-derived geometry while preserving Mesh2D styling and placement. */
export function regenerateShapeBoundaryMesh2DLayer(
  layer: Layer,
  sourceLayer: Layer,
  options: { flattenTolerance?: number } = {},
): Layer {
  if (layer.type !== 'mesh2d' || layer.mesh2d?.source.kind !== 'shapeBoundary') {
    throw new Error('Expected a shape-boundary Mesh2D layer')
  }
  if (sourceLayer.id !== layer.mesh2d.source.sourceLayerId) {
    throw new Error('Mesh2D source shape is missing or does not match the stored source id')
  }
  const input = shapeBoundaryInput(sourceLayer)
  const mesh2d = shapeGenerator.generate(sourceLayer.id, input, {
    flattenTolerance: options.flattenTolerance ?? layer.mesh2d.source.flattenTolerance,
  })
  const bounds = computeMesh2DLocalBounds(mesh2d.geometry)
  if (!bounds) throw new Error('Shape boundary produced no finite Mesh2D bounds')
  return { ...layer, size: { width: bounds.width, height: bounds.height }, mesh2d: { ...mesh2d, skin: layer.mesh2d.skin, spatial:layer.mesh2d.spatial, spatialOperations:layer.mesh2d.spatialOperations } }
}

/** Returns false for a missing, open, invalid or changed bound shape. */
export function isShapeBoundaryMesh2DCurrent(layer: Layer, sourceLayer: Layer | undefined): boolean {
  if (layer.type !== 'mesh2d' || layer.mesh2d?.source.kind !== 'shapeBoundary') return false
  if (sourceLayer?.id !== layer.mesh2d.source.sourceLayerId) return false
  try {
    return shapeGenerator.isCurrent(layer.mesh2d, shapeBoundaryInput(sourceLayer))
  } catch {
    return false
  }
}

function shapeBoundaryInput(sourceLayer: Layer): ShapeBoundaryInput {
  if (sourceLayer.type !== 'shape' || !sourceLayer.size) {
    throw new Error('Mesh2D boundary source must be a parametric shape layer')
  }
  const kind = shapeKindOf(sourceLayer)
  if (!shapeGenerator.supports(kind)) {
    throw new Error(`Shape "${kind}" is open or unsupported as a Mesh2D boundary`)
  }
  return {
    kind,
    size: sourceLayer.size,
    params: sourceLayer.shapeParams,
    cornerRadius: sourceLayer.style?.cornerRadius,
  }
}

function shapeKindOf(sourceLayer: Layer): Mesh2DShapeKind {
  return sourceLayer.shapeKind ?? sourceLayer.shape ?? 'rect'
}

function copyMeshStyle(sourceLayer: Layer): NonNullable<Layer['style']> {
  const fill = sourceLayer.style?.fill
  if (!fill) return { fill: { type: 'solid', color: '#3B82F6', opacity: 100 } }
  return {
    fill: {
      ...fill,
      gradient: fill.gradient ? {
        ...fill.gradient,
        stops: fill.gradient.stops.map(stop => ({ ...stop })),
      } : undefined,
    },
  }
}

const meshGeometryGroup = (): PropertyGroup => geometryGroup([
  { id: 'meshColumns', path: 'mesh2d.source.columns', group: 'Geometry', label: 'Horizontal Segments', valueType: 'number', animatable: false, defaultValue: defaultGridSegments, min: 1, max: 256, step: 1 },
  { id: 'meshRows', path: 'mesh2d.source.rows', group: 'Geometry', label: 'Vertical Segments', valueType: 'number', animatable: false, defaultValue: defaultGridSegments, min: 1, max: 256, step: 1 },
  { id: 'meshWidth', path: 'mesh2d.source.width', group: 'Geometry', label: 'Width', valueType: 'number', animatable: false, defaultValue: 240, min: 1, max: 8192, step: 1 },
  { id: 'meshHeight', path: 'mesh2d.source.height', group: 'Geometry', label: 'Height', valueType: 'number', animatable: false, defaultValue: 160, min: 1, max: 8192, step: 1 },
  { id: 'meshDiagonal', path: 'mesh2d.source.diagonal', group: 'Geometry', label: 'Quad Diagonal', valueType: 'select', animatable: false, defaultValue: 'topLeftToBottomRight', fullWidth: true,
    options: [
      { value: 'topLeftToBottomRight', label: 'Top-left → bottom-right' },
      { value: 'topRightToBottomLeft', label: 'Top-right → bottom-left' },
    ],
  },
])

const regeneratedPaths = new Set([
  'mesh2d.source.width',
  'mesh2d.source.height',
  'mesh2d.source.columns',
  'mesh2d.source.rows',
  'mesh2d.source.diagonal',
])

/** Structured-grid Mesh2D definition and derived-geometry edit strategy. */
export const mesh2DDefinition: LayerDefinition = {
  kind: 'mesh2d',
  label: 'Structured Grid',
  iconKey: 'box3d',
  category: 'Mesh & Surface',
  createDefault: newStructuredGridMesh2DLayer,
  getPropertyGroups: layer => [transformGroup(), appearanceGroup(),
    ...(layer.mesh2d?.source.kind === 'structuredGrid' ? [meshGeometryGroup()] : []), fillGroup(),
    ...(layer.mesh2d?.spatial?[{title:'Spatial mesh',schemas:MESH_DEPTH_ENVELOPES.map(key=>({id:'meshDepth-'+key,path:'mesh2d.spatial.'+key,group:'Spatial mesh',label:key==='envelope'?'Spatial influence':key==='bendEnvelope'?'Bend influence':'Twist influence',valueType:'number' as const,animatable:true,defaultValue:1,min:key==='envelope'?0:-1,max:1,step:.01}))}]:[]),
    ...(layer.mesh2d?.skin ? [{ title: 'Skin', schemas: [{ id: 'skinEnvelope', path: 'mesh2d.skin.envelope', group: 'Skin',
      label: 'Deformation influence', valueType: 'number' as const, animatable: true, defaultValue: 1, min: 0, max: 1, step: .01 }] }] : [])],
  applyPropertyChange(layer, path, value) {
    const updated = writePropertyPath(layer, path, value, true)
    if (!regeneratedPaths.has(path)) return updated
    if (!updated.mesh2d || updated.mesh2d.source.kind !== 'structuredGrid') {
      throw new Error('Mesh2D source is missing or unsupported')
    }
    const source = updated.mesh2d.source
    // Compare pivot ownership with the pre-edit recipe. Passing `updated`
    // would make a formerly centred pivot appear custom after width/height
    // has already changed in the temporary source snapshot.
    return regenerateStructuredGridMesh2DLayer(layer, {
      ...source,
      columns: Number(source.columns),
      rows: Number(source.rows),
      width: Number(source.width),
      height: Number(source.height),
    })
  },
}
