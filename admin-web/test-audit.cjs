// 用 Vue 编译后的页面逻辑验证只读列表，不连接业务服务。
const assert=require('node:assert/strict')
const fs=require('node:fs')
const vue=require('vue')
const ts=require('typescript')
const {parse,compileScript,compileTemplate}=require('vue/compiler-sfc')
const source=fs.readFileSync(__dirname+'/src/AuditTasks.vue','utf8')
const {descriptor}=parse(source)
const script=compileScript(descriptor,{id:'audit'})
assert.deepEqual(compileTemplate({id:'audit',filename:'AuditTasks.vue',source:descriptor.template.content}).errors,[])
const js=ts.transpile(script.content,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022})
const session={user:{role:'ADMIN'}}
const task=id=>({id,report_id:100+id,status:'PENDING',remark:null})
let data=Array.from({length:23},(_,i)=>task(23-i)), calls=0, late
const api={async get(path){
  calls++
  assert.equal(path,'/audit/tasks')
  if(data==='slow') return new Promise(resolve=>{late=resolve})
  if(data==='failed') throw Error('服务异常')
  return {data}
}}
const libraries={
  vue:{...vue,onMounted(){},onUnmounted(){}},
  './api':{api,message:e=>e.message,useSession:()=>session},
  '@element-plus/icons-vue':{},
}
const component={}
new Function('require','exports',js)(id=>libraries[id],component)
const page=component.default.setup({},{expose(){}})
async function run(){
  await page.load()
  assert.equal(page.visible.value.length,10)
  assert.equal(page.visible.value[0].id,1)
  page.page.value=3
  assert.equal(page.visible.value.length,3)
  page.newest.value=true
  await vue.nextTick()
  assert.equal(page.page.value,1)
  assert.equal(page.visible.value[0].id,23)
  page.query.value='# 112'
  assert.deepEqual(page.visible.value.map(t=>t.id),[12])
  page.query.value='999'
  assert.equal(page.visible.value.length,0)
  page.query.value=''
  await vue.nextTick()
  page.page.value=3
  data=[task(2)]
  await page.load()
  assert.equal(page.page.value,1)
  data='slow'
  const old=page.load()
  data=[task(3)]
  await page.load()
  late({data:[task(9)]})
  await old
  assert.equal(page.rows.value[0].id,3)
  for(data of [[task(1),task(1)],[task(0)],[{...task(3),status:'REJECTED'}],null,'failed']){
    await page.load()
    assert.ok(page.error.value)
    assert.equal(page.rows.value.length,0)
  }
  data=[]
  await page.load()
  assert.equal(page.error.value,'')
  const before=calls
  session.user={role:'SALES'}
  await page.load()
  assert.equal(calls,before)
  assert.match(page.error.value,/管理员/)
  console.log('PASS audit list: role, search, sort, paging, refresh, empty, errors, late response')
}
run().catch(error=>{console.error(error);process.exitCode=1})
