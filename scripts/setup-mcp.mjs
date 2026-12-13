import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { configureClients } from '../packages/cli/lib/config.mjs'
import { requireDesktopAdapter } from '../packages/cli/lib/editor.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
await requireDesktopAdapter(root)
const install = process.argv.includes('--install')
const result = await configureClients({ editorRoot: root, projectRoot: root, install })
console.log(`Client configurations generated in ${result.directory}`)
for (const client of result.clients) console.log(`${client.agent}: ${client.status} (${client.path})`)
if (install && result.clients.some(client => !['current', 'installed'].includes(client.status))) {
  console.error('Review existing Chorono entries. Conflicting settings were preserved.')
  process.exitCode = 1
}
