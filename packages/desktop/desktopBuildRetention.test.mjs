import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { retainLatestDesktopBuild } from './desktopBuildRetention.mjs'

const macOS = process.platform === 'darwin'
const relativeApp = 'mac-arm64/Chorono Editor.app'

/** Write a minimal signed macOS app so cleanup uses the real resource seal. */
async function packageFixture(output, version) {
  const contents = join(output, relativeApp, 'Contents')
  await mkdir(join(contents, 'MacOS'), { recursive: true })
  await mkdir(join(contents, 'Resources'))
  await writeFile(join(contents, 'MacOS', 'Chorono Editor'), '#!/bin/sh\nexit 0\n', { mode: 0o755 })
  await writeFile(join(contents, 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>com.chorono.editor</string>
  <key>CFBundleExecutable</key><string>Chorono Editor</string>
  <key>CFBundlePackageType</key><string>APPL</string>
</dict></plist>`)
  await writeFile(join(contents, 'Resources', 'app.asar'), version)
  execFileSync('/usr/bin/codesign', ['--sign', '-', join(output, relativeApp)], { stdio: 'pipe' })
}

test('keeps only successful builds across worktrees and leaves project and test files intact', { skip: !macOS }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'chorono-retention-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const first = join(root, '.worktrees', 'first')
  const second = join(root, '.worktrees', 'second')
  const outputA = join(first, 'build', 'desktop-a')
  const outputB = join(second, 'build', 'desktop-b')
  await mkdir(join(outputA, 'mac-arm64'), { recursive: true })
  await mkdir(outputB, { recursive: true })
  const project = join(outputA, 'mac-arm64', 'scene.chorono.json')
  const report = join(outputA, 'smoke-result.json')
  await writeFile(project, '{"name":"fixture"}')
  await writeFile(report, '{"passed":true}')

  const appA = await retainLatestDesktopBuild(first, outputA, out => packageFixture(out, 'one'))
  const asarA = join(appA, 'Contents', 'Resources', 'app.asar')
  await assert.rejects(retainLatestDesktopBuild(first, outputA, async out => {
    await packageFixture(out, 'failed')
    throw new Error('packager failed')
  }), /packager failed/)
  assert.equal(await readFile(asarA, 'utf8'), 'one')

  await retainLatestDesktopBuild(first, outputA, out => packageFixture(out, 'two'))
  assert.equal(await readFile(asarA, 'utf8'), 'two')
  await retainLatestDesktopBuild(second, outputB, out => packageFixture(out, 'smoke'), undefined, { preserveOthers: true })
  assert.equal(await readFile(asarA, 'utf8'), 'two')
  const appB = await retainLatestDesktopBuild(second, outputB, out => packageFixture(out, 'three'))
  await assert.rejects(access(appA), { code: 'ENOENT' })
  assert.equal(await readFile(join(appB, 'Contents', 'Resources', 'app.asar'), 'utf8'), 'three')
  assert.equal(await readFile(project, 'utf8'), '{"name":"fixture"}')
  assert.equal(await readFile(report, 'utf8'), '{"passed":true}')

  const addedFile = join(appB, 'Contents', 'Resources', 'saved.chorono.json')
  await writeFile(addedFile, '{"name":"preserve"}')
  await retainLatestDesktopBuild(first, outputA, out => packageFixture(out, 'four'))
  assert.equal(await readFile(addedFile, 'utf8'), '{"name":"preserve"}')
})
