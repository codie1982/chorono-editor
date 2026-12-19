import path from 'node:path'
import { prepareFullEditorCheck } from './native-check.mjs'

const output = path.resolve(process.argv[2] ?? 'artifacts/particle-emission')
console.log(await prepareFullEditorCheck({
  entry: 'src/lib/particles/__tests__/browser-particles.tsx',
  output, name: 'particle-emission', title: 'Chorono Particle Graph emission checks',
}))
