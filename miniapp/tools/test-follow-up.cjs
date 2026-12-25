const assert = require('node:assert/strict');
const createDetail = require('../utils/customer-detail');
const { clearToken, setToken } = require('../utils/request');
let token = 'fixture', failure = 0, calls = 0;
global.wx = {
  getStorageSync: () => token,
  setStorageSync(key, value) { assert.equal(key, 'erp_token'); token = value; },
  removeStorageSync(key) { assert.equal(key, 'erp_token'); token = ''; },
  showModal: o => o.success({confirm:true}),
};
async function request({url}) {
  calls++;
  if (url.endsWith('/orders')) return { items:[], total:0, page:1, page_size:20 };
  if (url.startsWith('/customers/')) {
    if (failure) throw Object.assign(Error('模拟请求失败'), {statusCode:failure});
    return {id:Number(url.split('/').pop()),name:'模拟客户'};
  }
  if (url === '/chat-records') return [];
  assert.equal(url, '/reports/analyze/1');
  return {id:3,customer_id:1,version:2,action_suggestions:'预约演示',fields:[]};
}
const event = (dataset, value) => ({currentTarget:{dataset},detail:{value}});
async function open(id) {
  const page = createDetail(request, wx);
  page.setData = patch => Object.assign(page.data, patch);
  await page.onLoad({id});
  page.selectPane(event({tab:'follow'}));
  return page;
}
async function run() {
  let page = await open(1);
  const edit = (field,value) => page.editFollow(event({field},value));
  edit('content','原草稿');
  page.selectPane(event({tab:'report'}));
  await page.generateReport();
  const before = calls;
  page.followAdvice();
  assert.equal(page.data.followOpen,true);
  assert.equal(page.data.followDraft.content,'原草稿');
  assert.equal(page.data.followDraft.advice,'预约演示');
  edit('content','  ');
  page.saveFollow();
  assert.equal(page.data.followRows.length,0);
  edit('content','已约定周四演示');
  edit('date','2099-02-29');
  page.saveFollow();
  assert.match(page.data.followError,/同时/);
  edit('time','14:30');
  page.saveFollow();
  assert.match(page.data.followError,/有效/);
  edit('date','2020-01-01');
  page.saveFollow();
  assert.equal(page.data.followRows.length,0);
  edit('date','2099-02-28');
  page.saveFollow();
  page.saveFollow();
  assert.equal(page.data.followRows.length,1);
  assert.equal(page.data.followRows[0].next,'2099-02-28 14:30');
  assert.equal(page.data.followRows[0].version,2);
  edit('content','已发资料');
  page.saveFollow();
  assert.equal(page.data.followRows[0].content,'已发资料');
  assert.equal(page.data.followRows[0].version,0);
  assert.equal(calls,before);
  edit('content','待补充');
  await page.selectPane(event({tab:'chat'}));
  assert.equal(page.data.followOpen,false);
  assert.equal(page.data.draft,'');
  page.onUnload();
  assert.equal((await open(2)).data.followRows.length,0);
  failure = 503;
  assert.equal((await open(1)).data.followDraft,null);
  failure = 0;
  page = await open(1);
  assert.equal(page.data.followDraft.content,'待补充');
  assert.equal(page.data.followRows.length,2);
  const turn = step => page.turnFollow(event({step}));
  const search = value => page.searchFollow(event({},value));
  const countBefore = calls;
  for (let i = 0; i < 21; i++) {
    edit('content', 'CRM' + i + '跟'.repeat(990));
    page.saveFollow();
    assert.ok(page.data.followRows.length <= 10);
  }
  assert.equal(page.data.followCount,23);
  edit('content','本页的草稿');
  turn('1');
  turn(1);
  turn(1);
  assert.equal(page.data.followPage,3);
  assert.deepEqual(page.data.followRows.map(r=>r.id),[3,2,1]);
  search(' crm ');
  assert.equal(page.data.followPage,1);
  assert.equal(page.data.followMatches,21);
  search('2099-02-28');
  assert.deepEqual(page.data.followRows.map(r=>r.id),[1]);
  search('不存在');
  assert.equal(page.data.followMatches,0);
  assert.equal(page.data.followDraft.content,'本页的草稿');
  page.saveFollow();
  assert.equal(page.data.followQuery,'');
  assert.equal(page.data.followRows[0].id,24);
  assert.equal(calls,countBefore);
  failure = 403;
  await open(1);
  failure = 0;
  page = await open(1);
  assert.equal(page.data.followRows.length,0);
  edit('content','模拟内部备注');
  clearToken();
  setToken('fixture');
  assert.equal((await open(1)).data.followDraft.content,'');
  token = 'other';
  page.saveFollow();
  assert.match(page.data.followError,/登录状态/);
  console.log('PASS follow-up: advice, dates, draft, timeline, no uploads, retry, access and account isolation');
}
run().catch(error => { console.error(error); process.exitCode=1; });
