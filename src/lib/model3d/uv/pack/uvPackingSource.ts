import type { UvPoint } from '../modelUvChannels'
import { validUvResolution } from '../uvMetricSpace'
import { BASE_UV_TILE, validUvTile } from '../uvTiles'
import { validUvPackGroups, type UvPackGroup } from './uvPackGroups'

export interface UvIslandPackPolicy {
  readonly position?: true
  readonly rotation?: true
  readonly scale?: true
  readonly tile?: number
  readonly allowed?: readonly number[]
}

interface UvIslandPackRule {
  readonly faces: readonly string[]
  readonly policy: UvIslandPackPolicy
}

/** Optional portable data on an authored UV channel. Tile dimensions are
 * authored layout metadata. Rules persist on source face IDs across cuts. */
export interface UvPackingSource {
  readonly version: 1
  readonly tiles: Readonly<Record<string, UvPoint>>
  readonly rules: readonly UvIslandPackRule[]
  readonly groups?: readonly UvPackGroup[]
}

export type UvPackPolicyIndex = ReadonlyMap<string, UvIslandPackPolicy>
const EMPTY_PACKING: UvPackingSource = Object.freeze({ version: 1, tiles: Object.freeze({}), rules: Object.freeze([]) })

/** Validate optional portable pack records without consulting geometry. The
 * adapter separately checks every face ID against its source mesh revision. */
export function validUvPacking(packing: UvPackingSource | undefined): boolean {
  if (packing === undefined) return true
  if (!packing || packing.version !== 1 || !record(packing.tiles) || !Array.isArray(packing.rules)) return false
  if (!validUvPackGroups(packing.groups)) return false
  const tiles = Object.entries(packing.tiles), seen = new Set<string>()
  if (tiles.length > 128 || packing.rules.length > 8192) return false
  if (tiles.some(([id, size]) => String(Number(id)) !== id || !validUvTile(Number(id)) || !validUvResolution(size))) return false
  const configured = (id: number) => validUvTile(id) && (id === BASE_UV_TILE || Object.hasOwn(packing.tiles, id))
  for (const rule of packing.rules) {
    if (!rule || !Array.isArray(rule.faces) || !rule.faces.length || !record(rule.policy)) return false
    for (const face of rule.faces) {
      if (typeof face !== 'string' || !/^f(?:0|[1-9]\d{0,5})$/.test(face) || seen.has(face) || seen.size >= 8192) return false
      seen.add(face)
    }
    const { position, rotation, scale, tile, allowed } = rule.policy
    if ([position, rotation, scale].some(flag => flag !== undefined && flag !== true)) return false
    if (tile !== undefined && !configured(tile)) return false
    if (allowed !== undefined && (!Array.isArray(allowed) || !allowed.length || allowed.length > 128
      || new Set(allowed).size !== allowed.length || !allowed.every(configured) || tile !== undefined && !allowed.includes(tile))) return false
  }
  return true
}

/** The serialization validator accepts plain record shapes only. */
function record(value: unknown): value is object {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

/** Read stored mask-independent face references for mesh revision checks. */
export function uvPackingFaces(packing: UvPackingSource | undefined): readonly string[] {
  return [...(packing?.rules.flatMap(rule => rule.faces) ?? []), ...(packing?.groups?.flatMap(group => group.members.flatMap(member => member.faces)) ?? [])]
}

/** Replace the authored group list in one validated channel edit. */
export function setUvPackGroups(packing: UvPackingSource | undefined, groups: readonly UvPackGroup[]): UvPackingSource {
  const source = { ...(packing ?? EMPTY_PACKING), groups: groups.length ? groups : undefined }
  if (!validUvPacking(source)) throw new Error('Invalid UV pack groups. An island can belong to one group.')
  return source
}

/** Index rules once for traversing islands. Rules retained on faces of a
 * merged island can conflict and are resolved explicitly by the packer. */
export function uvPackPolicyIndex(packing: UvPackingSource | undefined): UvPackPolicyIndex {
  const index = new Map<string, UvIslandPackPolicy>()
  packing?.rules.forEach(({ faces, policy }) => faces.forEach(face => index.set(face, policy)))
  return index
}

/** Merge the constraints inherited by a current island. Hard requirements
 * combine, and the destination options intersect after a stitch. */
export function uvPackPolicyForFaces(index: UvPackPolicyIndex, faces: readonly string[]): UvIslandPackPolicy {
  const policies = new Set(faces.flatMap(face => index.get(face) ?? []))
  let position: true | undefined, rotation: true | undefined, scale: true | undefined, tile: number | undefined
  let allowed: number[] | undefined
  for (const policy of Array.from(policies)) {
    position ||= policy.position
    rotation ||= policy.rotation
    scale ||= policy.scale
    if (policy.tile !== undefined) {
      if (tile !== undefined && tile !== policy.tile) throw new Error('This UV island inherited conflicting tile locks. Clear its pack locks and assign a new tile.')
      tile = policy.tile
    }
    if (policy.allowed) {
      const next = policy.allowed
      allowed = allowed ? allowed.filter(id => next.includes(id)) : next.slice()
    }
  }
  if (allowed && (!allowed.length || tile !== undefined && !allowed.includes(tile)))
    throw new Error('This UV island inherited conflicting tile restrictions. Clear its pack locks and assign new tiles.')
  return { position, rotation, scale, tile, allowed }
}

/** Change just the current source faces' rules. Untouched portions of a
 * previously split island retain their existing policy. */
export function setUvPackPolicy(packing: UvPackingSource | undefined, faces: readonly string[], policy: UvIslandPackPolicy): UvPackingSource {
  const current = packing ?? EMPTY_PACKING, selected = new Set(faces)
  const rules = current.rules.map(rule => ({ ...rule, faces: rule.faces.filter(face => !selected.has(face)) })).filter(rule => rule.faces.length)
  if (Object.values(policy).some(value => value !== undefined)) rules.push({ faces: [...faces], policy })
  const source = { ...current, rules }
  if (!validUvPacking(source)) throw new Error('Invalid UV pack policy. A tile lock must be included in its allowed tiles.')
  return source
}

/** Author or update dimensions for one tile without modifying UV positions. */
export function setUvPackTile(packing: UvPackingSource | undefined, tile: number, resolution: UvPoint): UvPackingSource {
  const current = packing ?? EMPTY_PACKING
  if (!validUvTile(tile) || !validUvResolution(resolution)) throw new Error('Enter a valid UDIM tile and texture size.')
  const source = { ...current, tiles: { ...current.tiles, [tile]: resolution } }
  if (!validUvPacking(source)) throw new Error('A UV channel supports at most 128 configured tiles.')
  return source
}

/** Tile 1001 is implicit in old projects. Explicit dimensions override the
 * pack panel's shared UV resolution, which otherwise supplies tile 1001. */
export function uvPackTiles(packing: UvPackingSource | undefined, base: UvPoint): ReadonlyMap<number, UvPoint> {
  return new Map([[BASE_UV_TILE, base], ...Object.entries(packing?.tiles ?? {}).map(([id, size]): [number, UvPoint] => [Number(id), size])])
}
