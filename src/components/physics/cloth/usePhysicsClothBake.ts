'use client'

import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import { makeApplyPhysicsClothBakeCmd, makeClearPhysicsClothBakeCmd } from '@/lib/editor/physics/clothCommands'
import { compilePhysicsClothBake, isPhysicsClothBakeCurrent, preparePhysicsClothBake } from '@/lib/simulation/cloth/PhysicsClothBake'
import { usePhysicsDeformationBake } from '../usePhysicsDeformationBake'

const profile = {
  name: 'Cloth',
  compile: compilePhysicsClothBake,
  isCurrent: isPhysicsClothBakeCurrent,
  prepare: preparePhysicsClothBake,
  apply: makeApplyPhysicsClothBakeCmd,
  clear: makeClearPhysicsClothBakeCmd,
}

/** Bind Cloth-specific preparation and editor actions to the shared job. */
export function usePhysicsClothBake(editor: EditorStateReturn) {
  return usePhysicsDeformationBake(editor, profile)
}
