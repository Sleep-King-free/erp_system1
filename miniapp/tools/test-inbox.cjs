// 本地模拟，不读取客户数据库。
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const assert = require('node:assert/strict');
let concurrent = 0, peak = 0, opened = '', count = 5;
const content = '【模拟数据】\n客户：有货吗？\n销售：有货。';
async function request({url, data}) {
  if (url === '/customers') return Array.from({length:count}, (_,i)=>({
    id:i+1, name:'【模拟数据】订单演示'+(i+1), contact:'姓名'+(i+1),
    importance_level:i===0?'VIP':'普通'
  }));
  if (url === '/customers/1') return {id:1,name:'甲'};
  if (url.endsWith('/orders')) return {items:[],total:0,page:1,page_size:20};
  const id = data.customer_id;
  peak = Math.max(peak, ++concurrent);
  await new Promise(resolve=>setTimeout(resolve,4));
  concurrent--;
  if (id===3) throw Error('offline');
  if (id===4) return [{customer_id:1,content:'别人的记录',id:18}];
  if (id>4) return [];
  return [{customer_id:id,content,id,occurred_at:'2026-12-20T12:12:00',channel:'TXT导入'}];
}
function load(name) {
  let page;
  const base=path.join(__dirname,'../pages',name,name);
  vm.runInNewContext(fs.readFileSync(base+'.js','utf8'),{
    Page:p=>{page=p;}, require:name=>name.endsWith('/customer-detail') ? require('../utils/customer-detail') : ({request,getToken:()=> 'mock'}),
    wx:{navigateTo:e=>{opened=e.url;}}
  });
  page.setData=patch=>Object.assign(page.data,patch);
  for(const [,handler] of fs.readFileSync(base+'.wxml','utf8').matchAll(/bind(?:tap|input)="(\w+)"/g))
    assert.equal(typeof page[handler],'function',handler);
  return page;
}
(async()=>{
  const list=load('customers');
  await list.onShow();
  const rows=list.data.visible;
  assert.equal(rows.length,5);
  assert.equal(rows[0].id,2);
  assert.equal(rows[0].preview,'销售：有货。');
  assert.notEqual(rows[0].initial,rows[1].initial);
  assert.equal(list.data.failed,2);
  assert.equal(rows[4].state,'empty');
  assert(!JSON.stringify(rows).includes('别人的记录'));
  list.setScope({currentTarget:{dataset:{scope:'vip'}}});
  assert.equal(list.data.visible.length,1);
  list.onSearch({detail:{value:'姓名2'}});
  assert.equal(list.data.visible.length,0);
  list.clearSearch();
  list.goCustomer({currentTarget:{dataset:{id:1}}});
  assert(opened.endsWith('id=1&view=chat'));
  count=23; await list.onShow(); assert.equal(list.data.pending,3);
  await list.morePreviews(); assert.equal(list.data.pending,0);assert(peak<=3);
  const detail=load('customer-detail');
  await detail.onLoad({id:'1',view:'chat'});
  await new Promise(r=>setTimeout(r,20));
  assert.equal(detail.data.visibleChats[0].lines.map(l=>l.role).join(','),'note,client,sales');
  assert.equal(detail.data.visibleChats[0].content,content);
  detail.editChat({detail:{value:'未提交'}});
  detail.selectPane({currentTarget:{dataset:{tab:'profile'}}});
  assert(!detail.data.chatOpen);
  await detail.selectPane({currentTarget:{dataset:{tab:'chat'}}});
  assert.equal(detail.data.draft,'未提交');
  console.log('PASS preview, sorting, VIP, search, bounded requests, isolation, roles and draft');
})().catch(e=>{console.error(e);process.exitCode=1});
