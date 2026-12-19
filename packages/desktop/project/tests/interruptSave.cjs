const fs = require('node:fs/promises')
const { basename } = require('node:path')
const { ProjectStore } = require('../store.cjs')

/** Test worker. Leave immediately at one publication boundary so neither a
 * catch handler nor a finally clause in the writer can repair the project. */
async function interrupt() {
  const [profile, key, step] = process.argv.slice(2)
  const store = new ProjectStore(profile, profile)
  const opened = await store.openRecent(key)
  store.activate(key)
  const source = JSON.parse(opened.scene)
  source.composition.id = 'Revised'
  source.projectModelScenes[0].name = 'New studio'
  const rename = fs.rename
  fs.rename = async (from, to) => {
    await rename(from, to)
    if (basename(to) === step) process.exit(86)
  }
  await store.save(key, JSON.stringify(source), opened.diskRevision, false)
  throw new Error('Expected publication boundary was not reached.')
}
if (require.main === module) interrupt().catch(error => { console.error(error); process.exitCode = 1 })
