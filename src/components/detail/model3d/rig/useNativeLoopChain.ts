'use client'

import { useEffect, useMemo, useState } from 'react'
import type { ChronoScene } from '@/lib/types'
import { closedEdgeLoops, type ClosedEdgeLoop } from '@/lib/model3d/modeling/poly/closedEdgeLoops'
import { primitiveMeshSnapshot } from '@/lib/model3d/modeling/poly/meshSnapshot'
import { topologyFingerprint } from '@/lib/model3d/modeling/stack/contracts'
import type { PrimitiveObject } from '@/lib/model3d/modeling/poly/primitiveSource'
import { NATIVE_LOOP_JOINTS, nativeLoopChain, type NativeChainIds, type NativeChainLoops, type NativeLoopJoint } from '@/lib/model3d/modeling/organic/nativeLoopChain'
import type { NativeSkinSource } from '@/lib/model3d/modeling/organic/nativeSkinSource'

interface ChainDraft {
  readonly basis: ChronoScene
  readonly objectId: string
  readonly boneIds: NativeChainIds
  readonly loops: NativeChainLoops
  readonly joint?: NativeLoopJoint
  readonly issue?: string
}

/** Manage viewport-local cross-section selection for one committed source.
 * Each candidate is derived from rest topology, including when the object is
 * posed. Reset on ownership/history changes. Confirmation submits the same
 * source used for the rendered draft and the caller owns the single command. */
export function useNativeLoopChain(object: PrimitiveObject | undefined, basis: ChronoScene, skin: NativeSkinSource | undefined,
  enabled: boolean, blocked: boolean, onCommit: (source: NativeSkinSource, rootId: string) => boolean) {
  const [pending, setPending] = useState<ChainDraft>()
  const draft = enabled && pending?.basis === basis && pending.objectId === object?.id ? pending : undefined
  useEffect(() => { if (pending && !draft) setPending(undefined) }, [pending, draft])
  const geometry = object?.geometry
  const mesh = useMemo(() => geometry && primitiveMeshSnapshot(geometry), [geometry])
  const graph = useMemo(() => mesh && closedEdgeLoops(mesh), [mesh])
  const options = useMemo(() => Array.from(new Set(graph?.values())).sort((a, b) =>
    b.center.y - a.center.y || a.center.x - b.center.x || a.center.z - b.center.z), [graph])
  const choose = (loop?: ClosedEdgeLoop) => {
    if (!draft?.joint || blocked) return
    if (!loop) { setPending({ ...draft, issue: 'Pick an edge on a supported closed loop.' }); return }
    if (NATIVE_LOOP_JOINTS.some(joint => joint !== draft.joint && draft.loops[joint]?.vertexIds.some(id => loop.vertexIds.includes(id)))) {
      setPending({ ...draft, issue: 'Choose a loop that does not share vertices with the other joints.' }); return
    }
    const loops = { ...draft.loops, [draft.joint]: loop }
    setPending({ ...draft, loops, joint: NATIVE_LOOP_JOINTS.find(joint => !loops[joint]), issue: undefined })
  }
  const preview = useMemo(() => {
    if (!mesh || !draft || NATIVE_LOOP_JOINTS.some(joint => !draft.loops[joint])) return undefined
    try { return { source: nativeLoopChain(mesh, draft.loops, draft.boneIds, skin) } }
    catch (error) { return { issue: error instanceof Error ? error.message : String(error) } }
  }, [mesh, draft, skin])
  const unavailable = !enabled ? undefined : (skin?.bones.length ?? 0) > 30 ? 'The Skin needs two free bone slots.'
    : options.length < 3 ? 'The mesh needs at least three closed cross-section loops.' : undefined
  return {
    options, draft, preview, unavailable, blocked,
    editSelection: draft && mesh && {
      objectId: draft.objectId, sourceFingerprint: topologyFingerprint(mesh), mode: 'edge' as const,
      ids: NATIVE_LOOP_JOINTS.flatMap(joint => draft.loops[joint]?.edgeIds ?? []),
    },
    start: () => {
      if (!enabled || blocked || unavailable || !object) return
      const makeId = () => `bone_${crypto.randomUUID().replaceAll('-', '')}`
      setPending({ basis, objectId: object.id, boneIds: [makeId(), makeId()], loops: {}, joint: 'Shoulder' })
    },
    cancel: () => setPending(undefined),
    activate: (joint: NativeLoopJoint) => { if (draft) setPending({ ...draft, joint, issue: undefined }) },
    choose,
    pick: (ids: readonly string[]) => { if (ids.length === 1) choose(graph?.get(ids[0])) },
    commit: () => {
      if (draft && preview?.source && !blocked && onCommit(preview.source, draft.boneIds[0])) setPending(undefined)
    },
  }
}
