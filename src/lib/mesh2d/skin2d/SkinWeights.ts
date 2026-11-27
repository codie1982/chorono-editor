import type { MeshSkin2D, MeshSkinVertex2D } from './types'

/** Validate portable shape independently of current topology/references, so a
 * stale binding can still be saved, diagnosed and rebound. Never coerces data. */
export function assertMeshSkin2D(skin: MeshSkin2D): void {
  if (!skin || skin.schemaVersion !== 1 || typeof skin.topologyHash !== 'string' || typeof skin.restIdentity !== 'string'
    || !Array.isArray(skin.bones) || !skin.bones.length || skin.bones.length > 256
    || !Array.isArray(skin.vertices) || skin.vertices.length > 100000 || !Array.isArray(skin.lockedBoneIds)) throw new Error('Invalid Mesh2D skin binding.')
  assertSkinUnit(skin.envelope)
  const bones = new Set<string>()
  for (const bone of skin.bones) {
    if (!bone || typeof bone.layerId !== 'string' || !bone.layerId || bones.has(bone.layerId)
      || !Array.isArray(bone.inverseBind) || bone.inverseBind.length !== 6 || !bone.inverseBind.every(Number.isFinite)
      || Math.abs(bone.inverseBind[0] * bone.inverseBind[3] - bone.inverseBind[1] * bone.inverseBind[2]) < 1e-9
      || !bone.origin || !Number.isFinite(bone.origin.x) || !Number.isFinite(bone.origin.y)
      || !bone.tip || !Number.isFinite(bone.tip.x) || !Number.isFinite(bone.tip.y)) throw new Error('Invalid or duplicate skin bone.')
    bones.add(bone.layerId)
  }
  if (new Set(skin.lockedBoneIds).size !== skin.lockedBoneIds.length || skin.lockedBoneIds.some(id => !bones.has(id))) throw new Error('Invalid locked skin bone.')
  const vertices = new Set<string>()
  for (const vertex of skin.vertices) {
    if (!vertex || typeof vertex.vertexId !== 'string' || !vertex.vertexId || vertices.has(vertex.vertexId)
      || !Array.isArray(vertex.influences) || vertex.influences.length > 4) throw new Error('Invalid or duplicate skin vertex.')
    vertices.add(vertex.vertexId); assertSkinUnit(vertex.envelope)
    const used = new Set<string>()
    let total = 0
    for (const influence of vertex.influences) {
      if (!influence || !bones.has(influence.boneId) || used.has(influence.boneId)) throw new Error('Invalid skin influence.')
      assertSkinUnit(influence.weight); used.add(influence.boneId); total += influence.weight
    }
    if (vertex.influences.length && Math.abs(total - 1) > 1e-6) throw new Error('Skin weights must total 1; normalize explicitly.')
  }
}

/** Require a dimensionless finite value in [0,1]. */
export function assertSkinUnit(value: unknown): asserts value is number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) throw new Error('Skin weight/envelope must be in 0..1.')
}

/** Change one relative weight while retaining locked influences exactly.
 * Unlocked remaining weights keep their proportions; zero explicitly clears an
 * otherwise single-bone vertex. Never drops a fifth influence implicitly. */
export function setSkinWeight(vertex: MeshSkinVertex2D, boneId: string, weight: number, locked: ReadonlySet<string>): MeshSkinVertex2D {
  assertSkinUnit(weight)
  if (locked.has(boneId)) throw new Error('Unlock the selected skin bone before editing.')
  const others = vertex.influences.filter(item => item.boneId !== boneId)
  const fixed = others.filter(item => locked.has(item.boneId))
  const fixedTotal = fixed.reduce((sum, item) => sum + item.weight, 0)
  if (weight + fixedTotal > 1 + 1e-9) throw new Error('Locked weights leave insufficient influence.')
  const free = others.filter(item => !locked.has(item.boneId))
  const freeTotal = free.reduce((sum, item) => sum + item.weight, 0)
  const remainder = Math.max(0, 1 - fixedTotal - weight)
  if (!freeTotal && remainder > 1e-9 && fixedTotal > 0) throw new Error('No unlocked influence can receive the remaining weight.')
  const influences = [...fixed.filter(item => item.weight > 0), ...free.filter(item => item.weight > 0 && remainder > 0).map(item => ({ ...item, weight: item.weight / freeTotal * remainder })),
    ...(weight > 0 ? [{ boneId, weight: !freeTotal && !fixedTotal ? 1 : weight }] : [])]
  if (influences.length > 4) throw new Error('A vertex supports at most four influences; remove one first.')
  return { ...vertex, influences }
}

/** Blend whole neighbor influence vectors from a Jacobi snapshot. This can
 * introduce a neighbor's bone into a formerly 100%-single-bone vertex. Locked
 * weights stay exact; free weights normalize into the remaining mass. More
 * than four positive influences refuses instead of silently pruning a bone. */
export function smoothSkinVertex(vertex: MeshSkinVertex2D, neighbors: readonly MeshSkinVertex2D[], strength: number, locked: ReadonlySet<string>): MeshSkinVertex2D {
  if (!neighbors.length || !strength) return vertex
  const values = new Map<string, number>()
  const fixed = vertex.influences.filter(w => locked.has(w.boneId) && w.weight > 0)
  const remaining = Math.max(0, 1 - fixed.reduce((sum, w) => sum + w.weight, 0))
  for (const w of vertex.influences) if (!locked.has(w.boneId)) values.set(w.boneId, w.weight * (1 - strength))
  for (const neighbor of neighbors) for (const w of neighbor.influences) if (!locked.has(w.boneId)) {
    values.set(w.boneId, (values.get(w.boneId) ?? 0) + w.weight * strength / neighbors.length)
  }
  const total = Array.from(values.values()).reduce((sum, w) => sum + w, 0)
  const free = remaining && total ? Array.from(values, ([boneId, w]) => ({ boneId, weight: w / total * remaining })).filter(w => w.weight > 0) : []
  const influences = [...fixed, ...free]
  if (influences.length > 4) throw new Error('Smoothing would add a fifth bone influence. Restrict the region or bone set first.')
  return { ...vertex, influences }
}
