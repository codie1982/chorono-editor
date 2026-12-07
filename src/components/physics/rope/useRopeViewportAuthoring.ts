'use client'

import { useCallback } from 'react'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import type { HelperPlacementRequest } from '@/components/canvas/guides/useViewportHelpers'
import { makeCreatePhysicsRopeCmd, makeRemovePhysicsRopeCmd, makeUpdatePhysicsRopeCmd } from '@/lib/editor/physics/ropeCommands'
import { resolveLayerWorldMatrix } from '@/lib/geometry/resolveLayerWorldMatrix'
import type { PhysicsRopeAuthoring } from '@/lib/types/physics'
import type { RopeEndpoint } from './PhysicsRopeFields'

/** Reuse the viewport's native point and line tools without creating a
 * measurement helper. Each completed placement issues one Rope command. */
export function useRopeViewportAuthoring(editor: EditorStateReturn, armPlacement: (
  kind: HelperPlacementRequest['kind'], options: Omit<HelperPlacementRequest, 'kind' | 'document'>,
) => void, selectLayer: (layerId: string) => void, timeMs: number) {
  const { getCommittedScene, dispatchCommand, isTransactionActive } = editor
  const add = useCallback((ownerWindow: Window | null) => {
    const worldId = getCommittedScene().physics?.world?.id
    if (!worldId) throw new Error('Create a Physics Scene before adding a Rope.')
    armPlacement('guideLine', {
      ownerWindow, instructions: 'Drag the Rope or click its start and end.',
      canPlace: () => getCommittedScene().physics?.world?.id === worldId,
      onCapture: ([start, end]) => {
        const ids = { ropeId: `rope_${crypto.randomUUID()}`, layerId: `rope_layer_${crypto.randomUUID()}` }
        dispatchCommand(makeCreatePhysicsRopeCmd(start, end, ids))
        selectLayer(ids.layerId)
      },
    })
  }, [armPlacement, dispatchCommand, getCommittedScene, selectLayer])
  const pickEndpoint = useCallback((ropeId: string, endpoint: RopeEndpoint, ownerWindow: Window | null) => {
    const worldId = getCommittedScene().physics?.world?.id
    armPlacement('point', {
      ownerWindow, instructions: endpoint === 'start' ? 'Click the Rope start position.' : 'Click the Rope end position.',
      canPlace: () => {
        const world = getCommittedScene().physics?.world
        return !!world && world.id === worldId && !!world.ropes?.some(rope => rope.id === ropeId)
      },
      onCapture: ([point]) => {
        const scene = getCommittedScene()
        const rope = scene.physics?.world?.ropes?.find(item => item.id === ropeId)
        const layer = scene.layers.find(item => item.id === rope?.layerId)
        if (!rope || !layer) throw new Error('The Rope source changed before placement.')
        const local = resolveLayerWorldMatrix(layer, scene, timeMs).invert().applyToPoint(point)
        dispatchCommand(makeUpdatePhysicsRopeCmd(endpoint === 'start'
          ? { ...rope, restStartPx: local } : { ...rope, restEndPx: local }))
      },
    })
  }, [armPlacement, dispatchCommand, getCommittedScene, timeMs])
  const update = useCallback((rope: PhysicsRopeAuthoring) => {
    if (isTransactionActive()) throw new Error('Finish the current viewport interaction before editing Rope.')
    dispatchCommand(makeUpdatePhysicsRopeCmd(rope))
  }, [dispatchCommand, isTransactionActive])
  const remove = useCallback((ropeId: string) => {
    if (isTransactionActive()) throw new Error('Finish the current viewport interaction before removing Rope setup.')
    dispatchCommand(makeRemovePhysicsRopeCmd(ropeId))
  }, [dispatchCommand, isTransactionActive])
  return { add, pickEndpoint, update, remove }
}
