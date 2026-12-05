'use client'

import { useEffect, useMemo, useState } from 'react'
import { Matrix4, Vector3 } from 'three'
import type { ChronoScene } from '@/lib/types'
import type { ModelVector } from '@/lib/model3d/content/types'
import type { ModelSelection } from '@/lib/model3d/inspection/types'
import type { Model3DData } from '@/lib/model3d/types'
import { constructionPoint, constructionRay, type ConstructionPlane } from '@/lib/model3d/modeling/creation/constructionGeometry'
import { modelPlacementMatrix, modelScenePlacementMatrix } from '@/lib/model3d/modeling/object-tools/modelPlacementMatrix'
import { PRIMITIVE_SELECTION_INSTANCE, type PrimitiveObject } from '@/lib/model3d/modeling/poly/primitiveSource'
import { captureNativeBind } from '@/lib/model3d/modeling/organic/nativeSkinBinding'
import { nativeSkinRecord } from '@/lib/model3d/modeling/organic/nativeRigState'
import { removeNativeSkinBoneBranch } from '@/lib/model3d/modeling/organic/removeNativeSkinBoneBranch'
import { nativeSkinInputMesh, withNativeSkin } from '@/lib/model3d/modeling/organic/nativeSkinCommands'
import type { NativeBone, NativeSkinSource } from '@/lib/model3d/modeling/organic/nativeSkinSource'
import { extendNativeSkeleton, moveNativeSkeletonJoint, nativeBoneBranch, nativeBonePoseTranslation, nativeSkeletonSegments } from '@/lib/model3d/rig/nativeSkeletonAuthoring'
import { bindModelRigSkeleton, removeModelRigSkeleton, withModelRigSkeleton, type ModelRigSkeleton } from '@/lib/model3d/rig/modelRigSkeletons'
import type { ModelBoneHandle, ModelBoneViewportControls } from './ModelBoneAuthoringOverlay'

type BindWeights = 'distance' | 'bone' | 'empty'
type Apply = (basis: ChronoScene, label: string, edit: (data: Model3DData) => Model3DData) => boolean
type JointRef = { boneId: string; part: 'head' | 'tail' }
type BoneEditMode = 'rest' | 'pose'

interface BoneMoveSample {
  basis: ChronoScene
  owner: string
  mode: BoneEditMode
  bones: readonly NativeBone[]
}

interface ImportedPoseTarget {
  readonly scope: string
  readonly source: NativeSkinSource
  readonly meshToWorld: readonly number[]
  commit(basis: ChronoScene, source: NativeSkinSource): boolean
}

interface Drawing {
  basis: ChronoScene
  points: readonly ModelVector[]
  parent?: string
  frame?: { plane: ConstructionPlane; offset: number }
  rig?: ModelRigSkeleton
  object?: PrimitiveObject
}

/** Owns the Rig pane's temporary draw, link target and rest/pose movement.
 * The edit adapter commits to the private detail history. No preview position
 * becomes portable until its owner explicitly applies the command. */
export function useModelBoneAuthoring({ basis, source, nativeObject, selectedBone, onNativeBone,
    mode, blocked, detachedDefault, importedPoseTarget, onBound, apply }: {
  basis: ChronoScene; source: Model3DData; nativeObject?: PrimitiveObject; selectedBone?: string
  onNativeBone(id: string): void; mode?: BoneEditMode; blocked: boolean; detachedDefault: boolean
  importedPoseTarget?: ImportedPoseTarget
  onBound(target: ModelSelection): void; apply: Apply
}) {
  const [rigId, setRigId] = useState<string>()
  const [joint, setJoint] = useState<JointRef>()
  const [drawing, setDrawing] = useState<Drawing>()
  const [link, setLink] = useState<ChronoScene>()
  const [pendingBind, setPendingBind] = useState<{ basis: ChronoScene; object: PrimitiveObject; bones: readonly NativeBone[] }>()
  const [move, setMove] = useState(false)
  const [moveBranch, setMoveBranch] = useState(false)
  const [moved, setMoved] = useState<BoneMoveSample>()
  const [plane, setPlane] = useState<ConstructionPlane | 'view'>('view')
  const [offset, setOffset] = useState(0)
  const [weights, setWeights] = useState<BindWeights>('distance')
  const [issue, setIssue] = useState('')
  const rigs = source.rigSkeletons?.skeletons ?? []
  const storedSkin = nativeSkinRecord(nativeObject)?.settings.source
  const linkedMeshId = storedSkin ? nativeObject?.id : undefined
  const imported = mode === 'pose' ? importedPoseTarget : undefined
  const rig = mode === 'rest' || mode === 'pose' && !nativeObject && !imported
    ? rigs.find(item => item.id === rigId) ?? (!storedSkin && detachedDefault ? rigs.at(-1) : undefined) : undefined
  const object = rig ? undefined : nativeObject && storedSkin ? nativeObject : undefined
  const skin = object ? storedSkin : imported?.source
  const owner = object ? `mesh:${object.id}` : imported ? `import:${imported.scope}` : rig ? `rig:${rig.id}` : undefined
  const moveSample = moved?.basis === basis && moved?.mode === mode && moved?.owner === owner ? moved : undefined
  const restPending = mode === 'rest' && pendingBind?.basis === basis && pendingBind.object.id === object?.id ? pendingBind : undefined
  const bones = mode ? moveSample?.bones ?? restPending?.bones ?? rig?.bones ?? skin?.bones ?? [] : []
  const activeBone = object || imported ? selectedBone : joint?.boneId
  const refs = {
    boneId: bones.find(bone => bone.id === activeBone)?.id ?? bones[0]?.id,
    part: mode === 'rest' && joint && joint.boneId === activeBone ? joint.part : 'head' as const,
  }
  const draft = mode === 'rest' && drawing?.basis === basis ? drawing : undefined
  const picking = mode === 'rest' && link === basis && !!rig

  const sceneMatrix = useMemo(() => modelScenePlacementMatrix(source), [source])
  const meshToWorld = imported?.meshToWorld
  const worldMatrix = useMemo(() => meshToWorld ? new Matrix4().fromArray(meshToWorld)
    : object ? sceneMatrix.clone().multiply(modelPlacementMatrix(object)) : sceneMatrix, [meshToWorld, object, sceneMatrix])
  const localMatrix = useMemo(() => {
    const determinant = worldMatrix.determinant()
    return Number.isFinite(determinant) && determinant !== 0 ? worldMatrix.clone().invert() : undefined
  }, [worldMatrix])
  const toWorld = (point: ModelVector) => new Vector3(point.x, point.y, point.z).applyMatrix4(worldMatrix)
  // Selecting a different bound mesh hands authoring back to that mesh. The
  // user can switch to an unbound skeleton again through the Inspector.
  useEffect(() => {
    if (linkedMeshId) { setRigId(undefined); setJoint(undefined) }
  }, [linkedMeshId])
  useEffect(() => {
    if (!draft && drawing) setDrawing(undefined)
    if (!picking && link) setLink(undefined)
    if (!moveSample && moved) setMoved(undefined)
    if (!restPending && pendingBind) setPendingBind(undefined)
  }, [draft, drawing, picking, link, moveSample, moved, restPending, pendingBind])
  useEffect(() => { setIssue(''); setMove(false) }, [mode, owner])

  const run = (edit: () => void) => {
    try { edit(); setIssue('') }
    catch (failure) { setIssue(failure instanceof Error ? failure.message : String(failure)) }
  }
  const store = (expected: ChronoScene, next: readonly NativeBone[], label: string, targetRig?: ModelRigSkeleton, targetObject?: PrimitiveObject) => {
    const id = targetRig?.id ?? `rig_${crypto.randomUUID().replaceAll('-', '')}`
    const name = targetRig?.name ?? `Skeleton ${rigs.length + 1}`
    const ok = apply(expected, label, current => {
      if (!targetObject) return withModelRigSkeleton(current, { id, name, bones: next })
      const live = current.modeling?.objects.find(entry => entry.id === targetObject.id)
      const bind = nativeSkinRecord(live)?.settings.source
      if (!live || !bind) throw new Error('The rig binding changed.')
      return withNativeSkin(current, live.id, captureNativeBind(nativeSkinInputMesh(live), { ...bind, bones: next }))
    })
    if (ok && !targetObject) setRigId(id)
    return ok
  }
  const cancel = () => { setDrawing(undefined); setLink(undefined); setPendingBind(undefined); setMoved(undefined); setIssue('') }
  const start = (branch: boolean) => {
    if (mode !== 'rest' || blocked || draft || picking || restPending) return
    setMove(false)
    setIssue('')
    setDrawing({ basis, points: [], parent: branch ? refs.boneId : undefined, rig: branch ? rig : undefined, object: branch ? object : undefined })
  }
  const finish = () => {
    if (!draft || blocked) return
    run(() => {
      const current = draft.rig?.bones ?? nativeSkinRecord(draft.object)?.settings.source.bones ?? []
      const next = extendNativeSkeleton(current, draft.points, draft.parent)
      if (!store(draft.basis, next, 'Draw Bone Chain', draft.rig, draft.object)) return
      setJoint({ boneId: next.at(-1)!.id, part: 'tail' })
      if (draft.object) onNativeBone(next.at(-1)!.id)
      setDrawing(undefined)
    })
  }
  const select = (id: string) => {
    const split = id.lastIndexOf(':')
    const boneId = id.slice(0, split), part = id.slice(split + 1) === 'tail' ? 'tail' : 'head'
    setJoint({ boneId, part })
    if (object || imported) onNativeBone(boneId)
  }

  const segments = nativeSkeletonSegments(bones, mode === 'pose')
  const connectedTails = new Set(segments.filter(item => item.connectedToParent).map(item => item.parentId))
  const handles: ModelBoneHandle[] = segments.flatMap(({ boneId, parentId, connectedToParent, head, tail }) => {
    const name = bones.find(bone => bone.id === boneId)?.name ?? 'Bone'
    const headHandle: ModelBoneHandle = { id: `${boneId}:head`, boneId, name, point: toWorld(head), kind: parentId ? 'joint' : 'root' }
    const tailHandle: ModelBoneHandle = { id: `${boneId}:tail`, boneId, name, point: toWorld(tail), kind: connectedTails.has(boneId) ? 'joint' : 'tip' }
    if (mode === 'pose') return [headHandle]
    return connectedToParent ? [tailHandle] : [headHandle, tailHandle]
  })
  const sharedParent = mode === 'rest' && refs.part === 'head' && segments.find(item => item.boneId === refs.boneId && item.connectedToParent)?.parentId
  const draftWorld = draft?.object ? worldMatrix : sceneMatrix
  const trail = draft?.points.map(point => new Vector3(point.x, point.y, point.z).applyMatrix4(draftWorld)) ?? []
  if (draft?.parent) {
    const parent = segments.find(item => item.boneId === draft.parent)
    if (parent) trail.unshift(toWorld(parent.tail))
  }
  const viewport: ModelBoneViewportControls | undefined = mode && (draft || rig || object || imported) ? {
    handles, segments: segments.map(item => ({ id: item.boneId, head: toWorld(item.head), tail: toWorld(item.tail) })),
    activeId: sharedParent ? `${sharedParent}:tail` : refs.boneId ? `${refs.boneId}:${refs.part}` : undefined,
    scope: JSON.stringify([mode, owner]),
    drawing: !!draft, editingRest: !!restPending, linking: picking, move, blocked: blocked || !!restPending || !localMatrix, trail, select,
    setMove: (enabled = true) => setMove(enabled), finish, cancel,
    place(x, y, camera, width, height, near, far) {
      if (!draft || blocked) return
      run(() => {
        const view = { camera, width, height, near, far, data: source }
        const direction = constructionRay(view, width / 2, height / 2).direction
        const { x: nx, y: ny, z: nz } = direction
        const facing = Math.abs(nz) >= Math.max(Math.abs(nx), Math.abs(ny)) ? 'xy'
          : Math.abs(ny) >= Math.abs(nx) ? 'xz' : 'yz'
        const frame = draft.frame ?? { plane: plane === 'view' ? facing : plane, offset }
        const point = constructionPoint(view, frame.plane, x, y, frame.offset)
        if (!point) throw new Error('The pointer misses the working plane. Choose a view that faces the plane.')
        if (draft.object) {
          const local = new Vector3(point.x, point.y, point.z).applyMatrix4(modelPlacementMatrix(draft.object).invert())
          setDrawing({ ...draft, frame, points: [...draft.points, local] })
        } else setDrawing({ ...draft, frame, points: [...draft.points, point] })
      })
    },
    linkTarget(target) {
      if (!picking || blocked || !rig) return
      run(() => {
        if (target.instanceId !== PRIMITIVE_SELECTION_INSTANCE) throw new Error('Choose an editable native mesh to bind this skeleton.')
        if (!apply(basis, 'Bind Skeleton to Mesh', current => bindModelRigSkeleton(current, rig.id, target.nodeId, weights, refs.boneId))) return
        if (refs.boneId) onNativeBone(refs.boneId)
        setLink(undefined)
        setRigId(undefined)
        onBound(target)
      })
    },
    beginMove(id) {
      if (!owner || !localMatrix || blocked || draft || picking || restPending) return
      const target = handles.find(handle => handle.id === id)
      if (!target) return
      const part = id.endsWith(':tail') ? 'tail' : 'head'
      const toPose = mode === 'pose' ? nativeBonePoseTranslation(bones, target.boneId) : undefined
      const candidate = (point: ModelVector) => {
        const local = new Vector3(point.x, point.y, point.z).applyMatrix4(localMatrix)
        return toPose ? bones.map(bone => bone.id === target.boneId
          ? { ...bone, poseDelta: { ...bone.poseDelta, position: toPose(local) } } : bone)
          : moveNativeSkeletonJoint(bones, target.boneId, part, local, moveBranch)
      }
      return {
        show: point => run(() => setMoved({ basis, owner, mode, bones: candidate(point) })),
        finish: point => {
          setMoved(undefined)
          if (Math.hypot(point.x - target.point.x, point.y - target.point.y, point.z - target.point.z) < 1e-8) return
          run(() => {
            const next = candidate(point)
            if (imported) imported.commit(basis, { ...imported.source, bones: next })
            else if (object && skin && mode === 'pose') apply(basis, 'Move Posed Joint', current =>
              withNativeSkin(current, object.id, { ...skin, bones: next }))
            else if (object) setPendingBind({ basis, object, bones: next })
            else store(basis, next, mode === 'pose' ? 'Move Posed Joint' : 'Move Rest Joint', rig)
          })
        },
        cancel: () => setMoved(undefined),
      }
    },
  } : undefined
  const appendPoint = (point: ModelVector) => {
    if (!draft || blocked || !Object.values(point).every(Number.isFinite)) return
    const placed = draft.object
      ? new Vector3(point.x, point.y, point.z).applyMatrix4(modelPlacementMatrix(draft.object).invert()) : point
    setDrawing({ ...draft, points: [...draft.points, placed] })
  }
  const updateBind = () => {
    if (!restPending || blocked) return
    run(() => {
      if (store(restPending.basis, restPending.bones, 'Update Bind', undefined, restPending.object)) setPendingBind(undefined)
    })
  }
  const deleteBone = (boneId: string) => {
    if (blocked || draft || picking || restPending || moveSample) return
    run(() => {
      const baseline = rig?.bones ?? skin?.bones ?? []
      const removed = nativeBoneBranch(baseline, boneId)
      if (!removed.size) return
      apply(basis, 'Delete Bone', current => {
        if (object && skin) return withNativeSkin(current, object.id, removeNativeSkinBoneBranch(skin, boneId))
        if (!rig) return current
        const remaining = baseline.filter(bone => !removed.has(bone.id))
        return remaining.length ? withModelRigSkeleton(current, { ...rig, bones: remaining }) : removeModelRigSkeleton(current, rig.id)
      })
    })
  }
  const poseSource = useMemo(() => mode === 'pose' && skin && moveSample
    ? { ...skin, bones: moveSample.bones } : undefined, [mode, skin, moveSample])
  return { viewport, rig, object, rigs, rigId: rig?.id, setRigId, canSelectLinkedMesh: !!linkedMeshId, activeBoneId: refs.boneId, select, start, finish, cancel, draft, picking,
    restPending, updateBind, appendPoint, moveBranch, setMoveBranch, poseSource, deleteBone,
    issue, plane, setPlane, offset, setOffset, weights, setWeights,
    beginLink: () => { if (rig && !draft && !blocked) { setIssue(''); setLink(basis) } } }
}
