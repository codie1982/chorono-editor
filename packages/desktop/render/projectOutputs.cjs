const { readdir } = require('node:fs/promises')
const { projectPath, readBounded } = require('../project/files.cjs')
const { createHash } = require('node:crypto')

const jobId = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/

/** Project-tree metadata for published jobs. The queue can still resolve
 * temporary directories by ID, but this tree enumerates published jobs only. */
async function projectRenderOutputs(root) {
  const renderRoot = projectPath(root, 'output/render')
  const sequences = []
  const folders = await readdir(renderRoot, { withFileTypes: true })
  for (const folder of folders) {
    if (!folder.isDirectory() || !/^[\da-f]{24}$/.test(folder.name)) continue
    const directory = projectPath(renderRoot, folder.name)
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (!entry.isDirectory() || !jobId.test(entry.name) || sequences.length >= 300) continue
      const relative = `output/render/${folder.name}/${entry.name}`
      try {
        const state = JSON.parse(await readBounded(projectPath(root, `${relative}/render.json`), 2 * 1024 ** 2))
        if (state.state !== 'completed' || state.id !== entry.name || typeof state.sceneId !== 'string'
          || createHash('sha256').update(state.sceneId).digest('hex').slice(0, 24) !== folder.name) continue
        const groups = new Map()
        let offset = 0
        for (const shot of state.shots ?? [{ cameraId: state.cameraId, cameraName: state.cameraName, frameCount: state.frameCount }]) {
          const group = groups.get(shot.cameraId) ?? { name: shot.cameraName || 'Camera', first: offset, count: 0 }
          group.count += shot.frameCount
          groups.set(shot.cameraId, group)
          offset += shot.frameCount
        }
        const children = Array.from(groups.values()).map(({ name, first, count }, index) => ({
          name, path: `render-sequence/${entry.name}/${index}`, virtual: true,
          children: [{
            name: `Render output · ${count} frames`,
            path: `render-sequence/${entry.name}/${index}/output`, virtual: true,
            renderOutput: { sceneId: state.sceneId, jobId: state.id, firstFrame: first },
          }],
        }))
        sequences.push({ name: `${state.name || 'Render'} · ${state.createdAt.slice(0, 16).replace('T', ' ')}`,
          path: `render-sequence/${entry.name}`, virtual: true, children, createdAt: state.createdAt })
      } catch { /* An interrupted or externally moved job is absent from the project tree. */ }
    }
  }
  return sequences.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

module.exports = { projectRenderOutputs }
