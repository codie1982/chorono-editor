import { build } from 'esbuild'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const root = process.cwd(), output = path.join(root, 'test-results/editor-analytics-ui')
await mkdir(output, { recursive: true })
await build({ absWorkingDir: root, entryPoints: ['src/lib/editor/analytics/__tests__/browser-editor-analytics.tsx'],
  outfile: path.join(output, 'analytics.js'), bundle: true, platform: 'browser', format: 'iife', target: 'es2022', jsx: 'automatic',
  alias: { '@/lib/editor/analytics': path.join(root, 'src/lib/editor/analytics/__tests__/browserAdapter.ts') },
  define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' }, logLevel: 'warning' })
await writeFile(path.join(output, 'index.html'), `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Editor analytics acceptance</title>
<link rel="stylesheet" href="analytics.css"><style>
body{margin:0;background:#0b1220;color:#e5e7eb;font:14px/1.55 system-ui}main{max-width:760px;margin:32px auto;padding:20px}
nav,section{margin:16px 0}button{background:#1f2937;color:#e5e7eb;border:1px solid #4b5563;border-radius:6px;min-height:44px;padding:8px 12px;margin:4px;cursor:pointer}
button:focus-visible{outline:2px solid #93c5fd;outline-offset:3px}pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px}
</style></head><body><div id="app"></div><script src="analytics.js"></script></body></html>`)
console.log(output)
