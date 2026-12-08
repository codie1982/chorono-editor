import { hashCanonicalRecords } from '@/lib/hash/CanonicalRecordHash'
import { assertUniqueGameSourceRecords, isGameSourceId, isGameSourceName } from '../sourceValidation'
import type { GameAssemblyMember, GameAssemblyV1 } from '../types'
import type { GameParameter, GameParameterSchema } from './types'
import { resolveGameSetupMember } from './construction'

/** Reusable Construction template. Assembly members and input IDs belong to
 * the asset. Definitions keep independent bindings and placed Actor state. */
export interface GameSetupFlow {
  readonly version: 1
  readonly id: string
  readonly name: string
  readonly revision: number
  readonly members: readonly GameAssemblyMember[]
  readonly parameters: GameParameterSchema
}

export interface GameSetupFlowLink {
  readonly flowId: string
  readonly inputs: readonly { readonly id: string; readonly parameterId: string }[]
}

/** Compare an asset's numeric port with an authored definition field. The
 * consuming geometry checks actual values when resolving each Actor. */
export function matchesGameSetupInput(input: GameParameter, field: GameParameter): boolean {
  return input.type === 'number' && field.type === 'number' && input.unit === field.unit
}

/** Admit an independently authored Setup Flow identity and revision. */
export function assertGameSetupFlowIdentity(flow: GameSetupFlow): void {
  if (!flow || flow.version !== 1 || !isGameSourceId(flow.id) || !isGameSourceName(flow.name)
    || !Number.isSafeInteger(flow.revision) || flow.revision < 1) throw new Error('Invalid Setup Flow source.')
}

/** Check every chosen input against the linked asset and the current definition. */
export function assertGameSetupFlowLink(link: GameSetupFlowLink, flow: GameSetupFlow | undefined,
  schema?: GameParameterSchema): void {
  if (!link || !isGameSourceId(link.flowId) || flow?.id !== link.flowId) throw new Error('The linked Setup Flow is missing.')
  assertUniqueGameSourceRecords(link.inputs, 64, 'Setup Flow input mapping')
  for (const binding of link.inputs) {
    const input = flow.parameters.fields.find(field => field.id === binding.id)
    const field = schema?.fields.find(field => field.id === binding.parameterId)
    if (!input || !field || !matchesGameSetupInput(input, field)) throw new Error(`Incompatible Setup Flow input: ${input?.name ?? binding.id}.`)
  }
}

/** Stable Assembly member key; each placement still allocates separate Actor IDs. */
export function gameGeneratedMemberId(flowId: string, templateId: string): string {
  return `setup-${hashCanonicalRecords('game-setup-member', [flowId, templateId])}`
}

/** Remove the projected outputs from the Object Workshop's editable template. */
export function gameManualAssembly(assembly: GameAssemblyV1, flow?: GameSetupFlow): GameAssemblyV1 {
  if (!flow) return assembly
  const generated = new Set(flow.members.map(member => gameGeneratedMemberId(flow.id, member.id)))
  return { ...assembly, members: assembly.members.filter(member => !generated.has(member.id)) }
}

/** Expand a reusable hierarchy by stable asset/member key. Apply validates
 * collisions, missing parent links and geometry before publishing it. */
export function expandGameSetupFlow(assembly: GameAssemblyV1, flow: GameSetupFlow): GameAssemblyV1 {
  const members = flow.members.map(member => ({
    ...member,
    id: gameGeneratedMemberId(flow.id, member.id),
    ...(member.parentId && { parentId: gameGeneratedMemberId(flow.id, member.parentId) }),
    components: resolveGameSetupMember(member, member.components, flow.parameters, field => field.defaultValue),
  }))
  return { ...assembly, members: [...assembly.members, ...members] }
}

/** Map authored recipe parameters to definition IDs or asset-owned defaults.
 * Runtime reads only the resulting detached schema and stable member keys. */
export function gameLinkedSetupSchema(flow: GameSetupFlow, link: GameSetupFlowLink,
  local?: GameParameterSchema): GameParameterSchema {
  const fieldIds = new Map(link.inputs.map(input => [input.id, input.parameterId]))
  const spare = flow.parameters.fields.filter(field => !fieldIds.has(field.id)).map(field => {
    const id = `setup-input-${hashCanonicalRecords('game-setup-input', [flow.id, field.id])}`
    fieldIds.set(field.id, id)
    return { ...field, id, exposed: false }
  })
  return { version: 1, fields: [...(local?.fields ?? []), ...spare], setup: (flow.parameters.setup ?? []).map(binding => ({
    ...binding, memberId: gameGeneratedMemberId(flow.id, binding.memberId), parameterId: fieldIds.get(binding.parameterId)!,
  })) }
}
