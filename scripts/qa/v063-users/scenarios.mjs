import {join,relative} from 'node:path'
import {readFile,realpath,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {desktop,out} from './desktop.mjs'
const suites=['guides','path','mesh','canvas','points']
const safe=err=>String(err?.message??err).replace(/(readToken|token|authorization)\W+[^\s,]*/gi,'[private]').slice(0,500)
/** Record outcomes only, never transport credentials or access tokens. */
for(const group of suites){
  if (process.argv[2] && group!==process.argv[2]) continue
  const suite=(await import('./'+group+'.mjs'))[group]
  const results=[]
  try {
    await desktop(group,async({call,first,page,profile})=>{
      assert.equal(first.scene.layers.length,0)
      const read=()=>call('get_scene',{})
      const snapshot=async()=> (await read()).scene
      /** Read fresh state for each source mutation. Never replay an old grant after a conflict. */
      const write=async(name,args={})=>{
        const {revision:expectedRevision,readToken}=await read()
        return call(name,{...args,expectedRevision,readToken})
      }
      const batch=actions=>write('batch_actions',{actions})
      const test=async(id,title,exercise)=>{
        try {
          const evidence=await exercise()
          results.push({id,title,pass:true,evidence})
          console.log('PASS',id,title,JSON.stringify(evidence)?.slice(0,170)??'')
        }catch(err){
          results.push({id,title,pass:false,error:safe(err)})
          console.log('FAIL',id,title,safe(err))
          process.exitCode=1
        }
      }
      const png=async(name,args={})=>{
        const image=await call('render_preview',{width:640,timeMs:0,...args})
        assert.equal(image.mimeType,'image/png')
        const buf=Buffer.from(image.data,'base64')
        await writeFile(join(out,name+'.png'),buf)
        return image.data
      }
      /** Check a specific rejection and require unchanged source, revision and document. */
      const reject=async(operation,reason)=>{
        const before=await read()
        let failure
        try{await operation()}catch(err){failure=err}
        assert.ok(failure,'Expected rejection')
        assert.match(failure.message,reason)
        const after=await read()
        assert.equal(after.documentEpoch,before.documentEpoch)
        assert.equal(after.revision,before.revision)
        assert.deepEqual(after.scene,before.scene)
        return safe(failure).slice(0,150)
      }
      /** Execute only the exact isolated QuickJS plan authorized at the dry-run revision. */
      const script=async code=>{
        const current=await read()
        const plan=await write('run_script',{code,dryRun:true})
        assert.ok(plan.planId&&plan.readToken)
        const after=await read()
        assert.equal(after.revision,current.revision)
        assert.equal(after.documentEpoch,current.documentEpoch)
        assert.deepEqual(after.scene,current.scene)
        await call('apply_script_plan',{planId:plan.planId,expectedRevision:plan.revision,readToken:plan.readToken})
      }
      /** Save under the disposable profile. Add a sentinel before reload so a no-op cannot pass. */
      const portable=async(id,select,expectedRuntimeError)=>{
        await test(id,'Proje doğrulama, taşınabilir kayıt ve yeniden açma',async()=>{
          const before=await snapshot(),val=await call('validate_scene',{})
          console.log('Validation',group,val.valid,JSON.stringify(val.errors??val.warnings)?.slice(0,300))
          const name='QA-'+group
          const file=await call('save_project',{name})
          const location=await realpath(file.path)
          assert.ok(!relative(await realpath(profile),location).startsWith('..'))
          const data=await readFile(location,'utf8'), project=JSON.parse(data)
          assert.ok(!project.assets?.some(a=>a.url?.startsWith('blob:')))
          assert.deepEqual(select(project),select(before))
          await writeFile(join(out,name+'.chorono.json'),data)
          const temp=(await write('create_layer',{kind:'rect'})).addedLayerIds[0]
          assert.ok((await snapshot()).layers.some(l=>l.id===temp))
          await write('load_project',{name})
          const reopened=await snapshot()
          assert.ok(!reopened.layers.some(l=>l.id===temp))
          assert.deepEqual(select(reopened),select(before))
          if(expectedRuntimeError){
            assert.equal(val.valid,false)
            assert.equal(val.errors.length,1)
            assert.match(val.errors[0],expectedRuntimeError)
          } else assert.ok(val.valid,JSON.stringify(val.errors)?.slice(0,160))
          return {file:name+'.chorono.json',runtime:val.valid,errors:val.errors??[],warnings:val.warnings??[],bytes:Buffer.byteLength(data)}
        })
      }
      await suite({test,read,snapshot,call,write,batch,png,reject,script,portable,page,first})
    })
  }catch(err){
    console.log('ERROR',group,safe(err),err.stack?.split('\n').find(l=>l.includes('.mjs:'))?.slice(0,200))
    results.push({id:group+'-execution',pass:false,error:safe(err)})
    process.exitCode=1
  }finally{
    await writeFile(join(out,group+'-results.json'),JSON.stringify(results,null,2))
  }
}
