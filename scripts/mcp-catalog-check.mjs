import path from 'node:path'
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import Ajv from 'ajv'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

// Read-only stdio acceptance. Only tools/list and local metadata discovery run;
// no connected scene, file export, user token or broker HTTP request is used.
const [directory = '.', target = 'artifacts/validation/mcp-model3d-20261114'] = process.argv.slice(2)
const root = path.resolve(directory), output = path.resolve(target)
// Reviewed inventory, independent of the running server and its ordering.
const expected = {
  ...JSON.parse(await readFile(new URL('./mcp-catalog-v063.json', import.meta.url), 'utf8')),
  inspect_model3d_face: ['3d', 'rig', 'read', 'boxedOrProject3d', false, 'inspect_model3d_face', 'direct'],
}
const report = { profiles: {}, aliases: 0 }
await mkdir(output, { recursive: true })

/** Compare the single-tool schema for every implementation with the published
 * profile, including aliases. This uses only metadata and needs no editor. */
async function inspectRoutes(call, tools, full, profile) {
  const aliases = new Map(full.catalog.aliases.map(a => [a.name, a.implementationName]))
  const byImplementation = new Map(tools.map(t => [aliases.get(t.name) ?? t.name, t]))
  assert.equal(byImplementation.size, tools.length)
  const pages = []
  let cursor
  do {
    const page = await call({ limit: 25, ...(cursor && { cursor }) })
    assert.equal(page.total, full.tools.length)
    assert(page.items.length > 0 && page.items.length <= 25)
    pages.push(...page.items)
    cursor = page.nextCursor
  } while (cursor && pages.length <= full.tools.length)
  assert.deepEqual(pages.map(row => row.implementationName), full.tools.map(t => t.name).sort())
  const inventory = new Map(pages.map(row => [row.implementationName, row]))
  const rows = []
  for (const tool of full.tools) {
    const listed = byImplementation.get(tool.name)
    const detail = await call({ toolName: listed?.name ?? tool.name })
    assert.equal(detail.implementationName, tool.name)
    assert.deepEqual(detail.tool.inputSchema, tool.inputSchema)
    if (listed) assert.deepEqual(detail.tool, listed)
    assert.equal(detail.advertised, Boolean(listed))
    assert.equal(detail.advertisedName, listed?.name ?? null)
    const route = listed ? 'direct' : detail.callableInBatch ? 'batch_actions' : 'legacy'
    assert.equal(detail.route, route)
    const item = inventory.get(tool.name)
    for (const key of ['route', 'implementationName', 'domain', 'category', 'target', 'access', 'advertisedName', 'callableInBatch']) {
      assert.equal(item[key], detail[key], tool.name + ' ' + key)
    }
    assert(!('inputSchema' in item))
    assert.equal(Boolean(detail.batchInputSchema), detail.callableInBatch)
    rows.push({ ...item, inputSchemaBytes: Buffer.byteLength(JSON.stringify(detail.tool.inputSchema)) })
  }
  assert.equal(new Set(rows.map(r => r.implementationName)).size, full.tools.length)
  const actual = Object.fromEntries(rows.map(r => [r.implementationName, [
    r.domain, r.category, r.access, r.target, r.callableInBatch, r.advertisedName, r.route,
  ]]))
  const routes = Object.fromEntries(Object.entries(expected).map(([name, record]) =>
    [name, profile === 'standard' ? record : [...record.slice(0, 5), name, 'direct']]))
  assert.deepEqual(actual, routes, 'Review changed MCP names, grants, routes and aliases')
  const count = route => rows.filter(r => r.route === route).length
  await writeFile(path.join(output, `${profile}-routes.json`), JSON.stringify(rows, null, 2) + '\n')
  return { direct: count('direct'), batchOnly: count('batch_actions'), legacyOnly: count('legacy'),
    batchable: rows.filter(r => r.callableInBatch).length,
    listedSchemaBytes: rows.reduce((n, r) => n + (r.advertisedName ? r.inputSchemaBytes : 0), 0) }
}

/** Count actual schema property docs through composition branches; no raw user
 * values or scenes are involved. A missing doc names the exact tool/schema path. */
function parameterCoverage(schema, prefix, result = { count: 0, missing: [] }) {
  if (!schema || typeof schema !== 'object') return result
  for (const [name, child] of Object.entries(schema.properties ?? {})) {
    result.count++
    if (!child.description?.trim()) result.missing.push(`${prefix}.${name}`)
    parameterCoverage(child, `${prefix}.${name}`, result)
  }
  if (schema.items) parameterCoverage(schema.items, `${prefix}[]`, result)
  for (const group of ['anyOf', 'oneOf', 'allOf']) for (const child of schema[group] ?? []) parameterCoverage(child, prefix, result)
  return result
}

/** Use one fresh MCP connection per immutable discovery profile, closing its
 * stdio process even on assertion failure. Metadata calls never need an editor. */
async function inspect(profile) {
  const client = new Client({ name: 'chorono-catalog-acceptance', version: '1.0.0' })
  try {
    await client.connect(new StdioClientTransport({ command: process.execPath,
      args: [path.join(root, 'dist/mcp/server.cjs')], cwd: root, stderr: 'pipe',
      env: { ...process.env, CHORONO_PROJECT_ROOT: root, CHORONO_MCP_TOOL_PROFILE: profile } }))
    const call = async arguments_ => {
      const result = await client.callTool({ name: 'get_capabilities', arguments: arguments_ })
      assert(!result.isError, 'Metadata discovery must succeed')
      return JSON.parse(result.content[0].text)
    }
    const { tools } = await client.listTools(), summary = await call({ summary: true })
    assert.equal(tools.length, profile === 'standard' ? 205 : 213)
    assert.match(tools.find(tool => tool.name === 'list_sessions').description, /Chorono Desktop/)
    assert.equal(summary.version, '2.1.0'); assert.equal(summary.sourceEditing.required, true)
    assert.equal(summary.sourceEditing.authoring.version, 1)
    assert.equal(summary.splineEditing.version, 1)
    for (const name of ['prepare_spline_edit','apply_spline_edit','discard_spline_edit']) {
      const detail = await call({toolName:name})
      assert.equal(detail.callableInBatch, false)
      assert(tools.some(tool=>tool.name===name))
      if(name!=='discard_spline_edit') {
        assert(detail.tool.inputSchema.required.includes('readToken'))
        assert(detail.tool.inputSchema.required.includes('expectedRevision'))
      }
    }
    const wireList = await call({toolName:'list_wire_parameters'})
    assert(wireList.advertised && !wireList.callableInBatch)
    assert.equal(tools.find(tool => tool.name === 'list_wire_parameters')?.annotations?.readOnlyHint, true)
    const wireWrite = await call({toolName:'add_parameter_wire'})
    assert(wireWrite.advertised && wireWrite.callableInBatch)
    assert(wireWrite.tool.inputSchema.required.includes('targetLayerId'))
    assert(wireWrite.tool.inputSchema.required.includes('readToken'))
    const sourceDetail = await call({toolName:'create_layer'})
    assert(sourceDetail.tool.inputSchema.required.includes('readToken'))
    assert(sourceDetail.tool.inputSchema.required.includes('expectedRevision'))
    assert(!sourceDetail.batchInputSchema.required.includes('readToken'))
    assert(!sourceDetail.batchInputSchema.required.includes('expectedRevision'))
    const modelDetail = await call({toolName:'update_model3d'})
    assert.equal(modelDetail.callableInBatch, true)
    assert.equal(modelDetail.tool.inputSchema.properties.patch.properties.camera.properties.yaw.type, 'number')
    const importDetail = await call({toolName:'import_asset'})
    assert.equal(importDetail.tool.inputSchema.properties.data.maxLength, 4 * Math.ceil(16 * 1024 ** 2 / 3))
    assert.equal(new Set(tools.map(tool => tool.name)).size, tools.length)
    assert.deepEqual(tools.map(tool => tool.name), summary.catalog.advertisedToolNames)
    assert.equal(summary.tools, undefined); assert.equal(summary.scripting, undefined)
    const ajv = new Ajv({ strict: false }), docs = { count: 0, missing: [] }
    for (const tool of tools) {
      ajv.compile(tool.inputSchema)
      parameterCoverage(tool.inputSchema, tool.name, docs)
      for (const hint of ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint']) assert.equal(typeof tool.annotations[hint], 'boolean')
    }
    assert.deepEqual(docs.missing, [])
    for (const alias of summary.catalog.aliases) {
      const modern = await call({ toolName: alias.name }), legacy = await call({ toolName: alias.implementationName })
      assert.equal(modern.implementationName, alias.implementationName)
      assert.deepEqual(modern.tool.inputSchema, legacy.tool.inputSchema)
    }
    const full = await call({})
    assert.equal(full.tools.length, 213); assert.equal(typeof full.scripting, 'string')
    const routes = await inspectRoutes(call, tools, full, profile)
    const scripting = (await client.readResource({ uri: 'chorono://scripting' })).contents[0].text
    assert.equal(scripting, full.scripting)
    assert.match(scripting, /edit_model3d_object.*add_primitive/)
    assert.match(scripting, /edit_model3d_animation.*create_clip/)
    assert.match(scripting, /scene\.model\.face\(.*inspect_model3d_face/)
    assert.doesNotMatch(scripting, /MCP\/scripts do not create 3D primitives/)
    await writeFile(path.join(output, `${profile}-catalog.json`), JSON.stringify(tools, null, 2) + '\n')
    report.profiles[profile] = { tools: tools.length, routes, schemaProperties: docs.count,
      undocumentedProperties: docs.missing.length, jsonBytes: Buffer.byteLength(JSON.stringify(tools)),
      summaryBytes: Buffer.byteLength(JSON.stringify(summary)), fullCapabilitiesBytes: Buffer.byteLength(JSON.stringify(full)) }
    report.aliases = summary.catalog.aliases.length
  } finally { await client.close() }
}
await inspect('standard'); await inspect('legacy')
assert(report.profiles.standard.jsonBytes < report.profiles.legacy.jsonBytes)
assert.equal(report.aliases, 9)
report.passed = true
await writeFile(path.join(output, 'result.json'), JSON.stringify(report, null, 2) + '\n')
console.log(JSON.stringify(report))
