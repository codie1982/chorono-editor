import { readFile } from 'node:fs/promises'
import { describe, expect, it, vi } from 'vitest'
import { withModelContent } from '../content/modelContent'
import type { ModelInventory } from '../content/types'
import { modelDefaults } from '../source/modelDefaults'
import { ModelAssetService } from '../resources/ModelAssetService'
import { neutralFaceValues, withModelFace } from './modelFaceSource'
import { inspectModelFace } from './inspectModelFace'

const zero = { x: 0, y: 0, z: 0 }
const node = { name: 'Duplicate', kind: 'Bone', parentId: null, materialIds: [],
  position: zero, rotation: zero, scale: { x: 1, y: 1, z: 1 }, visible: true }
const inventory: ModelInventory = {
  revision: 'b'.repeat(64), clips: [], materials: {}, textures: [], textureColorSpaces: [],
  nodes: [{ ...node, id: 'n1' }, { ...node, id: 'n2' }, { ...node, kind: 'Mesh', id: 'n3',
    morphTargets: [0, 1, 2].map(index => ({ index, name: 'Same', weight: 0 })) }],
  uvMeshes: { n3: [{ id: 'g0', vertexCount: 3, triangleCount: 1, uvSets: [0], cornerVertices: Uint16Array.of(0,1,2) }] },
  materialSlots: { n3: [{ id: 'p0', meshId: 'g0', materialId: 'm0' }] },
}

/** A valid partial mapping, with deliberate node and morph name collisions. */
function partial() {
  return withModelFace(withModelContent(modelDefaults('a'), inventory), 'primary', inventory, {
    eyes: { rightId: 'n2', horizontal: { axis: 'x', degrees: 15 }, vertical: { axis: 'y', degrees: 20 } },
    morphs: { 'eyeBlink.R': { nodeId: 'n3', index: 1 } }, values: { ...neutralFaceValues(), eyeLookX: -.25 },
  })
}

describe('decoded face inventory', () => {
  it('distinguishes missing geometry from unassigned roles without promoting legacy data', () => {
    const data = modelDefaults('a')
    const report = inspectModelFace(data, { ...inventory, nodes: inventory.nodes.slice(0, 2) }, 'primary')
    expect(data.content).toBeUndefined()
    expect(report).toMatchObject({ boneCount: 2, morphCount: 0, savedNodeCount: 0, totalNodes: 2 })
    expect(report.roles.find(r => r.role === 'jawOpen')).toMatchObject({ status: 'unbound', targets: [], writer: null })
    expect(report.roles.find(r => r.role === 'eyeBlink.L')).toMatchObject({ status: 'missing', value: null })
  })

  it('uses exact IDs, reports one eye, and separates a frozen target from a broken index', () => {
    const data = partial()
    data.content!.instances.primary.nodes.n3.frozen = true
    const report = inspectModelFace(data, inventory, 'primary')
    expect(report.roles.find(r => r.role === 'eyeLookX')).toMatchObject({
      status: 'partial', value: -.25, range: [-1, 1], targets: [{ side: 'right', nodeId: 'n2' }],
    })
    expect(report.roles.find(r => r.role === 'eyeBlink.R')).toMatchObject({
      status: 'locked', targets: [{ index: 1, nodeId: 'n3' }], writer: 'base',
    })
    const broken = structuredClone(inventory)
    broken.nodes[2].morphTargets = broken.nodes[2].morphTargets!.slice(0, 1)
    expect(inspectModelFace(data, broken, 'primary').roles.find(r => r.role === 'eyeBlink.R'))
      .toMatchObject({ status: 'stale', value: null, writer: null })
  })

  it('paginates inside dense geometry and detaches the returned summaries', () => {
    const data = partial()
    const before = structuredClone({ data, inventory })
    const options = { offset: 4, limit: 2, assetRevision: inventory.revision }
    const read = inspectModelFace(data, inventory, 'primary', options)
    expect(read).toMatchObject({ nextOffset: 6, totalRows: 7, nodes: [{ continued: true,
      nodeId: 'n3', morphTargets: [{ index: 1 }, { index: 2 }] }] })
    read.nodes[0].morphTargets[0].name = 'changed'
    const last = inspectModelFace(data, inventory, 'primary', { ...options, offset: 6 })
    expect(last.nodes[0].primitives).toEqual([{ meshId: 'g0', primitiveId: 'p0', vertexCount: 3, triangleCount: 1 }])
    expect(last.nextOffset).toBeNull()
    expect(() => inspectModelFace(data, inventory, 'primary', { offset: 1 })).toThrow(/revision/)
    expect(() => inspectModelFace(data, inventory, 'primary', { limit: 101 })).toThrow(/limit/)
    expect({ data, inventory }).toEqual(before)
  })

  it('identifies native ownership without confusing a body translation with a rotation', () => {
    const data = partial()
    data.content!.instances.primary.native = { clipId: 'c0', inMs: 0, outMs: 1000, timeMs: 0, mode: 'play',
      speed: 1, loop: true, channels: [{ nodeId: 'n1', field: 'rotation' }, { nodeId: 'n2', field: 'position' }] }
    const read = inspectModelFace(data, inventory, 'primary', { timeMs: 1240 })
    expect(read.nativeTimeMs).toBe(240)
    expect(read.nodes[0].rotationOwner).toBe('nativeClip')
    expect(read.nodes[1].rotationOwner).toBeNull()
  })
})

// The opt-in inventory check reads original GLB bytes through a folder broker.
// Node uses a stand-in bitmap. This is not a visual render acceptance test.
const adaFile = process.env.CHORONO_QA64_ADA
it.runIf(adaFile)('reports no mapped controls on the original Ada without editing the body', async () => {
  const revision = 'c22fcafda6a02d6ebb6f890d629702a7c0021d4b12bf2c59c43e10241a33419c'
  const service = new ModelAssetService()
  vi.stubGlobal('choronoProjects', { readProjectModel: async () => new Uint8Array(await readFile(adaFile!)) })
  vi.stubGlobal('self', { URL })
  vi.stubGlobal('ProgressEvent', Event)
  vi.stubGlobal('createImageBitmap', async () => ({ width: 2048, height: 2048, close() {} }))
  try {
    const lease = await service.acquire({ id: 'ada', name: 'Ada-Toon.glb', type: 'model3d', url: 'chorono-model:' + revision })
    try {
      const decoded = lease.value.inventory!
      const before = structuredClone(decoded.clips)
      const read = inspectModelFace(modelDefaults('ada'), decoded, 'primary')
      expect(read).toMatchObject({ assetRevision: revision, boneCount: 66, morphCount: 0 })
      expect(read.roles.every(r => !r.targets.length && !r.writer)).toBe(true)
      expect(decoded.clips).toEqual(before)
      expect(decoded.clips.flatMap(clip => clip.channels)).toHaveLength(27)
    } finally { lease.release() }
  } finally { service.clearIdle(); vi.unstubAllGlobals() }
}, 30000)
