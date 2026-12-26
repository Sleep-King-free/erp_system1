// 虚构分页响应，验证客户详情在列表变化和网络中断后的恢复。
const assert=require('node:assert/strict')
const fs=require('node:fs')
const ts=require('typescript')
const vue=require('vue')
const {parse,compileScript}=require('vue/compiler-sfc')
const source=fs.readFileSync(__dirname+'/src/Detail.vue','utf8')
const script=compileScript(parse(source).descriptor,{id:'detail'})
const js=ts.transpile(script.content,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022})
const requests=[]
let reply
const api={async get(path,{params}){
  if(path==='/chat-records'){
    assert.equal(params.customer_id,7)
    return {data:[{customer_id:7,id:1,content:'模拟报价'}]}
  }
  assert.equal(path,'/customers/7/orders')
  assert.equal(params.page_size,20)
  requests.push(params.page)
  if(reply instanceof Error) throw reply
  return {data:reply}
}}
const modules={vue:{...vue,onMounted(){}},'./api':{api,message:e=>e.message}}
const output={}
new Function('require','exports',js)(name=>modules[name],output)
function detail(){
  return output.default.setup({customer:{id:7}},{expose(){},emit(){}})
}
function batch(page,total){
  const count=Math.min(20,total-(page-1)*20)
  return {page,page_size:20,total,items:Array.from({length:count},(_,i)=>({
    id:total-(page-1)*20-i,customer_id:7,amount:'10.00',order_date:'2026-01-01',sales_id:1
  }))}
}
async function run(){
  const view=detail()
  reply=batch(1,21)
  await Promise.all([view.readOrders(),view.readOrders(),view.readChat()])
  assert.deepEqual(requests,[1])
  view.keyword.value='报价'
  reply=new Error('模拟断网')
  await view.readOrders()
  assert.equal(view.orderError.value,'模拟断网')
  assert.equal(view.orders.value.length,20)
  reply=batch(2,21)
  reply.items[0].customer_id=8
  await view.readOrders()
  assert.match(view.orderError.value,/不匹配/)
  assert.equal(view.orders.value.length,20)
  reply=batch(2,21)
  await view.readOrders()
  await view.readOrders()
  assert.deepEqual(requests,[1,2,2,2])
  assert.equal(view.orders.value.length,21)
  assert.equal(view.orderError.value,'')

  for(const invalid of [batch(2,22),batch(2,20),{...batch(2,21),items:[]},
    {...batch(2,21),items:[batch(1,21).items[0]]}]){
    const page=detail()
    await page.readChat()
    page.keyword.value='报价'
    reply=batch(1,21)
    await page.readOrders()
    reply=invalid
    await page.readOrders()
    assert.match(page.orderError.value,/第一页/)
    assert.equal(page.orders.value.length,0)
    assert.equal(page.total.value,0)
    reply=batch(1,3)
    await page.readOrders()
    assert.deepEqual(requests.slice(-3),[1,2,1])
    assert.equal(page.orderError.value,'')
    assert.deepEqual(page.orders.value.map(o=>o.id),[3,2,1])
    assert.equal(page.keyword.value,'报价')
    assert.equal(page.visibleChats.value[0].content,'模拟报价')
  }
  const empty=detail()
  reply=batch(1,0)
  await empty.readOrders()
  assert.equal(empty.orderError.value,'')
  assert.equal(empty.total.value,0)
  console.log('PASS detail: retry, duplicate, missing rows, total changes, customer isolation, chat state')
}
run().catch(e=>{console.error(e);process.exitCode=1})
