// Node 模拟原生页面和组件生命周期，网络只返回虚构记录。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const fixture = require('../utils/demo-ledger');
const createDetail = require('../utils/customer-detail');
const event = dataset => ({currentTarget:{dataset}});
const input = value => ({detail:{value}});
const tick = () => new Promise(resolve => setImmediate(resolve));
let route, token='A', panel, contacts=[1,2], stored=[], release;
const wx = {
  getWindowInfo:()=>({windowWidth:390}),
  navigateTo:({url})=>{route=url;}, showToast() {},
};
async function request({url, data, method}) {
  if (url==='/customers') return contacts.map(id=>({id,name:'客户'+id}));
  if (url.endsWith('/orders')) return {items:[],page:1,page_size:20,total:0};
  if (url==='/chat-records') {
    if (method==='POST') {
      const row={...data,id:10};
      stored.push(row);
      return row;
    }
    return stored.filter(r=>r.customer_id===data.customer_id);
  }
  if (url==='/customers/1' && release===null) return new Promise(resolve=>{release=resolve;});
  if (url.startsWith('/customers/')) {
    const id=Number(url.split('/').pop());
    return {id,name:'客户'+id,...data};
  }
  throw Error('不应访问 '+url);
}
function load(file) {
  let definition;
  const register = value => {definition=value;};
  vm.runInNewContext(fs.readFileSync(path.join(root,file+'.js'),'utf8'), {
    wx,Page:register,Component:register,
    require(name) {
      if(name.endsWith('/request')) return {request,getToken:()=>token};
      if(name.endsWith('/demo-ledger')) return fixture;
      if(name.endsWith('/customer-detail')) return createDetail;
      throw Error(name);
    },
  });
  definition.setData = patch => Object.assign(definition.data,patch);
  return definition;
}
function mount(list) {
  const c=load('components/conversation/conversation');
  Object.assign(c,c.methods);
  c.data.session=list.data.panels[0];
  c.triggerEvent=(_,detail)=>list.panelUpdated({detail});
  c.lifetimes.attached.call(c);
  return c;
}

(async()=>{
  const docs=load('pages/list/list');
  docs.openLedger();
  assert.equal(route,'/pages/ledger/ledger');
  const ledger=load('pages/ledger/ledger');
  ledger.onLoad();
  assert.equal(ledger.data.rows.length,6);
  assert.equal(ledger.data.total,'5,247.00');
  ledger.search(input('青禾'));
  assert.equal(ledger.data.rows.length,2);
  ledger.movements(event({code:'M01'}));
  assert.equal(ledger.data.rows.reduce((n,row)=>n+row.delta,0),40);
  ledger.changeTab(event({tab:1}));
  assert.equal(ledger.data.rows.length,8);
  ledger.search(input('待发货'));
  assert.equal(ledger.data.rows[0].lines[0].remaining,6);
  ledger.toggle(event({code:'SO008'}));
  assert.equal(ledger.data.expanded,'SO008');
  ledger.movements(event({code:'SO006'}));
  assert.equal(ledger.data.rows.length,3);
  ledger.clear();
  assert.equal(ledger.data.rows.length,18);
  ledger.search(input('不存在'));
  assert.equal(ledger.data.rows.length,0);
  console.log('PASS ledger: entry, supplier search, stock, orders, pending delivery, movements');

  const list=load('pages/customers/customers');
  list.selectComponent=()=>panel;
  const select=id=>list.goCustomer(event({id}));
  const resize=windowWidth=>list.onResize({size:{windowWidth}});
  await list.onShow();
  select(1);
  assert.match(route,/customer-detail\?id=1&view=chat/);
  route='';
  resize(760);
  release=null;
  select(1);
  assert.equal(route,'');
  const first=panel=mount(list);
  select(2);
  select(1);
  assert.equal(list.data.selectedId,2,'组件挂载前不能把旧草稿存入新客户');
  first.lifetimes.detached.call(first);
  panel=mount(list);
  release({id:1,name:'迟到的结果'});
  await tick();
  assert.equal(panel.data.customer.name,'客户2');
  assert.equal(first.data.customer,null);
  panel.editChat(input('乙的草稿'));
  panel.data.importing=true;
  select(1);
  assert.equal(list.data.selectedId,2);
  panel.data.importing=false;
  select(1);
  panel=mount(list);
  await tick();
  assert.equal(panel.data.draft,'');
  await panel.changeLevel(event({level:'VIP'}));
  assert.equal(list.data.visible.find(r=>r.id===1).vip,true);
  panel.editChat(input('销售：明天发货'));
  await panel.saveChat();
  assert.equal(list.data.visible[0].preview,'销售：明天发货');
  select(2);
  panel=mount(list);
  await tick();
  assert.equal(panel.data.draft,'乙的草稿');
  resize(390);
  assert.equal(list.data.wide,false);
  assert.equal(list.data.selectedId,2);
  list.closePanel();
  select(2);
  assert.equal(list.data.panels[0].draft,'乙的草稿');
  contacts=[1];
  await list.loadCustomers();
  assert.equal(list.data.selectedId,0);
  assert.equal(list.drafts.size,0);
  resize(1024);
  select(1);
  panel=mount(list);
  await tick();
  panel.editChat(input('账号A'));
  token='B';
  await list.loadCustomers();
  assert.equal(list.data.panels.length,0);
  select(1);
  assert.equal(list.data.panels[0].draft,'');
  console.log('PASS split: phone, 760/1024, late response, draft isolation, VIP, save, resize, reassignment, login change');
})().catch(e=>{console.error(e);process.exitCode=1;});
