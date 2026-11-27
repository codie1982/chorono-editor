import { prepareNativeCheck } from './native-check.mjs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'

const output=path.resolve(process.argv[2]??'/tmp/chorono-mesh-skin-qa')
const result=await prepareNativeCheck({entry:'src/components/skin2d/__tests__/browser-mesh-skin.tsx',output,name:'mesh-skin',title:'Mesh skin acceptance',format:'esm'})
execFileSync('node_modules/.bin/tailwindcss',['-i','src/app/globals.css','-o',path.join(output,'skin-base.css'),'--minify'],{stdio:'pipe'})
const html=path.join(output,'mesh-skin.html')
await writeFile(html,(await readFile(html,'utf8')).replace('</head>','<link rel="stylesheet" href="skin-base.css"></head>'))
await writeFile(path.join(output,'sources.json'),JSON.stringify(result,null,2))
console.log(JSON.stringify({output,html}))
