// 在内存中驱动客户列表，编辑和删除只模拟保存后的列表响应。
const assert=require('node:assert/strict')
const fs=require('node:fs')
const ts=require('typescript')
const vue=require('vue')
const {parse,compileScript,compileTemplate}=require('vue/compiler-sfc')
const source=fs.readFileSync(__dirname+'/src/Customers.vue','utf8')
const {descriptor}=parse(source)
const script=compileScript(descriptor,{id:'customers'})
const js=ts.transpile(script.content,{
  module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022
})
const client=(id,owner_id)=>({id,owner_id,name:'模拟客户'+id,importance_level:'VIP'})
const other=client(90,2)
let data=[...Array.from({length:12},(_,i)=>client(i+1,1)),other]
let fail=false
const api={async get(path){
  assert.equal(path,'/customers')
  if(fail) throw Error('模拟断网')
  return {data:structuredClone(data)}
}}
const modules={
  vue:{...vue,onMounted(){}},
  '@element-plus/icons-vue':require('@element-plus/icons-vue'),
  './api':{api,message:e=>e.message},
  'element-plus':{ElMessage:{success(){}}}
}
const output={}
new Function('require','exports',js)(name=>modules[name]||{},output)
const page=output.default.setup({},{expose(){}})

async function renderList(){
  const {code,errors}=compileTemplate({
    source:descriptor.template.content,filename:'Customers.vue',id:'customers',
    compilerOptions:{bindingMetadata:script.bindings,expressionPlugins:['typescript']}
  })
  assert.deepEqual(errors,[])
  const template={}
  const compiled=ts.transpile(code,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022})
  new Function('require','exports',compiled)(require,template)
  const app=vue.createSSRApp({setup:()=>page,render:template.render})
  for(const name of ['button','alert','skeleton','input','empty','pagination','select','option']){
    app.component('el-'+name,{inheritAttrs:false,setup(_,ctx){
      return ()=>ctx.attrs.description||ctx.attrs.label||ctx.slots.default?.()
    }})
  }
  return require('vue/server-renderer').renderToString(app)
}

async function run(){
  await page.load()
  page.showCustomers(1)
  page.q.value='模拟'
  page.vip.value=true
  await vue.nextTick()
  page.page.value=2
  async function verify(count,number){
    await vue.nextTick()
    assert.equal(page.owner.value,1)
    assert.equal(page.q.value,'模拟')
    assert.equal(page.vip.value,true)
    assert.equal(page.page.value,number)
    assert.equal(page.results.value.length,count)
    assert.ok(page.results.value.every(c=>c.owner_id===1))
  }
  await page.load()
  await verify(12,2)
  page.editor.value={customer:page.results.value[11]}
  data[11].importance_level='普通'
  await page.saved('已更新')
  await verify(11,2)
  page.editor.value={customer:page.results.value[10]}
  data=data.filter(c=>c.id!==11)
  await page.saved('已删除')
  await verify(10,1)
  fail=true
  await page.load()
  assert.equal(page.error.value,'模拟断网')
  fail=false
  data=[other]
  await page.load()
  await verify(0,1)
  assert.equal(page.emptyOwner.value,true)
  assert.deepEqual(page.owners.value.map(o=>o.id),[2])
  const html=await renderList()
  assert.match(html,/该业务员名下已无客户/)
  assert.match(html,/业务员 #1（0 位客户）/)
  assert.doesNotMatch(html,/模拟客户90/)
  data=[other,client(91,1)]
  await page.load()
  await verify(1,1)
  assert.equal(page.emptyOwner.value,false)
  page.editor.value={}
  await page.saved('已新增')
  assert.equal(page.owner.value,undefined)
  assert.equal(page.vip.value,false)
  assert.equal(page.q.value,'')
  assert.equal(page.results.value.length,2)
  assert.match(await renderList(),/模拟客户90/)
  console.log('PASS customers: filters, pagination, retry, empty owner, recovery, create')
}
run().catch(e=>{console.error(e);process.exitCode=1})
