// 单据编辑回归，所有请求均在内存中模拟。
const assert=require('node:assert/strict')
const fs=require('node:fs')
const ts=require('typescript')
const vue=require('vue')
const {parse,compileScript}=require('vue/compiler-sfc')
const source=name=>fs.readFileSync(__dirname+'/src/'+name,'utf8')
const session={user:{role:'ADMIN'}}
const record={id:7,revision:'v1',document_type:'销售单',partner_name:'模拟单位',
  document_no:null,document_date:null,total_amount:'16.00',status:'PENDING',
  remark:null,items:[{id:1}],line_notes:{}}
const requests=[],events=[]
let failure=0
const api={
  async get(){return {data:structuredClone(record)}},
  async put(url,body,options){
    requests.push({url,body,options})
    if(failure) throw {isAxiosError:true,response:{status:failure}}
    return {data:{...record,...body,revision:'v2'}}
  }
}
const modules={vue:{...vue,onMounted(){},onUnmounted(){}},axios:require('axios'),
  './api':{api,message:e=>e.message,useSession:()=>session}}
function compile(code){
  const out={}
  const js=ts.transpile(code,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022})
  new Function('require','exports',js)(name=>modules[name],out)
  return out
}
const logic=modules['./documents']=compile(source('documents.ts'))
const {descriptor}=parse(source('DocumentReview.vue'))
const component=compile(compileScript(descriptor,{id:'document'}).content)
const page=component.default.setup({id:7,edit:true},{expose(){},emit:e=>events.push(e)})

async function run(){
  await page.read()
  const draft=page.draft.value
  for(const patch of [{document_date:'2025-02-29'},{partner_name:' '},{status:'BAD'},
    {total_amount:'-1'},{total_amount:'1.222'},{total_amount:'1e6'},{total_amount:'1000000000000'}]){
    assert.throws(()=>logic.documentPayload({...draft,...patch}))
  }
  assert.equal(logic.documentPayload({...draft,total_amount:''}).total_amount,null)
  session.user.role='SALES'
  await page.save()
  assert.equal(requests.length,0)
  session.user.role='ADMIN'
  Object.assign(draft,{total_amount:'0.00',document_date:'2024-02-29',status:'CONFIRMED'})
  await Promise.all([page.save(),page.save()])
  assert.equal(requests.length,1)
  assert.deepEqual(requests[0],{url:'/admin/documents/7',options:{params:{revision:'v1'}},
    body:{document_type:'销售单',partner_name:'模拟单位',document_no:null,
      document_date:'2024-02-29',total_amount:'0.00',status:'CONFIRMED',remark:null}})
  assert.equal(page.doc.value.revision,'v2')
  assert.equal(page.draft.value,undefined)
  assert.deepEqual(events,['refresh'])
  page.start()
  failure=409
  await page.save()
  assert.match(page.issue.value,/单号/)
  assert.equal(page.blocked.value,false)
  for(failure of [412,504]){
    await page.read(true)
    page.draft.value.remark='待保留'
    const before=requests.length
    await page.save()
    await page.save()
    assert.equal(requests.length,before+1)
    assert.equal(page.blocked.value,true)
    assert.equal(page.draft.value.remark,'待保留')
    assert.match(page.issue.value,/重新读取/)
  }
  console.log('PASS documents: validation, role, payload, double click, conflicts, timeout')
}
run().catch(e=>{console.error(e);process.exitCode=1})
