import {prepareFullEditorCheck} from './native-check.mjs'
console.log(await prepareFullEditorCheck({entry:'src/lib/mesh2d/spatial25d/__tests__/browser-spatial-mesh.tsx',output:process.argv[2]??'/tmp/chorono-contact-qa',name:'spatial-mesh',title:'Chorono vertex XYZ mesh acceptance'}))
