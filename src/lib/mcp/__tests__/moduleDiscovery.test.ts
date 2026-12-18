import { describe, expect, it } from 'vitest'
import { getCapabilities, getToolCatalog, validateToolCall } from '../catalog'
import { ToolModules, type DiscoveryOptions } from '../tools/modules/ToolModules'
import type { ToolCatalogProfile } from '../tools/ToolCatalogPolicy'

/** Exercise public validation as well as the metadata index without a live editor. */
async function search(options: DiscoveryOptions, profile: ToolCatalogProfile = 'standard') {
  await validateToolCall('get_capabilities', options)
  const result = await getCapabilities(profile, options)
  if (!('items' in result)) throw new Error('Filtered discovery should return a page')
  return result
}

describe('single-server MCP module discovery', () => {
  it('paginates each implementation once in both profiles with no schemas or state', async () => {
    const names = (await getToolCatalog('legacy')).map(t => t.name).sort()
    for (const profile of ['standard', 'legacy'] as const) {
      const found: string[] = []
      let cursor: string | undefined
      do {
        const page = await search({ limit: 17, ...(cursor && { cursor }) }, profile)
        expect(page.total).toBe(names.length)
        expect(page.items.length).toBeLessThanOrEqual(17)
        expect(JSON.stringify(page)).not.toMatch(/inputSchema|readToken|sessionId/)
        found.push(...page.items.map(row => row.implementationName))
        cursor = page.nextCursor ?? undefined
      } while (cursor)
      expect(found).toEqual(names)
    }
  })

  it('distinguishes visible, batch and standalone audio tools, including legacy aliases', async () => {
    const page = await search({ domain: 'motion2d', category: 'audio' })
    expect(page.items).toHaveLength(12)
    expect(page.items).toContainEqual(expect.objectContaining({ name: 'get_audio_state', access: 'read', route: 'direct' }))
    expect(page.items).toContainEqual(expect.objectContaining({ name: 'set_audio_gain', access: 'source', route: 'direct', callableInBatch:true }))
    expect(page.items).toContainEqual(expect.objectContaining({ name: 'normalize_audio_clip', route: 'direct', callableInBatch:false }))
    const alias = await search({ query: 'CREATE_LAYER', category: 'layers' }, 'legacy')
    expect(alias.items).toContainEqual(expect.objectContaining({ name: 'create_object', canonicalName: 'create_layer' }))
  })

  it('keeps four discovery groups including common, without advertising future commands', async () => {
    const result = await getCapabilities('standard', { summary: true })
    if (!('catalog' in result)) throw new Error('Missing catalog')
    expect(result.catalog.domains.map(d => d.domain)).toEqual(['common', 'motion2d', '3d', 'image'])
    const render = await search({ domain: '3d', category: 'render' })
    expect(render.total).toBe(6)
    expect(render.items.map(item => item.name)).toEqual(expect.arrayContaining(['list_model3d_render_jobs','export_model3d_layers']))
    const image = await search({ domain: 'image', category: 'texture' })
    expect(image.total).toBe(3)
    expect(image.items.every(item => item.target === 'layer2d' && item.access === 'source')).toBe(true)
    expect(await search({ domain: '3d', category: 'material' })).toMatchObject({ total: 2, nextCursor: null })
    await expect(search({ domain: 'game' })).rejects.toThrow()
    await expect(search({ domain: '3d', category: 'audio' })).rejects.toThrow()
    await expect(search({ domain: 'common', summary: true })).rejects.toThrow()
    await expect(search({ domain: 'image', toolName: 'list_assets' })).rejects.toThrow()
    await expect(search({ query: ' ' })).rejects.toThrow()
    for (const limit of [0, 51, 1.5]) await expect(search({ limit })).rejects.toThrow()
  })

  it('rejects stale or malformed cursors and fails closed on incomplete registration', async () => {
    const options = { category: 'rig', limit: 1 }
    const cursor = (await search(options)).nextCursor!
    await expect(search({ ...options, cursor }, 'legacy')).rejects.toThrow(/cursor/)
    await expect(search({ ...options, cursor, limit: 2 })).rejects.toThrow(/cursor/)
    await expect(search({ ...options, cursor, query: 'ik' })).rejects.toThrow(/cursor/)
    await expect(search({ ...options, cursor: '1' })).rejects.toThrow()
    const tools = await getToolCatalog('legacy')
    expect(() => new ToolModules(tools.slice(1))).toThrow(/Unregistered/)
    expect(() => new ToolModules([...tools, { ...tools[0], name: 'new_unassigned' }])).toThrow(/Missing MCP module/)
  })
})
