'use client'

import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import { makeApplyPhysicsRopeBakeCmd, makeClearPhysicsRopeBakeCmd } from '@/lib/editor/physics/ropeCommands'
import { compilePhysicsRopeBake, isPhysicsRopeBakeCurrent, preparePhysicsRopeBake } from '@/lib/simulation/rope/PhysicsRopeBake'
import { usePhysicsDeformationBake } from '../usePhysicsDeformationBake'

const profile = {
  name: 'Rope',
  compile: compilePhysicsRopeBake,
  isCurrent: isPhysicsRopeBakeCurrent,
  prepare: preparePhysicsRopeBake,
  apply: makeApplyPhysicsRopeBakeCmd,
  clear: makeClearPhysicsRopeBakeCmd,
}

/** Bind Rope-specific preparation and editor actions to the shared job. */
export function usePhysicsRopeBake(editor: EditorStateReturn) {
  const controller = usePhysicsDeformationBake(editor, profile)
  return { ...controller, ropeId: controller.targetId }
}

export type PhysicsRopeBakeController = ReturnType<typeof usePhysicsRopeBake>
