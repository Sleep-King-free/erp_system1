// 模拟慢请求和页面重建，仅使用虚构记录。
const assert = require('node:assert/strict');
const createDetail = require('../utils/customer-detail');
const { clearToken, setToken } = require('../utils/request');
let token = 'mock', calls = 0, confirmations = 0, denied = false, resolve, reject;
global.wx = {
  getStorageSync: () => token,
  removeStorageSync() { token = ''; },
  setStorageSync(key, value) { token = value; },
  showModal(options) { confirmations++; options.success({ confirm: true }); },
  showToast() {},
};
async function request({ url, method }) {
  if (url.endsWith('/orders')) return { items: [], total: 0, page: 1, page_size: 20 };
  if (url === '/chat-records') return method ? { id: 1, customer_id: 7 } : [];
  if (url.startsWith('/customers/')) {
    if (denied) throw Error('无权访问');
    return { id: Number(url.split('/').pop()), name: '模拟客户' };
  }
  assert.equal(url, '/reports/analyze/7');
  calls++;
  return new Promise((ok, fail) => { resolve = ok; reject = fail; });
}
const tab = (page, tab) => page.selectPane({ currentTarget: { dataset: { tab } } });
async function open(id = 7) {
  const p = createDetail(request, wx);
  p.setData = patch => { assert(!p.disposed); Object.assign(p.data, patch); };
  await p.onLoad({ id });
  tab(p, 'report');
  return p;
}
async function leave() {
  const p = await open();
  const done = p.generateReport();
  await new Promise(ok => setImmediate(ok));
  assert.equal(p.data.reportPending, true);
  p.onUnload();
  return { done };
}
const result = version => ({ id: version, version, customer_id: 7, fields: [], summary: '模拟结果' });
async function run() {
  const first = await leave();
  assert.equal((await open(8)).data.reportPending, false);
  const p = await open();
  assert.equal(p.data.reportPending, true);
  await p.generateReport();
  assert.equal(calls, 1);
  assert.equal(confirmations, 1);
  await tab(p, 'chat');
  p.data.draft = '生成期间的对话';
  await p.saveChat();
  resolve(result(1));
  await first.done;
  assert.equal(p.data.reportPending, false);
  assert.equal(p.data.report.version, 1);
  assert.equal(p.data.reportStale, true);
  p.onUnload();
  const second = await leave();
  resolve(result(2));
  await second.done;
  assert.equal((await open()).data.report.version, 2);
  const third = await leave();
  denied = true;
  assert.equal((await open()).data.report, null);
  denied = false;
  resolve(result(3));
  await third.done;
  assert.equal((await open()).data.report, null);
  const fourth = await leave();
  clearToken();
  setToken('mock');
  resolve(result(4));
  await fourth.done;
  assert.equal((await open()).data.report, null);
  const last = await leave();
  const waiting = await open();
  reject(Error('timeout'));
  await last.done;
  assert.match(waiting.data.reportError, /勿重复提交/);
  assert.equal(waiting.data.reportPending, false);
  assert.match((await open()).data.reportError, /勿重复提交/);
  assert.equal(calls, 5);
  console.log('PASS pending: re-entry, single POST, detached finish, new chat, denied, logout, timeout');
}
run().catch(error => { console.error(error); process.exitCode = 1; });
