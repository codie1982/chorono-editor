import {it,expect,vi} from 'vitest'
import {RenderClient,type Settings} from './client'
import {defaultDiffuseGI} from '../../renderSettings/giPreferences'

it('requests server GI support before capture and rejects stale versions',async()=>{
  const settings:Settings={project:'test',shader:'pbr',samples:4,width:64,height:64,frames:1,
    antiAliasing:'standard',fps:24,format:'png'}
  const send=vi.fn().mockResolvedValueOnce(Response.json({engine:'cpu-embree'}))
    .mockResolvedValueOnce(Response.json({engine:'cpu-embree',diffuseGI:{version:1,bounces:[1,2],shaders:['pbr']}}))
  const client=new RenderClient(send)
  const signal=new AbortController().signal
  await client.requireDiffuse(settings,signal)
  expect(send).not.toHaveBeenCalled()
  settings.gi={...defaultDiffuseGI}
  await expect(client.requireDiffuse(settings,signal)).rejects.toThrow(/does not support/)
  await client.requireDiffuse(settings,signal)
  expect(send.mock.calls.map(item=>item[0])).toEqual(['/capabilities','/capabilities'])
})
