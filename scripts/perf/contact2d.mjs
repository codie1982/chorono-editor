import {prepareFullEditorCheck} from './native-check.mjs'
console.log(await prepareFullEditorCheck({entry:'src/lib/rig2d/contact2d/__tests__/browser-contact.tsx',output:process.argv[2]??'/tmp/chorono-contact-qa',name:'contact',title:'Chorono foot contact acceptance'}))
