import type { ChronoScene, Layer, Transform } from '@/lib/types'
import type { FractureRegionGeneration } from '@/lib/types/fracture'
import type { RigidBodyBakeRecipe } from '@/lib/types/physics'
import { visualTransformFromRigidPose } from '@/lib/physics/RigidVisualTransform'
import { FractureAppearanceCompiler } from './FractureAppearanceCompiler'

/**
 * Builds editable Mesh2D layers for one portable FRACTURE1 generation.
 *
 * Each connected component receives a Mesh2D layer. The rigid route maps
 * it to a compound body. The geometry-only route uses the source coordinate
 * space and a centroid pivot. Both keep render triangles/UVs from the manifest
 * and own no solver or decoded-media handles.
 */
export class FractureRegionLayerFactory {
  constructor(private readonly appearanceCompiler = new FractureAppearanceCompiler()) {}

  /** Materialize legacy rigid-bake render layers from the recipe's body poses. */
  create(
    scene: Pick<ChronoScene, 'layers' | 'assets'>,
    generation: FractureRegionGeneration,
    recipe: RigidBodyBakeRecipe,
  ): Layer[] {
    const source = scene.layers.find(layer => layer.id === generation.source.ownerId)
    if (!source) throw new Error(`Fracture region source layer is missing: ${generation.source.ownerId}`)
    const snapshot = recipe.fractureAppearance?.sourceLayerId === source.id
      ? recipe.fractureAppearance
      : this.appearanceCompiler.snapshot(scene, source)
    const event = recipe.fractureEvents?.find(candidate => candidate.id === `${generation.generationId}:event`)
    if (!event || event.fragmentBodyIds.length !== generation.fragments.length) {
      throw new Error('Fracture region recipe does not match its generation')
    }
    const bodyByLayer = new Map(recipe.bodies.map(body => [body.layerId, body]))
    return this.createFragments(scene, source, generation, snapshot, (fragment, index) => {
      const body = bodyByLayer.get(fragment.id)
      if (!body || body.bodyId !== event.fragmentBodyIds[index] || body.collider !== 'compoundPolygon') {
        throw new Error(`Fracture region body mapping is invalid: ${fragment.id}`)
      }
      const transform = visualTransformFromRigidPose(body, {
        centerX: body.centerPx.x,
        centerY: body.centerPx.y,
        angleDeg: body.angleDeg,
      })
      return {
        x: transform.x,
        y: transform.y,
        scaleX: body.visual.uniformScale,
        scaleY: body.visual.uniformScale,
        rotationDeg: transform.rotationDeg,
        anchorX: body.visual.anchorX,
        anchorY: body.visual.anchorY,
      }
    })
  }

  /** Create editable fragments with identity relative to the source-aligned
   * group. A centred pivot changes later rotations without moving this pose. */
  createGeometryLayers(scene: Pick<ChronoScene, 'assets'>, source: Layer,
    generation: FractureRegionGeneration, groupId: string): Layer[] {
    const snapshot = this.appearanceCompiler.snapshot(scene, source)
    return this.createFragments(scene, source, generation, snapshot, fragment => ({
      x: 0, y: 0, scaleX: 1, scaleY: 1, rotationDeg: 0,
      anchorX: fragment.centroidPx.x, anchorY: fragment.centroidPx.y,
    }), groupId)
  }

  /** Shared materialization for the physics and static source-local profiles. */
  private createFragments(
    scene: Pick<ChronoScene, 'assets'>,
    source: Layer,
    generation: FractureRegionGeneration,
    snapshot: ReturnType<FractureAppearanceCompiler['snapshot']>,
    fragmentTransform: (fragment: FractureRegionGeneration['fragments'][number], index: number) => Transform,
    groupId?: string,
  ): Layer[] {
    const appearances = this.appearanceCompiler.createRegionFragmentAppearances(scene, source, generation, snapshot)
    return generation.fragments.map((fragment, index) => {
      const { mesh2d, ...appearance } = appearances[index]
      return {
        id: fragment.id,
        name: `${source.name} · Fragment ${index + 1}`,
        mode: '2danimation',
        ...appearance,
        mesh2d: groupId ? { ...mesh2d, source: { kind: 'authored', schemaVersion: 1 } } : mesh2d,
        ...(groupId ? { parentId: groupId } : {}),
        transform: fragmentTransform(fragment, index),
        opacity: 1,
        blendMode: source.blendMode,
        startMs: source.startMs,
        endMs: source.endMs,
      }
    })
  }
}
