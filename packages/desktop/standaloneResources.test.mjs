import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, access, symlink, rm } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'
import { prepareStandaloneResources } from './standaloneResources.mjs'

test('packages the Next bootstrap and untraced App Route runtime without relying on the checkout', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'chorono-standalone-test-')), root = join(directory, 'worktree'), modules = join(directory, 'node_modules')
  try {
    await mkdir(join(root, '.next/standalone/.chorono'), { recursive: true }); await mkdir(join(root, '.next/server'), { recursive: true })
    const nextServer = join(modules, 'next/dist/compiled/next-server')
    await mkdir(nextServer, { recursive: true }); await symlink(modules, join(root, 'node_modules'))
    await writeFile(join(modules, 'next/package.json'), JSON.stringify({ name: 'next', main: 'index.js' }))
    await mkdir(join(modules, '@scope/style'), { recursive: true })
    await writeFile(join(modules, '@scope/style/package.json'), JSON.stringify({ name: '@scope/style', main: 'entry.js' }))
    await writeFile(join(modules, '@scope/style/entry.js'), 'module.exports = "fixture-style"')
    await writeFile(join(modules, 'next/index.js'), 'module.exports = require("@scope/style")')
    await writeFile(join(nextServer, 'app-route.runtime.prod.js'), 'module.exports = require("./fixture-route")')
    await writeFile(join(nextServer, 'fixture-route.js'), 'module.exports = "fixture-route"')
    await writeFile(join(root, '.next/standalone/server.js'), 'require("next")')
    const route = '.next/server/app/api/mcp/route.js'
    await mkdir(join(root, '.next/standalone/.next/server/app/api/mcp'), { recursive: true })
    await writeFile(join(root, '.next/standalone', route), 'module.exports = require("next/dist/compiled/next-server/app-route.runtime.prod.js")')
    await writeFile(join(root, '.next/standalone/.chorono/mcp-token'), 'test-only-secret')
    await writeFile(join(root, '.next/standalone/.env.local'), 'test-only-environment')
    const electron = join(modules, 'electron')
    await mkdir(electron)
    await writeFile(join(electron, 'index.js'), 'module.exports = "build-only-electron"')
    const standaloneModules = join(root, '.next/standalone/node_modules')
    await mkdir(standaloneModules)
    await symlink(electron, join(standaloneModules, 'electron'))
    const files = [join(modules, 'next/index.js'), join(modules, '@scope/style/entry.js'), join(electron, 'index.js')]
      .map(path => relative(join(root, '.next'), path))
    await writeFile(join(root, '.next/next-server.js.nft.json'), JSON.stringify({ version: 1, files }))
    await mkdir(join(root, '.next/standalone/projects'))
    await writeFile(join(root, '.next/standalone/projects/private.chorono.json'), '{}')
    const output = await prepareStandaloneResources(root)
    await assert.rejects(access(join(output, 'projects')), { code: 'ENOENT' })
    assert.match(await readFile(join(output, 'node_modules/next/index.js'), 'utf8'), /scope\/style/)
    await assert.rejects(access(join(output, '.chorono'))); await assert.rejects(access(join(output, '.env.local')))
    await assert.rejects(access(join(output, 'node_modules/electron')))
    await rm(modules, { recursive: true })
    assert.equal(createRequire(join(output, 'server.js'))('next'), 'fixture-style')
    assert.equal(createRequire(join(output, 'server.js'))(`./${route}`), 'fixture-route')
  } finally { await rm(directory, { recursive: true, force: true }) }
})
