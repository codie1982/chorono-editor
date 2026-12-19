import type { ToolDefinition } from '../protocol'
import { canonicalToolName, implementationToolName, STANDARD_TOOL_NAMES, TOOL_ALIASES, type ToolCatalogProfile } from './ToolCatalogPolicy'
import { decorateToolDefinition } from './quality'
import { ToolModules, toolPage, toolTarget, type DiscoveryOptions } from './modules/ToolModules'

/** Immutable discovery and call-resolution index over the existing action
 * definitions. It owns metadata only, never source scenes, commands or handles.
 * Legacy definitions retain payload/return semantics; aliases borrow the same
 * implementation with a distinct transport name. Discovery cannot authorize or
 * bypass validation: hidden legacy calls are resolved from this full index too.
 */
export class ToolCatalogIndex {
  private readonly calls = new Map<string, ToolDefinition>()
  private readonly legacyNames: readonly string[]
  private readonly modules: ToolModules
  private readonly listed = new Map<string, string>()

  /** Build once after action bootstrap; reject duplicate or dangling mappings
   * instead of silently selecting whichever definition happened to load last. */
  constructor(definitions: readonly ToolDefinition[], private readonly batchable: (name: string) => boolean) {
    this.legacyNames = Object.freeze(definitions.map(tool => tool.name))
    for (const tool of definitions) {
      if (this.calls.has(tool.name)) throw new Error(`Duplicate MCP tool '${tool.name}'`)
      this.calls.set(tool.name, freezeDefinition(decorateToolDefinition(tool, tool.name)))
    }
    for (const [name, implementationName] of Object.entries(TOOL_ALIASES)) {
      const implementation = definitions.find(tool => tool.name === implementationName)
      if (!implementation || this.calls.has(name)) throw new Error(`Invalid MCP alias '${name}'`)
      this.calls.set(name, freezeDefinition(decorateToolDefinition({ ...implementation, name }, implementationName)))
    }
    for (const name of STANDARD_TOOL_NAMES) {
      if (!this.calls.has(name)) throw new Error(`Missing standard MCP tool '${name}'`)
      const implementation = implementationToolName(name)
      if (this.listed.has(implementation)) throw new Error(`Duplicate listed implementation '${implementation}'`)
      this.listed.set(implementation, name)
    }
    this.modules = new ToolModules(definitions)
  }

  /** Return a caller-owned array of immutable definitions for one discovery
   * profile. Changing discovery never removes historical callable names. */
  list(profile: ToolCatalogProfile): ToolDefinition[] {
    return (profile === 'legacy' ? this.legacyNames : STANDARD_TOOL_NAMES).map(name => this.calls.get(name)!)
  }

  /** Resolve exactly one callable definition, whether advertised or legacy.
   * Unknown names fail before any command, runtime or file operation starts. */
  get(name: string): ToolDefinition {
    const tool = this.calls.get(name)
    if (!tool) throw new Error(`Unknown tool '${name}'`)
    return tool
  }

  /** Discovery metadata carries only names; large schema payloads are requested
   * through get_capabilities.toolName rather than repeated in this structure. */
  metadata(profile: ToolCatalogProfile) {
    return { version: 1, profile, domains: this.modules.summary(), advertisedToolNames: this.list(profile).map(tool => tool.name),
      aliases: Object.entries(TOOL_ALIASES).map(([name, implementationName]) => ({ name, implementationName })) }
  }

  /** Resolve the preferred route for list-only clients. Match the implementation
   * behind an alias before suggesting a batch. A standalone-only operation that
   * is absent from standard requires a legacy listing on such clients.
   * This is discovery metadata only, independent of dispatch authorization. */
  private route(name: string, profile: ToolCatalogProfile) {
    const tool = this.get(name)
    const implementationName = implementationToolName(name)
    const callableInBatch = this.batchable(implementationName)
    const advertisedName = profile === 'legacy' ? implementationName : this.listed.get(implementationName) ?? null
    const member = this.modules.lookup(implementationName)
    const access = tool.inputSchema.required?.includes('readToken') ? 'source'
      : tool.annotations?.readOnlyHint ? 'read' : 'operation'
    return { ...member, ...toolTarget(member, tool), access, implementationName, canonicalName: canonicalToolName(implementationName),
      advertised: advertisedName === name, advertisedName, callableInBatch,
      route: advertisedName ? 'direct' : callableInBatch ? 'batch_actions' : 'legacy' } as const
  }

  /** Return one immutable tool definition with its profile-specific discovery metadata. */
  describe(name: string, profile: ToolCatalogProfile) {
    return { tool: this.get(name), ...this.route(name, profile), catalog: this.metadata(profile) }
  }

  /** One row per implementation, sorted independently of registration order.
   * Prefer the actual listed name when an alias is the only visible spelling. */
  search(profile: ToolCatalogProfile, options: DiscoveryOptions) {
    const rows = [...this.legacyNames].sort().map(name => {
      const preferred = profile === 'standard' ? this.listed.get(name) ?? name : name
      return { name: preferred, ...this.route(preferred, profile) }
    })
    return toolPage(profile, options, rows, name => this.get(name).description)
  }
}

/** Metadata contains JSON records only. Freeze nested records so a caller
 * cannot alter validation for later requests by editing a discovered schema. */
function freezeDefinition(tool: ToolDefinition): ToolDefinition {
  const freeze = (value: unknown): void => {
    if (!value || typeof value !== 'object' || Object.isFrozen(value)) return
    for (const child of Object.values(value)) freeze(child)
    Object.freeze(value)
  }
  freeze(tool)
  return tool
}
