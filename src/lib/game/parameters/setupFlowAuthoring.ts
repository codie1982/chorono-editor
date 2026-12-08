import { canonicalJson } from '@/lib/hash/CanonicalRecordHash'
import { stageGameAssembly, validateGameAssemblyChanges } from '../assembly/authoring'
import { planGameAssembly } from '../assembly/planGameAssembly'
import { withGameLibraryFolder } from '../libraryFolders'
import type { GameAssemblyV1, GameProjectSourceV1 } from '../types'
import { assertGameProject } from '../validation'
import { assertGameSetupFlowLink, expandGameSetupFlow, gameManualAssembly, type GameSetupFlow,
  type GameSetupFlowLink } from './setupFlow'
import type { GameParameterSchema } from './types'

export const GAME_SETUP_FLOW_FOLDER = 'game/scripts'

/** Create an independent, initially empty template in the chosen Library folder. */
export function createGameSetupFlow(source: GameProjectSourceV1, id: string, name: string, folder?: string): GameProjectSourceV1 {
  const flow: GameSetupFlow = { version: 1, id, name, revision: 1, members: [], parameters: { version: 1, fields: [] } }
  const candidate = withGameLibraryFolder({ ...source, setupFlows: [...(source.setupFlows ?? []), flow] }, 'setup-flow', id, folder)
  assertGameProject(candidate)
  return candidate
}

/** Assign or remove one reusable recipe and reconcile all instances in the same
 * command as the ordinary Workshop changes. Composition IDs belong to the
 * snapshot used by the authoring caller. */
export function applyGameWorkshopSetup(source: GameProjectSourceV1, id: string, revision: number, manual: GameAssemblyV1,
  parameters: GameParameterSchema | undefined, link: GameSetupFlowLink | null, nextId: () => string,
  compositions?: ReadonlySet<string>): GameProjectSourceV1 {
  const flow = link ? source.setupFlows?.find(item => item.id === link.flowId) : undefined
  if (link) assertGameSetupFlowLink(link, flow, parameters ?? source.definitions.find(item => item.id === id)?.parameters)
  const assembly = flow ? expandGameSetupFlow(manual, flow) : manual
  const candidate = stageGameAssembly(source, id, revision, assembly, nextId, compositions, parameters, link)
  return validateGameAssemblyChanges(source, candidate, compositions)
}

/** Publish a recipe revision and reconcile every linked definition atomically.
 * Failed references, conflicting geometry, or stale revisions leave the prior
 * asset, source members and instance overrides intact. */
export function updateGameSetupFlow(source: GameProjectSourceV1, prior: GameSetupFlow, members: GameSetupFlow['members'],
  parameters: GameParameterSchema, nextId: () => string, compositions?: ReadonlySet<string>): GameProjectSourceV1 {
  const current = source.setupFlows?.find(flow => flow.id === prior.id)
  if (current !== prior) throw new Error('The Setup Flow changed. Reopen its current revision.')
  if (canonicalJson([prior.members, prior.parameters]) === canonicalJson([members, parameters])) return source
  planGameAssembly({ version: 1, members }, compositions)
  const flow = { ...prior, members, parameters, revision: prior.revision + 1 }
  let candidate = { ...source, setupFlows: source.setupFlows!.map(item => item === prior ? flow : item) } as GameProjectSourceV1
  for (const definition of source.definitions) {
    const link = definition.setupFlow
    if (link?.flowId !== flow.id || !definition.assembly) continue
    assertGameSetupFlowLink(link, flow, definition.parameters)
    const assembly = expandGameSetupFlow(gameManualAssembly(definition.assembly, prior), flow)
    const staged = stageGameAssembly(candidate, definition.id, definition.revision, assembly, nextId, compositions, undefined, link)
    // Parameter-only recipe changes still invalidate each dependent revision.
    candidate = staged === candidate ? { ...candidate, definitions: candidate.definitions.map(item => item === definition
      ? { ...item, revision: item.revision + 1 } : item) } : staged
  }
  return validateGameAssemblyChanges(source, candidate, compositions)
}
