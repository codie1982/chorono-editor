const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID, createHash } = require('node:crypto')
const { mkdtemp, readFile, readdir, rm } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { renderBridge } = require('../render.cjs')

const job = randomUUID()
const frame = Buffer.from('89504e470d0a1a0a','hex')
const hash = createHash('sha256').update(frame).digest('hex')
const png = { name:'frame_000000.png',bytes:frame.length,sha256:hash }
const account = { epoch:() => 0, state:() => ({profile:{id:'one'}}),
  async request(path, options, owner) {
    assert.equal(owner,'one')
    assert.ok(path.startsWith('/render/'))
    assert.equal(options.headers.Authorization,undefined)
    return new Response(path === '/render/events' ? 'event: render.ready\n\n' : frame)
  } }

test('IPC rejects arbitrary endpoints, account changes and path traversal',async () => {
  const { commands } = renderBridge(account)
  const read = (path,owner = 'one') => commands.renderRequest(owner,{id:randomUUID(),method:'GET',path})
  for (const path of ['https://example.org','/cms/render/usage','/jobs/../me','/jobs/'+job+'/artifacts/../../test','/events?token=secret'])
    await assert.rejects(read(path),/Invalid render/)
  await assert.rejects(read('/jobs','other'),/account changed/)
  const id = randomUUID()
  await commands.renderRequest('one',{id,method:'GET',path:'/events'})
  assert.match(new TextDecoder().decode(await commands.renderRead(id)),/render.ready/)
  assert.equal(await commands.renderRead(id),undefined)
  await assert.rejects(commands.renderRead(id),/closed/)
})

test('only publishes checked artifacts and sequential PNGs to per-job directories',async t => {
  const root = await mkdtemp(join(tmpdir(),'render-save-'))
  t.after(() => rm(root,{recursive:true,force:true}))
  let folder
  const { commands } = renderBridge(account,() => root,dir => {folder=dir})
  const load = (suffix,artifact) => commands.renderRequest('one',{id:randomUUID(),method:'GET',path:'/jobs/'+job+suffix,artifact,saveFrame:true})
  const path = '/artifacts/' + png.name
  await assert.rejects(load(path,{...png,sha256:'0'.repeat(64)}),/verification/)
  await commands.renderReveal('one',job)
  assert.deepEqual(await readdir(folder),[])
  assert.deepEqual(Buffer.from((await load(path,png)).bytes),frame)
  assert.deepEqual(Buffer.from((await load('/frames/1')).bytes),frame)
  assert.deepEqual(await readFile(join(folder,'frame_000001.png')),frame)
  assert.deepEqual(Buffer.from((await load(path,png)).bytes),frame)
  assert.deepEqual((await readdir(folder)).sort(),[png.name,'frame_000001.png'])
})
