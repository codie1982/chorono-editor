import { BlendContainer, BlendDNA, type BlendBlock, type BlendStructRef } from './core/index.js'

export interface BlendObjectRecord {
  readonly name: string
  readonly type: number
  readonly dataAddress: bigint
  readonly parentAddress: bigint
  readonly location: readonly number[]
  readonly rotation: readonly number[]
  readonly quaternion: readonly number[]
  readonly scale: readonly number[]
}
/** Logical Blender polygon topology. Coordinates remain Blender Z-up; render
 * triangulation and Chorono Y-up mapping are separate downstream steps. */
export interface BlendMeshRecord {
  readonly name: string
  readonly positions: Float32Array
  readonly faceOffsets: Uint32Array
  readonly cornerVertices: Uint32Array
  readonly edgeVertices: Uint32Array
  readonly cornerEdges: Uint32Array
  readonly uvLayers: ReadonlyMap<string, Float32Array>
  readonly materialIndices: Uint32Array
  readonly sharpFaces: Uint8Array
}
interface ModernAttribute {
  readonly name: string; readonly domain: number; readonly type: number
  readonly offset: number; readonly byteLength: number; readonly size: number; readonly single: boolean
}

/** Conservative scene reader for SDNA-backed Object and Mesh records. Modern
 * CustomData layers and legacy MVert/MLoop/MPoly are decoded without Blender.
 * Missing required topology fails explicitly rather than yielding an empty mesh. */
export class BlendSceneReader {
  readonly dna: BlendDNA
  constructor(readonly file: BlendContainer) { this.dna = new BlendDNA(file) }

  objects(): readonly BlendObjectRecord[] {
    const result: BlendObjectRecord[] = []
    for (const block of this.file.byCode.get('OB') ?? []) {
      const ref = this.dna.ref(block)
      result.push({ name: this.string(ref, 'id.name').slice(2), type: this.number(ref, 'type'),
        dataAddress: this.pointer(ref, 'data'), parentAddress: this.pointer(ref, 'parent'),
        location: this.numbers(ref, 'loc'), rotation: this.numbers(ref, 'rot'),
        quaternion: this.numbers(ref, 'quat'), scale: this.numbers(ref, 'size') })
    }
    return result
  }

  meshes(): readonly BlendMeshRecord[] {
    return (this.file.byCode.get('ME') ?? []).map(block => this.mesh(this.dna.ref(block)))
  }

  mesh(ref: BlendStructRef): BlendMeshRecord {
    if (ref.struct.name !== 'Mesh') throw new Error('Expected Blender Mesh struct.')
    const vertexCount = this.count(ref, 'totvert'), faceCount = this.count(ref, 'totpoly'), cornerCount = this.count(ref, 'totloop')
    const edgeCount = this.count(ref, 'totedge')
    if (vertexCount > 20_000_000 || faceCount > 20_000_000 || edgeCount > 40_000_000 || cornerCount > 100_000_000) throw new RangeError('BLEND mesh topology limit exceeded.')
    const modern = this.modernAttributes(ref)
    const modernPosition = modern.find(attribute => attribute.name === 'position' && attribute.domain === 0 && attribute.type === 7)
    const positions = new Float32Array(vertexCount * 3)
    const positionLayer = this.layer(ref, 'vdata', 'position')
    const legacyPositions = this.pointer(ref, 'mvert')
    if (!modernPosition && !positionLayer && !legacyPositions && vertexCount) throw new Error('Mesh has no vertex positions.')
    for (let i = 0; i < vertexCount; i++) {
      const v = modernPosition ? undefined : positionLayer ? this.dataRef(positionLayer, i, 'vec3f', ref.block) : this.dataRef(legacyPositions, i, 'MVert', ref.block)
      const xyz = modernPosition ? this.rawFloats(modernPosition, i, 3, vertexCount)
        : positionLayer ? [this.number(v!, 'x'), this.number(v!, 'y'), this.number(v!, 'z')] : this.numbers(v!, 'co')
      positions.set(xyz, i * 3)
    }
    const cornerVertices = new Uint32Array(cornerCount)
    const modernCorner = modern.find(attribute => attribute.name === '.corner_vert' && attribute.domain === 3 && attribute.type === 3)
    const cornerLayer = this.layer(ref, 'ldata', '.corner_vert')
    const legacyCorners = this.pointer(ref, 'mloop')
    if (!modernCorner && !cornerLayer && !legacyCorners && cornerCount) throw new Error('Mesh has no corner vertex indices.')
    for (let i = 0; i < cornerCount; i++) {
      const corner = modernCorner ? undefined : cornerLayer ? this.dataRef(cornerLayer, i, 'MIntProperty', ref.block) : this.dataRef(legacyCorners, i, 'MLoop', ref.block)
      const vertex = modernCorner ? this.rawInt(modernCorner, i, cornerCount) : this.number(corner!, cornerLayer ? 'i' : 'v')
      if (vertex < 0 || vertex >= vertexCount) throw new RangeError('Mesh corner has invalid vertex index.')
      cornerVertices[i] = vertex
    }
    const modernEdges = modern.find(attribute => attribute.name === '.edge_verts' && attribute.domain === 1 && attribute.type === 4)
    const legacyEdges = this.layer(ref, 'edata', '.edge_verts') || this.pointer(ref, 'medge')
    const edgeVertices = new Uint32Array(edgeCount * 2)
    if (!modernEdges && !legacyEdges && edgeCount) throw new Error('Mesh has no edge vertex indices.')
    const attributeEdges = this.layer(ref, 'edata', '.edge_verts')
    for (let i = 0; i < edgeCount; i++) {
      let start: number, end: number
      if (modernEdges) {
        const at = this.attributeOffset(modernEdges, i, 8, edgeCount)
        start = this.file.binary.i32(at)
        end = this.file.binary.i32(at + 4)
      } else {
        const edge = this.dataRef(legacyEdges, i, attributeEdges ? 'vec2i' : 'MEdge', ref.block)
        start = this.number(edge, attributeEdges ? 'x' : 'v1')
        end = this.number(edge, attributeEdges ? 'y' : 'v2')
      }
      if (start < 0 || end < 0 || start >= vertexCount || end >= vertexCount) throw new RangeError('Mesh edge has invalid vertex index.')
      edgeVertices[i * 2] = start
      edgeVertices[i * 2 + 1] = end
    }
    const modernCornerEdge = modern.find(attribute => attribute.name === '.corner_edge' && attribute.domain === 3 && attribute.type === 3)
    const cornerEdgeLayer = this.layer(ref, 'ldata', '.corner_edge')
    const cornerEdges = new Uint32Array(cornerCount)
    if (!modernCornerEdge && !cornerEdgeLayer && !legacyCorners && cornerCount) throw new Error('Mesh has no corner edge indices.')
    for (let i = 0; i < cornerCount; i++) {
      const edge = modernCornerEdge ? this.rawInt(modernCornerEdge, i, cornerCount)
        : cornerEdgeLayer ? this.number(this.dataRef(cornerEdgeLayer, i, 'MIntProperty', ref.block), 'i')
          : this.number(this.dataRef(legacyCorners, i, 'MLoop', ref.block), 'e')
      if (edge < 0 || edge >= edgeCount) throw new RangeError('Mesh corner has invalid edge index.')
      cornerEdges[i] = edge
    }
    const faceOffsets = new Uint32Array(faceCount + 1)
    const offsets = this.pointer(ref, 'poly_offset_indices')
    const legacyFaces = this.pointer(ref, 'mpoly')
    if (offsets) {
      const target = this.file.resolve(offsets, ref.block)
      if (!target || target.relativeOffset + (faceCount + 1) * 4 > target.block.size) throw new Error('Mesh face offsets are missing.')
      for (let i = 0; i <= faceCount; i++) faceOffsets[i] = this.file.binary.i32(target.block.payloadOffset + target.relativeOffset + i * 4)
    } else if (legacyFaces) {
      for (let i = 0; i < faceCount; i++) {
        const face = this.dataRef(legacyFaces, i, 'MPoly', ref.block)
        faceOffsets[i] = this.number(face, 'loopstart')
        faceOffsets[i + 1] = faceOffsets[i] + this.number(face, 'totloop')
      }
    } else if (faceCount) throw new Error('Mesh has no polygon offsets.')
    if (faceOffsets[0] !== 0 || faceOffsets[faceCount] !== cornerCount) throw new Error('Mesh polygon offsets do not cover corners.')
    for (let i = 0; i < faceCount; i++) if (faceOffsets[i + 1] < faceOffsets[i] + 3 || faceOffsets[i + 1] > cornerCount) throw new Error('Invalid mesh polygon offset sequence.')
    const materialIndices = new Uint32Array(faceCount)
    const sharpFaces = new Uint8Array(faceCount)
    const material = modern.find(item => item.domain === 2 && item.type === 3 && item.name === 'material_index')
    const sharp = modern.find(item => item.domain === 2 && item.type === 0 && item.name === 'sharp_face')
    const materialLayer = this.layer(ref, 'pdata', 'material_index')
    const sharpLayer = this.layer(ref, 'pdata', 'sharp_face')
    const sharpData = sharpLayer ? this.file.resolve(sharpLayer, ref.block) : undefined
    if (sharpLayer && (!sharpData || sharpData.block.size - sharpData.relativeOffset < faceCount)) throw new Error('Invalid sharp face layer.')
    for (let i = 0; i < faceCount; i++) {
      const poly = legacyFaces && !offsets ? this.dataRef(legacyFaces, i, 'MPoly', ref.block) : undefined
      const slot = material ? this.rawInt(material, i, faceCount)
        : materialLayer ? this.number(this.dataRef(materialLayer, i, 'MIntProperty', ref.block), 'i')
          : poly ? this.number(poly, 'mat_nr') : 0
      if (slot < 0) throw new Error('Invalid negative polygon material index.')
      materialIndices[i] = slot
      sharpFaces[i] = sharp ? this.file.binary.u8(this.attributeOffset(sharp, i, 1, faceCount))
        : sharpData ? this.file.binary.u8(sharpData.block.payloadOffset + sharpData.relativeOffset + i)
          : poly ? Number((this.number(poly, 'flag') & 1) === 0) : 0
    }
    const uvLayers = new Map<string, Float32Array>()
    for (const layer of modern.filter(attribute => attribute.domain === 3 && attribute.type === 6 && !attribute.name.startsWith('.'))) {
      const uv = new Float32Array(cornerCount * 2)
      for (let i = 0; i < cornerCount; i++) uv.set(this.rawFloats(layer, i, 2, cornerCount), i * 2)
      uvLayers.set(layer.name, uv)
    }
    for (const layer of this.layers(ref, 'ldata')) {
      if (layer.structName !== 'vec2f' || !layer.name || layer.name.startsWith('.')) continue
      const uv = new Float32Array(cornerCount * 2)
      for (let i = 0; i < cornerCount; i++) {
        const value = this.dataRef(layer.address, i, 'vec2f', ref.block)
        uv[i * 2] = this.number(value, 'x'); uv[i * 2 + 1] = this.number(value, 'y')
      }
      uvLayers.set(layer.name, uv)
    }
    return { name: this.string(ref, 'id.name').slice(2), positions, faceOffsets, cornerVertices, edgeVertices, cornerEdges, uvLayers, materialIndices, sharpFaces }
  }

  /** Blender 5 separates the name, storage descriptor and data blocks. Single
   * storage retains a single value and expands only when a caller requests one. */
  private modernAttributes(mesh: BlendStructRef): readonly ModernAttribute[] {
    // AttributeStorage was added after the CustomData layouts used by older
    // Blender 4.x files; absence selects the legacy adapter below.
    const rawCount = this.dna.readField(mesh, 'attribute_storage.dna_attributes_num')
    if (rawCount === undefined) return []
    const count = this.count(mesh, 'attribute_storage.dna_attributes_num')
    if (!count) return []
    if (count > 10_000) throw new RangeError('Too many Blender attributes.')
    const address = this.pointer(mesh, 'attribute_storage.dna_attributes')
    if (!address) throw new Error('Missing Blender attribute table.')
    const table = this.file.resolve(address, mesh.block)
    if (!table || this.dna.structs[table.block.sdnaIndex]?.name !== 'Attribute') throw new Error('Invalid Blender attribute table.')
    const result: ModernAttribute[] = []
    for (let i = 0; i < count; i++) {
      const attribute = this.dataRef(address, i, 'Attribute', mesh.block)
      const namePointer = this.pointer(attribute, 'name'), nameTarget = this.file.resolve(namePointer, table.block)
      if (!nameTarget) throw new Error('Missing Blender attribute name.')
      const name = this.file.binary.cString(nameTarget.block.payloadOffset + nameTarget.relativeOffset, nameTarget.block.size - nameTarget.relativeOffset)
      const storageType = this.number(attribute, 'storage_type')
      const single = storageType === 1
      if (storageType !== 0 && !single) throw new Error(`Unsupported Blender storage type ${storageType} for ${name}.`)
      const dataPointer = this.pointer(attribute, 'data')
      const storage = this.dataRef(dataPointer, 0, single ? 'AttributeSingle' : 'AttributeArray', table.block)
      const size = single ? BigInt(1) : this.dna.readField(storage, 'size')
      if (typeof size !== 'bigint' || size < BigInt(0) || size > BigInt(100_000_000)) throw new RangeError('Invalid Blender attribute array size.')
      const raw = this.file.resolve(this.pointer(storage, 'data'), storage.block)
      if (!raw && size) throw new Error(`Missing Blender attribute data for ${name}.`)
      result.push({ name, domain: this.number(attribute, 'domain'), type: this.number(attribute, 'data_type'), single,
        offset: raw ? raw.block.payloadOffset + raw.relativeOffset : 0,
        byteLength: raw ? raw.block.size - raw.relativeOffset : 0, size: Number(size) })
    }
    return result
  }

  private rawFloats(attribute: ModernAttribute, index: number, width: number, expectedCount: number): number[] {
    const offset = this.attributeOffset(attribute, index, width * 4, expectedCount)
    const values = Array.from({ length: width }, (_, component) => this.file.binary.f32(offset + component * 4))
    if (values.some(value => !Number.isFinite(value))) throw new Error(`Invalid numeric Blender attribute ${attribute.name}.`)
    return values
  }
  private rawInt(attribute: ModernAttribute, index: number, expectedCount: number): number {
    return this.file.binary.i32(this.attributeOffset(attribute, index, 4, expectedCount))
  }
  private attributeOffset(attribute: ModernAttribute, index: number, stride: number, expectedCount: number): number {
    const item = attribute.single ? 0 : index
    if ((!attribute.single && attribute.size !== expectedCount) || (item + 1) * stride > attribute.byteLength) {
      throw new RangeError(`Invalid Blender attribute length for ${attribute.name}.`)
    }
    return attribute.offset + item * stride
  }

  private layers(ref: BlendStructRef, domain: string): readonly { name: string; address: bigint; structName: string }[] {
    const count = this.count(ref, `${domain}.totlayer`), address = this.pointer(ref, `${domain}.layers`)
    if (!count) return []
    if (count > 10000 || !address) throw new Error('Invalid mesh CustomData layers.')
    const result = []
    for (let i = 0; i < count; i++) {
      const layer = this.dataRef(address, i, 'CustomDataLayer', ref.block)
      const data = this.pointer(layer, 'data'), target = this.file.resolve(data, layer.block)
      result.push({ name: this.string(layer, 'name'), address: data, structName: target ? this.dna.structs[target.block.sdnaIndex]?.name ?? '' : '' })
    }
    return result
  }
  private layer(ref: BlendStructRef, domain: string, name: string): bigint {
    return this.layers(ref, domain).find(item => item.name === name)?.address ?? BigInt(0)
  }
  private dataRef(address: bigint, index: number, expected: string, owner?: BlendBlock): BlendStructRef {
    const target = this.file.resolve(address, owner)
    if (!target) throw new Error(`Missing BLEND pointer for ${expected}.`)
    const struct = this.dna.structs[target.block.sdnaIndex]
    if (struct?.name !== expected) throw new Error(`Expected ${expected}, found ${struct?.name ?? 'unknown'}.`)
    if (target.relativeOffset + (index + 1) * struct.byteLength > target.block.size) throw new RangeError(`${expected} array exceeds block.`)
    return { block: target.block, struct, offset: target.relativeOffset + index * struct.byteLength }
  }
  private count(ref: BlendStructRef, path: string): number {
    const value = this.number(ref, path)
    if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(`Invalid BLEND count ${path}.`)
    return value
  }
  private number(ref: BlendStructRef, path: string): number {
    const value = this.dna.readField(ref, path)
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`Missing numeric BLEND field ${path}.`)
    return value
  }
  private numbers(ref: BlendStructRef, path: string): number[] {
    const value = this.dna.readField(ref, path)
    if (!Array.isArray(value) || value.some(item => typeof item !== 'number' || !Number.isFinite(item))) throw new Error(`Missing BLEND vector ${path}.`)
    return value as number[]
  }
  private string(ref: BlendStructRef, path: string): string {
    const value = this.dna.readField(ref, path)
    if (typeof value !== 'string') throw new Error(`Missing BLEND string ${path}.`)
    return value
  }
  private pointer(ref: BlendStructRef, path: string): bigint {
    const value = this.dna.readField(ref, path)
    return typeof value === 'bigint' ? value : BigInt(0)
  }
}
