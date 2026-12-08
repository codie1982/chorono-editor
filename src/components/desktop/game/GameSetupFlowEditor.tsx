'use client'

import { useMemo } from 'react'
import { updateGameSetupFlow } from '@/lib/game/parameters/setupFlowAuthoring'
import type { GameSetupFlow } from '@/lib/game/parameters/setupFlow'
import type { EntityDefinition } from '@/lib/game/types'
import { GameObjectWorkshop } from './GameObjectWorkshop'
import type { GameCompositionOption, GameSourceEdit } from './gameAuthoring'

/** Edit the asset's private template through the existing Workshop controls. */
export function GameSetupFlowEditor({ flow, compositions, disabled, onEdit, onClose }: {
  flow: GameSetupFlow; compositions: readonly GameCompositionOption[]; disabled: boolean; onEdit: GameSourceEdit; onClose(): void
}) {
  const definition = useMemo<EntityDefinition>(() => ({
    id: flow.id, name: flow.name, revision: flow.revision, components: [],
    assembly: { version: 1, members: flow.members }, parameters: flow.parameters,
  }), [flow])
  return <GameObjectWorkshop key={flow.id} definition={definition} compositions={compositions} disabled={disabled} assetMode
    onApply={(draft, parameters) => {
      try {
        if (onEdit('Apply Setup Flow', source => {
          if (!source) throw new Error('The Game source is missing.')
          return updateGameSetupFlow(source, flow, draft.members, parameters ?? flow.parameters, () => crypto.randomUUID(),
            new Set(compositions.map(item => item.id)))
        }) === false) return 'The Setup Flow could not be applied.'
      } catch (error) { return (error as Error).message }
    }} onClose={onClose} />
}
