import { OptimizeModifier } from './OptimizeModifier'
import { defaultOptimize } from '../optimize/target'
import { UvMapModifier, defaultUvMapSettings } from './UvMapModifier'
import { SkinModifier } from './SkinModifier'
import { createNativeSkin } from '../organic/nativeSkinBinding'
import { BendModifier, defaultBendSettings } from './BendModifier'
import { PathDeformModifier, defaultPathDeformSettings } from './PathDeformModifier'
import { SplineGeneratorModifier } from './SplineGeneratorModifier'
import { generatorDefaults } from '../spline/splineGeneratorSettings'
import { ModifierRegistry } from '../../../modifiers/ModifierRegistry'
import { EditPolyModifier } from './EditPolyModifier'
import { SelectModifier } from './SelectModifier'
import { XFormModifier, defaultXFormSettings } from './XFormModifier'
import { MirrorModifier, defaultMirrorSettings } from './MirrorModifier'
import { SubdivisionModifier, defaultSubdivisionSettings } from './SubdivisionModifier'
import { ArrayModifier, defaultArraySettings } from './ArrayModifier'
import { BevelModifier, defaultBevelSettings } from './BevelModifier'
import { ShellModifier, defaultShellSettings } from './ShellModifier'
import { topologyFingerprint } from './contracts'
import type { PolyStackContext, PolyStage } from './polyStackSource'

/** Finite 3D strategies use the shared dimension-independent registry/runner.
 * No 2D geometry converter or renderer is made to accept a 3D surface. */
export const polyModifierRegistry = new ModifierRegistry<PolyStage, PolyStackContext>()
  .register({ descriptor: new EditPolyModifier({ id: 'descriptor', type: 'editPoly', version: 1, enabled: true, settings: {} }).descriptor,
    create: record => new EditPolyModifier(record), defaults: () => ({ source: { version: 1, id: 'pending', operations: [] } }) })
  .register({ descriptor: new SelectModifier({ id: 'descriptor', type: 'select', version: 1, enabled: true, settings: {} }).descriptor,
    create: record => new SelectModifier(record), defaults: input => ({ vertexIds: input.mesh.vertices.map(vertex => vertex.id), inputFingerprint: topologyFingerprint(input.mesh) }) })
  .register({ descriptor: new XFormModifier({ id: 'descriptor', type: 'xform', version: 1, enabled: true, settings: {} }).descriptor,
    create: record => new XFormModifier(record), defaults: () => ({ ...structuredClone(defaultXFormSettings) }) })
  .register({ descriptor: new MirrorModifier({ id: 'descriptor', type: 'mirror', version: 1, enabled: true, settings: {} }).descriptor,
    create: record => new MirrorModifier(record), defaults: () => ({ ...defaultMirrorSettings }) })
  .register({ descriptor: new SubdivisionModifier({ id: 'descriptor', type: 'subdivision', version: 1, enabled: true, settings: {} }).descriptor,
    create: record => new SubdivisionModifier(record), defaults: () => structuredClone(defaultSubdivisionSettings) })
  .register({ descriptor: new OptimizeModifier({id:'descriptor', type:'optimize', version:1, enabled:true, settings:{}}).descriptor,
    create: record => new OptimizeModifier(record), defaults: () => ({...defaultOptimize,faceIds:[],inputFingerprint:''}) })
  .register({ descriptor: new ShellModifier({ id: 'descriptor', type: 'shell', version: 1, enabled: true, settings: {} }).descriptor,
    create: record => new ShellModifier(record), defaults: () => ({ ...defaultShellSettings }) })

  .register({ descriptor: new BevelModifier({ id: 'descriptor', type: 'bevel', version: 1, enabled: true, settings: {} }).descriptor,
    create: record => new BevelModifier(record), defaults: () => ({ ...defaultBevelSettings }) })

  .register({ descriptor: new ArrayModifier({ id: 'descriptor', type: 'array', version: 1, enabled: true, settings: {} }).descriptor,
    create: record => new ArrayModifier(record), defaults: () => ({ ...defaultArraySettings }) })
  .register({ descriptor: new UvMapModifier({ id: 'descriptor', type: 'uvwMap', version: 1, enabled: true, settings: {} }).descriptor,
    create: record => new UvMapModifier(record), defaults: input => ({ ...defaultUvMapSettings(input) }) })


for (const type of ['splineExtrude', 'sweep', 'lathe'] as const) polyModifierRegistry.register({
  descriptor: new SplineGeneratorModifier({ id: 'descriptor', type, version: 1, enabled: true, settings: {} }).descriptor,
  create: record => new SplineGeneratorModifier(record), defaults: () => structuredClone(generatorDefaults[type]),
})

polyModifierRegistry.register({ descriptor: new BendModifier({ id: 'descriptor', type: 'bend', version: 1, enabled: true, settings: {} }).descriptor,
  create: record => new BendModifier(record), defaults: () => ({ ...defaultBendSettings }) })
polyModifierRegistry.register({ descriptor: new PathDeformModifier({ id: 'descriptor', type: 'pathDeform', version: 1, enabled: true, settings: {} }).descriptor,
  create: record => new PathDeformModifier(record), defaults: () => structuredClone(defaultPathDeformSettings) })

polyModifierRegistry.register({ descriptor: new SkinModifier({ id: 'descriptor', type: 'skin', version: 1, enabled: true, settings: {} }).descriptor,
  create: record => new SkinModifier(record), defaults: input => ({ source: createNativeSkin(input.mesh) }) })
