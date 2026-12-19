import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { BufferGeometry, Float32BufferAttribute, SkinnedMesh, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { armLoopGlb } from '../../../../packages/desktop/fixtures/arm-loop-glb.mjs'
import { prepareModelSource } from '../resources/modelInventory'
import { recoverTriangleQuads } from '../modeling/poly/triangleQuadRecovery'
import { closedEdgeLoops, edgeLoopCentroid } from '../modeling/poly/closedEdgeLoops'
import { importedLoopChain } from '../modeling/organic/importedLoopChain'
import { assignNativeFkHelpers, rotateNativeFkHelper } from '../modeling/organic/nativeFkHelpers'
import { nativeBoneMatrices } from '../modeling/organic/nativeSkinSource'
import { previewImportedSkinTransforms, withImportedSkin } from '../modeling/organic/importedSkinSource'
import { assertModelWebPlaybackExport } from '../source/modelCapabilities'
import { newModelLayer, validateModel } from '../source/modelDefaults'
import { contentInstance, withModelContent } from '../content/modelContent'
import { importedMeshIn, importedRigTopology } from './importedRigTopology'
import { ModelPose } from './ModelPose'
import { ModelImportedSkinGeometry } from './ModelImportedSkinGeometry'

/** Decode the same original skinned GLB arm used by the packaged editor check. */
async function arm() {
  const bytes = armLoopGlb()
  const gltf = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, '')
  const prepared = prepareModelSource(gltf.scene, gltf.animations, gltf.parser, 'a'.repeat(64))
  const mesh = importedMeshIn(prepared.root, 'n0', 'g0')!
  const topology = importedRigTopology(mesh.geometry)!
  const loops = Array.from(new Set(closedEdgeLoops(topology.mesh).values()))
  const pick = (y: number) => {
    const loop = loops.find(candidate => Math.abs(y - candidate.center.y) < 1e-5)
    expect(loop?.vertexIds).toHaveLength(16)
    return loop!
  }
  return { prepared, mesh, topology, sections: { Shoulder: pick(.345), Elbow: pick(.045), Wrist: pick(-.280) } }
}

describe('imported GLB loop rigs', () => {
  it.each([
    ['same edge direction', [0, 1, 2, 0, 1, 3]],
    ['non-manifold edge', [0, 1, 2, 1, 0, 3, 1, 0, 4]],
    ['isolated vertex', [0, 1, 2]],
    ['disconnected fan', [0, 1, 2, 0, 3, 4]],
  ] as const)('declines %s without altering a displayable primitive', (_, indices) => {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute([0,0,0, 1,0,0, 0,1,0, 0,-1,0, 0,0,1], 3))
    geometry.setIndex([...indices])
    for (const guide of [true, false, true, false]) expect(importedRigTopology(geometry, guide)).toBeUndefined()
    expect(Array.from(geometry.index!.array)).toEqual(indices)
    geometry.dispose()
  })

  it('leaves an oriented boundary mesh available for bind and guide reads', () => {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute([0,0,0, 1,0,0, 0,1,0, 0,-1,0], 3))
    geometry.setIndex([0,1,2, 1,0,3])
    for (const guide of [false, true]) expect(importedRigTopology(geometry, guide)?.vertexMap).toEqual([0,1,2,3])
    geometry.dispose()
  })

  it('recovers three anatomical center loops and authors only the distal limb', async () => {
    const { prepared, topology, sections, mesh } = await arm()
    expect(mesh).toBeInstanceOf(SkinnedMesh)
    expect(topology.vertexMap[0]).toBe(topology.vertexMap[16])
    const source = importedLoopChain(topology.mesh, sections, ['arm', 'forearm'])
    const transforms = nativeBoneMatrices(source.bones, false)
    for (const [name, length, x, y] of [['arm', 0, -.026, .345], ['forearm', 0, .044, .045],
      ['forearm', source.bones[1].displayLength, .144, -.280]] as const)
      expect(new Vector3(0, length, 0).applyMatrix4(transforms.get(name)!).distanceTo(new Vector3(x, y, 0))).toBeLessThan(1e-7)
    expect(source.weights.v0).toBeUndefined()
    expect(source.weights.v220).toBeDefined()
    const layer = newModelLayer('arm-layer', 'arm')
    const data = withModelContent(layer.model3d!, prepared.inventory)
    const address = { instanceId: 'primary', nodeId: 'n0', meshId: 'g0' }
    layer.model3d = withImportedSkin(data, address, prepared.inventory, topology.mesh, source)
    expect(() => validateModel(layer.model3d!)).not.toThrow()
    expect(() => assertModelWebPlaybackExport({ layers: [layer] })).toThrow(/imported Loop FK/)
    expect(() => withImportedSkin(data, { ...address, meshId: 'g9' }, prepared.inventory, topology.mesh, source)).toThrow(/missing primitive/)
    expect(() => importedLoopChain(topology.mesh, sections, ['arm_two', 'forearm_two'], source)).toThrow(/overlaps/)
    const before = layer.model3d!
    const posed = { ...source, bones: source.bones.map(bone => bone.id === 'arm'
      ? { ...bone, poseDelta: { ...bone.poseDelta, position: { x: .05, y: 0, z: 0 } } } : bone) }
    const preview = previewImportedSkinTransforms(before, address, posed)
    expect(preview).toEqual(withImportedSkin(before, address, prepared.inventory, topology.mesh, posed))
    expect(before.content?.instances.primary.meshSkins?.n0.g0).toBe(source)
    expect(preview.content?.instances.primary.nodes).toBe(before.content?.instances.primary.nodes)
    expect(withImportedSkin(before, address, prepared.inventory, topology.mesh, null)).toEqual(data)
  })

  it('allows a curved imported joint guide without relaxing the native contour or changing the saved bind graph', async () => {
    const { mesh, topology: legacy, sections } = await arm()
    const points = [[0, 0], [2, 0], [3, 1], [1, 1]].map(([x, y]) => ({ x, y, z: 0 }))
    const shortDiagonal = [[0, 1, 3], [1, 2, 3]] as const
    expect(recoverTriangleQuads(points, shortDiagonal)).toHaveLength(2)
    expect(recoverTriangleQuads(points, shortDiagonal, true)).toEqual([[1, 2, 3, 0]])
    const ring = Array.from({ length: 14 }, (_, i) => {
      const a = i * Math.PI / 7
      return { x: Math.cos(a), y: Math.sin(a), z: Math.cos(2 * a) * .175 }
    })
    expect(edgeLoopCentroid(ring)).toBeUndefined()
    expect(edgeLoopCentroid(ring, .22)).toEqual(expect.objectContaining({
      x: expect.closeTo(0, 10), y: expect.closeTo(0, 10), z: expect.closeTo(0, 10),
    }))
    const improved = importedRigTopology(mesh.geometry, true)!
    const before = importedLoopChain(legacy.mesh, sections, ['arm', 'forearm'])
    const after = importedLoopChain(improved.mesh, sections, ['arm', 'forearm'], undefined, legacy.mesh)
    expect(after.bind).toEqual(before.bind)
    expect(importedRigTopology(mesh.geometry)).toBe(legacy)
  })

  it('changes the rendered limb through FK and retains glTF joints, UV seams and the original imported pose', async () => {
    const { prepared, mesh, topology, sections } = await arm()
    const ids = ['arm', 'forearm'] as const
    const source = importedLoopChain(topology.mesh, sections, ids)
    const helper = rotateNativeFkHelper(assignNativeFkHelpers(source, ids, true), 'forearm', 'z', 35)
    const base = contentInstance('arm', prepared.inventory)
    const pose = new ModelPose(prepared)
    const imported = pose.getNode('n0') as SkinnedMesh
    const position = mesh.geometry.getAttribute('position'), probe = 214
    expect(imported.skeleton.bones).toHaveLength(2)
    try {
      pose.sample({ ...base, meshSkins: { n0: { g0: helper } } })
      const evaluated = imported.geometry.getAttribute('position')
      expect(evaluated.getX(probe)).not.toBeCloseTo(position.getX(probe), 4)
      expect(evaluated.getX(0)).toBe(position.getX(0))
      expect(imported.geometry.getAttribute('skinWeight').array).toEqual(mesh.geometry.getAttribute('skinWeight').array)
      expect(imported.geometry.getAttribute('uv').array).toEqual(mesh.geometry.getAttribute('uv').array)
      const originalElbow = pose.getNode('n2')!
      expect(originalElbow.rotation.z).toBeCloseTo(0)
      pose.sample({ ...base, nodes: { ...base.nodes, n2: { ...base.nodes.n2, rotation: { x: 0, y: 0, z: 20 } } }, meshSkins: { n0: { g0: helper } } })
      expect(originalElbow.rotation.z).toBeCloseTo(Math.PI / 9)
      expect(imported.geometry.getAttribute('position')).toBe(evaluated)
      pose.sample(base)
      expect(imported.geometry).toBe(mesh.geometry)
    } finally { pose.dispose() }

    const expanded = mesh.geometry.toNonIndexed(), deform = new ModelImportedSkinGeometry()
    try {
      const deformed = deform.resolve(mesh, mesh.geometry, expanded, helper)
      const corners = deformed.getAttribute('position')
      const originalVertex = mesh.geometry.index!.getX(corners.count - 1)
      expect(corners.getX(corners.count - 1)).not.toBeCloseTo(position.getX(originalVertex), 4)
      expect(deformed.getAttribute('uv').array).toEqual(expanded.getAttribute('uv').array)
      const other = deform.resolve(mesh.clone(), mesh.geometry, expanded, rotateNativeFkHelper(helper, 'forearm', 'z', -35))
      expect(other.getAttribute('position').array).not.toEqual(corners.array)
      const dispose = [deformed, other].map(geometry => {
        let disposed = false
        geometry.addEventListener('dispose', () => { disposed = true })
        return () => disposed
      })
      deform.finishSample(true)
      deform.finishSample(true)
      expect(dispose.every(called => called())).toBe(true)
    } finally { deform.finishSample(false); expanded.dispose() }
  })
})
