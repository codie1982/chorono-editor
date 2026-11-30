import {prepareFullEditorCheck} from './native-check.mjs'
console.log(await prepareFullEditorCheck({entry:'src/lib/rig2d/strand2d/__tests__/browser-strand.tsx',output:process.argv[2]??'/tmp/chorono-contact-qa',name:'strand',title:'Chorono automatic bone wind acceptance'}))
