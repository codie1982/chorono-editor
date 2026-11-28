import { assertNativeSkinSource, type NativeSkinSource } from './nativeSkinSource'

export interface NativeSkinStack {
  readonly version: 1
  readonly modifiers: readonly { readonly id: string; readonly type: 'skin'; readonly version: 1; readonly enabled: boolean;
    readonly settings: { readonly source: NativeSkinSource } }[]
}

/** Admit the v0.6.3 Skin row on a retained procedural base. Other modeling
 * modifiers require their own evaluators before their source can be admitted. */
export function assertNativeSkinStack(stack: NativeSkinStack): void {
  if (!stack || stack.version !== 1 || Object.keys(stack).some(k => k !== 'version' && k !== 'modifiers')
    || !Array.isArray(stack.modifiers) || stack.modifiers.length !== 1) throw new Error('This Animation profile supports one native Skin modifier on a primitive.')
  const row = stack.modifiers[0]
  if (!row || Object.keys(row).some(k => !['id', 'type', 'version', 'enabled', 'settings'].includes(k))
    || !/^[a-zA-Z][a-zA-Z0-9_]{0,79}$/.test(row.id) || row.type !== 'skin'
    || row.version !== 1 || typeof row.enabled !== 'boolean' || !row.settings || Object.keys(row.settings).join() !== 'source')
    throw new Error('Invalid native Skin modifier record.')
  assertNativeSkinSource(row.settings.source)
}
