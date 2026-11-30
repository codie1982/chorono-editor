import { createRequire } from 'node:module'
import { build } from 'esbuild'
import { mkdir, writeFile, copyFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'

const output = process.argv[2] ?? '/private/tmp/chorono-v066-particles-browser'
await mkdir(output, { recursive: true })
await copyFile('public/fonts/GeistVF.woff', `${output}/GeistVF.woff`)
const reference = '5096c619'
const renderer = execFileSync('git', ['show', `${reference}:src/lib/render/renderers/ParticleRendererPlugin.ts`], { encoding: 'utf8' })
const evaluator = execFileSync('git', ['show', `${reference}:src/lib/particles/runtime/ParticleEvaluator.ts`], { encoding: 'utf8' }).replaceAll("'../", "'@/lib/particles/")
await writeFile(`${output}/legacy-renderer.ts`, `${renderer}\nwindow.legacyParticlePlugin = particleRendererPlugin;\n`)
await writeFile(`${output}/legacy-evaluator.ts`, evaluator)
const options = { bundle: true, platform: 'browser', format: 'esm', target: 'es2022', jsx: 'automatic', tsconfig: 'tsconfig.json',
  define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' }, loader: { '.wasm': 'empty' } }
await build({ ...options, entryPoints: [`${output}/legacy-renderer.ts`], outfile: `${output}/legacy.js`, alias: { '@/lib/particles/runtime/ParticleEvaluator': `${output}/legacy-evaluator.ts` } })
await build({ ...options, entryPoints: ['src/lib/particles/__tests__/browser-particles.tsx'], outfile: `${output}/check.js` })
execFileSync(process.execPath, [createRequire(import.meta.url).resolve('tailwindcss/lib/cli.js'), '-i', 'src/app/globals.css', '-o', `${output}/style.css`, '--minify'])
await writeFile(`${output}/index.html`, '<!doctype html><html><head><meta charset="utf-8"><title>Chorono V6-S particle acceptance</title><link rel="stylesheet" href="style.css"><link rel="stylesheet" href="check.css"></head><body><div id="app"></div><script type="module" src="legacy.js"></script><script type="module" src="check.js"></script></body></html>')
console.log(output)
