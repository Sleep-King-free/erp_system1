// 只在内存中验证 Vue 编辑流程。所有写入请求均由替身接收。
const assert=require('node:assert/strict')
const fs=require('node:fs')
const ts=require('typescript')
const vue=require('vue')
const {parse,compileScript}=require('vue/compiler-sfc')
const source=file=>fs.readFileSync(__dirname+'/src/'+file,'utf8')
const session={user:{role:'ADMIN'}}
let tags=[{id:1,name:'扩产',category:'需求'},{id:2,name:'预算'}]
let rules=[{id:1,keyword:'扩产',tag_id:1},{id:2,keyword:'CRM',tag_id:1}]
const requests=[]
let fail=false
const api={
  async get(path){
    assert.ok(['/tags','/tag-rules'].includes(path))
    return {data:structuredClone(path==='/tags'?tags:rules)}
  },
  async request(config){
    requests.push(config)
    if(fail) throw Error('模拟请求超时')
    return {status:config.method==='DELETE'?204:200,data:{id:Number(config.url.split('/')[2])||3}}
  },
}
const modules={vue:{...vue,onMounted(){},onUnmounted(){}},'./api':{api,message:e=>e.message,useSession:()=>session}}
function compile(code){
  const result={}
  const js=ts.transpile(code,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022})
  new Function('require','exports',js)(name=>modules[name],result)
  return result
}
const logic=modules['./tagRules']=compile(source('tagRules.ts'))
const {descriptor}=parse(source('TagDictionary.vue'))
const component=compile(compileScript(descriptor,{id:'tags'}).content)
const page=component.default.setup({},{expose(){},emit(){}})
async function run(){
  assert.throws(()=>logic.dictionary(tags,[...rules,rules[0]]))
  await page.load()
  assert.equal(page.rows.value[0].count,2)
  page.query.value='需求'
  assert.equal(page.rows.value.length,1)
  page.edit(1,true)
  page.confirmation.value='1'
  await page.save()
  assert.match(page.error.value,/关联/)
  page.edit()
  page.draft.value.text=' 预算 '
  await page.save()
  assert.match(page.error.value,/同名/)
  page.draft.value.text=' 新标签 '
  await Promise.all([page.save(),page.save()])
  assert.equal(requests.length,1)
  assert.deepEqual(requests.pop(),{method:'POST',url:'/tags',data:{name:'新标签',category:null}})
  page.edit(1)
  page.draft.value.category=''
  await page.save()
  assert.deepEqual(requests.pop(),{method:'PUT',url:'/tags/1',data:{name:'扩产',category:null}})
  page.edit(2,true)
  page.confirmation.value='3'
  await page.save()
  assert.equal(requests.length,0)
  page.confirmation.value='2'
  await page.save()
  assert.deepEqual(requests.pop(),{method:'DELETE',url:'/tags/2'})
  page.switchTo('rule')
  page.sample.value='crm'
  assert.deepEqual(page.result.value,{hits:[],missing:[]})
  page.sample.value='扩产 CRM 扩产'
  assert.deepEqual(page.result.value,{hits:[{...tags[0],reasons:rules}],missing:[]})
  const shared={id:3,keyword:'扩产',tag_id:2}
  const orphan={id:4,keyword:'扩',tag_id:99}
  const empty={id:5,keyword:'',tag_id:1}
  const data=logic.dictionary(tags,[shared,...rules,orphan,empty])
  assert.deepEqual(logic.preview(data,'扩产'),{
    hits:[{...tags[0],reasons:[rules[0]]},{...tags[1],reasons:[shared]}],missing:[orphan]
  })
  assert.deepEqual(logic.preview(data,'扩'),{hits:[],missing:[orphan]})
  page.sample.value=''
  assert.deepEqual(page.result.value,{hits:[],missing:[]})
  assert.equal(requests.length,0)
  page.edit()
  Object.assign(page.draft.value,{target:1,text:'扩产'})
  await page.save()
  assert.match(page.error.value,/已关联/)
  page.draft.value.target=2
  await page.save()
  assert.deepEqual(requests.pop(),{method:'POST',url:'/tag-rules',data:{keyword:'扩产',tag_id:2}})
  page.edit(1)
  page.draft.value.text='需求'
  await page.save()
  assert.deepEqual(requests.pop(),{method:'PUT',url:'/tag-rules/1',data:{keyword:'需求',tag_id:1}})
  page.edit(2,true)
  page.confirmation.value='2'
  await page.save()
  assert.deepEqual(requests.pop(),{method:'DELETE',url:'/tag-rules/2'})
  page.edit(1)
  tags[0].name='标签已更名'
  await page.save()
  assert.match(page.error.value,/关联标签已变化/)
  tags[0].name='扩产'
  rules[0].keyword='其他管理员修改'
  await page.save()
  assert.match(page.error.value,/变化/)
  assert.equal(requests.length,0)
  await page.load()
  page.edit(1)
  page.draft.value.text='模拟超时'
  fail=true
  await page.save()
  assert.equal(page.ready.value,false)
  await page.save()
  assert.equal(requests.length,1)
  session.user.role='SALES'
  await page.load()
  assert.match(page.error.value,/仅管理员/)
  assert.equal(page.ready.value,false)
  console.log('PASS tags: search, preview, payloads, duplicate, confirmation, relations, concurrent edits, timeout, role')
}
run().catch(e=>{console.error(e);process.exitCode=1})
