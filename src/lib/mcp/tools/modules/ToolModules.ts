import { hashCanonicalRecords } from '../../../hash/CanonicalRecordHash'
import type { ToolDefinition } from '../../protocol'
import type { ToolCatalogProfile } from '../ToolCatalogPolicy'
import { common } from './common'
import { motion2d } from './motion2d'
import { model3d } from './model3d'
import { image } from './image'

// Game stays unregistered until it has a document owner and a public contract.
const groups = { common, motion2d, '3d': model3d, image }
type Domain = keyof typeof groups
const domains = Object.keys(groups) as Domain[]
const categories = Array.from(new Set(domains.flatMap(domain => Object.keys(groups[domain])))).sort()
const maxLimit = 50
export const moduleFilters = {
  domain: { type: 'string', enum: domains, description: 'Filter by workflow. Common includes shared session and project tools.' },
  category: { type: 'string', enum: categories, description: 'Exact category from catalog.domains, optionally within one domain.' },
  query: { type: 'string', minLength: 1, maxLength: 100, pattern: '\\S', description: 'Case-insensitive substring of a name, alias, category or tool description.' },
  limit: { type: 'integer', minimum: 1, maximum: maxLimit, description: 'Page size for filtered discovery, default 20. Request one toolName separately for the schema.' },
  cursor: { type: 'string', maxLength: 32, pattern: '^[a-f0-9]{16}\\.[1-9][0-9]*$', description: 'Use nextCursor with the same profile, filters and page size.' },
}
export interface DiscoveryOptions {
  summary?: boolean
  toolName?: string
  domain?: string
  category?: string
  query?: string
  limit?: number
  cursor?: string
}

/** Public workflow grouping, separate from the document that owns a write. */
interface Membership { readonly domain: Domain; readonly category: string }

/** Identify the supported source scope, independently of the workflow used
 * to find a tool. A texture assignment currently targets a scene layer.
 * Job controls remain scoped to their existing job owner. */
export function toolTarget(member: Membership, tool: ToolDefinition) {
  if (member.domain === 'image' && member.category==='surface') return {target:'boxedOrProject3d'}
  if (member.domain === 'image') return member.category==='document' ? {target:'imageDocument'} : { target: 'layer2d', limitation: 'Scene assignment only. No pixel draft access.' }
  if (member.domain === '3d') {
    if (tool.name === 'list_model3d_render_jobs' || tool.inputSchema.properties.jobId) return { target: 'renderJob' }
    if (tool.name === 'create_model3d_scene') return { target: 'project' }
    if (tool.name === 'start_model3d_render' || tool.inputSchema.properties.ownerId) {
      return { target: 'boxedOrProject3d' }
    }
    return { target: 'boxed3d' }
  }
  if (member.category === 'discovery') return { target: 'server' }
  if (['get_project_asset_usage', 'reimport_asset', 'get_project_dependencies', 'edit_project_assets'].includes(tool.name)) return { target: 'projectAsset' }
  if (member.category === 'project') return { target: ['list_projects', 'load_project', 'save_project'].includes(tool.name) ? 'portableProject' : 'project' }
  return { target: 'scene' }
}

/** Build a single metadata-only registry over actual callable implementations.
 * A workflow cannot silently shadow a tool, register an alias or lose an action.
 * This registry holds neither editor state nor permissions. */
export class ToolModules {
  private readonly membership = new Map<string, Membership>()

  /** Check the domain manifests against the bootstrapped native and extra tools. */
  constructor(definitions: readonly ToolDefinition[]) {
    const names = new Set(definitions.map(tool => tool.name))
    for (const domain of domains) {
      for (const [category, tools] of Object.entries(groups[domain])) {
        for (const name of tools) {
          if (!names.has(name)) throw new Error(`Unregistered MCP implementation '${name}' in ${domain}`)
          if (this.membership.has(name)) throw new Error(`Duplicate MCP module assignment for '${name}'`)
          this.membership.set(name, Object.freeze({ domain, category }))
        }
      }
    }
    for (const { name } of definitions) {
      if (!this.membership.has(name)) throw new Error(`Missing MCP module for '${name}'`)
    }
  }

  /** Return the implementation's unique discovery owner, independent of the profile. */
  lookup(name: string): Membership {
    const member = this.membership.get(name)
    if (!member) throw new Error(`Unknown MCP implementation '${name}'`)
    return member
  }

  /** Counts include unlisted implementations once. Empty categories are explicit. */
  summary() {
    return domains.map(domain => ({ domain, categories: Object.entries(groups[domain])
      .map(([category, names]) => ({ category, count: names.length })) }))
  }
}

/** Query one stable, implementation-name sorted inventory. Cursor fingerprints
 * detect changed filters, profile, order and routing metadata. They confer no
 * permission to execute any operation. A page never includes input schemas. */
export function toolPage<T extends Membership & { implementationName: string; canonicalName: string }>(
  profile: ToolCatalogProfile, options: DiscoveryOptions, rows: readonly T[], description: (name: string) => string,
) {
  const { domain, category, limit = 20, cursor } = options
  if (options.summary || options.toolName !== undefined) throw new Error('Use either filters, summary:true or toolName')
  if (domain !== undefined && !Object.hasOwn(groups, domain)) throw new Error('Unknown MCP domain')
  if (category !== undefined && (!categories.includes(category) || (domain && !Object.hasOwn(groups[domain as Domain], category))))
    throw new Error('Unknown category for this MCP domain')
  if (!Number.isInteger(limit) || limit < 1 || limit > maxLimit) throw new Error('Invalid MCP page limit')
  const query = options.query?.trim().toLowerCase()
  if (query === '' || (options.query?.length ?? 0) > 100) throw new Error('Invalid MCP search query')
  const matches = rows.filter(row => (!domain || row.domain === domain) && (!category || row.category === category)
    && (!query || [row.implementationName, row.canonicalName, row.category, description(row.implementationName)]
      .some(text => text.toLowerCase().includes(query))))
  const fingerprint = hashCanonicalRecords('mcp-page-v1', [JSON.stringify([profile, domain, category, query, limit]), JSON.stringify(matches)])
  const offset = cursor === undefined ? 0 : Number(cursor.split('.')[1])
  if (cursor !== undefined && (cursor !== `${fingerprint}.${offset}` || !Number.isSafeInteger(offset)
    || offset <= 0 || offset >= matches.length || offset % limit)) throw new Error('Invalid or stale MCP cursor. Restart the search.')
  return { profile, total: matches.length, items: matches.slice(offset, offset + limit),
    nextCursor: offset + limit < matches.length ? `${fingerprint}.${offset + limit}` : null }
}
