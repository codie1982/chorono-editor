import assert from 'node:assert/strict'
import { createHash,createPublicKey,verify } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readFile,stat } from 'node:fs/promises'
const key=createPublicKey({key:Buffer.from('MCowBQYDK2VwAyEAf2bCRHR/2KJILMKvCmajNStDUZQHnemMdP+Mg8dnF3s=','base64'),format:'der',type:'spki'})
const [target,dir]=process.argv.slice(2)
const suffix={'windows-x64':'windows-x64.zip','linux-x64':'ubuntu-x64.deb'}[target]
assert(suffix)
const name='Chorono-Editor-0.6.3-'+suffix
const file=dir+'/'+name
const envelope=JSON.parse(await readFile(file+'.manifest.json','utf8'))
assert(verify(null,Buffer.from(envelope.payload),key,Buffer.from(envelope.signature,'base64')))
const sha512=createHash('sha512'),sha256=createHash('sha256')
for await(const chunk of createReadStream(file)) { sha512.update(chunk);sha256.update(chunk) }
const artifact={url:'https://cdn.chorono.com/releases/0.6.3/'+name,size:(await stat(file)).size,sha512:sha512.digest('base64')}
assert.deepEqual(JSON.parse(envelope.payload),{schema:1,product:'chorono-editor',channel:'stable',target,version:'0.6.3',artifact})
console.log(JSON.stringify({target,name,size:artifact.size,sha256:sha256.digest('hex'),signature:'verified'}))
