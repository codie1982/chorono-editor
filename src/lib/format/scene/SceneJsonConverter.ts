import { assertParticleSceneSources } from '@/lib/particles/simulation/ParticleSceneValidation'
import { assertEditableImages } from '../../asset/imageDocument/validation'
import { assertModelTextureImages } from '../../model3d/texture/modelTextureSets'
import { assertSceneSpatialMeshes } from '../../mesh2d/spatial25d/validation'
import { assertSceneStrands } from '../../rig2d/strand2d/validation'
import { assertSceneRigBones } from '../../rig2d/boneGeometry'
import { assertSceneContacts } from '../../rig2d/contact2d/validation'
import { assertSceneSurfaceInk } from '../../animation/surfaceInk2d'
import { assertSceneSurfaceMasks } from '../../mesh2d/surfaceMask/codec'
import { assertScenePaint } from '../../paint/validatePaint'
import { assertProjectModelScenes } from '../../model3d/source/projectModelScenes'
import { assertModelLayer } from '../../model3d/source/modelCapabilities'
import { assertModelClipOwnership } from '../../model3d/animation/modelClipOwnership'
import { assertNumericInputExpressions } from '../../editor/inputExpressions/NumericInputExpression'
import { assertScenePropertyExpressions } from '../../expression/properties/PropertyExpression'
import type { ChronoScene } from '../../types'
import { assertAuthoringData } from '../../editor/authoring/AuthoringValidation'
import { assertSceneGuides } from '../../geometry/guides/sceneGuideData'
import { assertPhysicsSceneData } from '../../physics/PhysicsSceneValidation'
import { assertSceneBooleanOperations } from '../../booleanOperations/validation'
import { assertConversionRecipe } from '../../geometry/conversion/GeometryConversionService'
import { assertSceneModifierStacks } from '../../modifiers'
import { assertSplineInterpolation } from '../../spline/sampling/interpolation'
import { assertSceneSkinData } from '../../mesh2d/skin2d'
import { assertDepth25DScene } from '../../depth25d'
import { assertBoneGuide2D } from '../../rig2d/types'
import { assertSceneFluidBindings } from '../../simulation/fluid/PhysicsFluidAuthoring'
import { assertSceneGasBindings } from '../../simulation/gas/PhysicsGasAuthoring'

/** Shared recognition for an editable scene source. Merge keeps the historical
 * 1.x/layers/composition minimum; complete document opening additionally requires
 * the arrays consumed unconditionally by editor hooks. This is structural
 * recognition, not deep layer/topology/security validation or normalization. */
export function isChoronoScene(value: unknown, complete = false): value is ChronoScene {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const scene = value as Record<string, unknown>
  if (typeof scene.formatVersion !== 'string' || !scene.formatVersion.startsWith('1.') || !Array.isArray(scene.layers)
    || !scene.composition || typeof scene.composition !== 'object' || Array.isArray(scene.composition)) return false
  return !complete || ['assets', 'timelines', 'parameters', 'bindings', 'triggers'].every(key => Array.isArray(scene[key]))
}

/** Convert decoded JSON to a scene without cloning, changing IDs, normalizing
 * URLs, or dropping unknown serializable fields. Syntax errors remain SyntaxError;
 * wrong version/structure throws a descriptive Error. Byte/text limits and source
 * lifetime belong to the reader. Parsed object memory is platform-managed and
 * not represented by the text reservation. MCP has stricter protocol limits and
 * deep validation; that protocol migration is intentionally outside this change. */
export function parseSceneJson(text: string, complete = false): ChronoScene {
  return validateSceneJsonValue(JSON.parse(text), complete)
}

/** Validate a decoded JSON value with the same rules as source-file opening.
 * Returns the original scene value so callers can unwrap transport envelopes
 * without a second serialization or parse. */
export function validateSceneJsonValue(scene: unknown, complete = false): ChronoScene {
  if (!isChoronoScene(scene, complete)) throw new Error(complete
    ? 'Not a complete Chorono scene: expected version 1.x, composition, layers, assets, timelines, parameters, bindings and triggers.'
    : 'Not a valid Chorono scene: expected version 1.x, a composition object and a layers array.')
  scene.layers.forEach(layer => {
    assertModelLayer(layer, scene.layers)
    assertBoneGuide2D(layer)
    assertModelTextureImages(layer.model3d, scene.assets ?? [])
  })
  assertProjectModelScenes(scene)
  assertSceneSkinData(scene)
  assertDepth25DScene(scene)
  assertSceneContacts(scene)
  assertSceneRigBones(scene)
  assertSceneStrands(scene)
  assertSceneSurfaceInk(scene)
  assertSceneSurfaceMasks(scene)
  assertSceneFluidBindings(scene)
  assertSceneGasBindings(scene)
  assertSceneSpatialMeshes(scene)
  scene.layers.forEach(layer => { for (const object of Object.values(layer.spline?.subShapes ?? {})) if (object.interpolation !== undefined) assertSplineInterpolation(object.interpolation) })
  scene.layers.forEach(layer => assertModelClipOwnership(scene, layer))
  scene.layers.forEach(assertNumericInputExpressions)
  assertScenePropertyExpressions(scene)
  if (Array.isArray(scene.assets)) {
    assertEditableImages(scene.assets)
    assertScenePaint(scene)
  }
  assertSceneGuides(scene.editorGuides)
  assertSceneBooleanOperations(scene)
  scene.layers.forEach(layer => { if (layer.geometryConversion) assertConversionRecipe(layer.geometryConversion) })
  assertSceneModifierStacks(scene)
  assertAuthoringData(scene.authoring)
  assertParticleSceneSources(scene)
  assertPhysicsSceneData(scene.physics)
  return scene
}
