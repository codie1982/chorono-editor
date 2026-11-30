import {prepareFullEditorCheck} from './native-check.mjs'
console.log(await prepareFullEditorCheck({entry:'src/components/imageEditor/__tests__/browser-texture.tsx',output:process.argv[2]??'/tmp/chorono-texture-qa',name:'texture',title:'Chorono Texture Mode acceptance'}))
