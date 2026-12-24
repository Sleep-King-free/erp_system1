// 虚构数据验证当前进程内回看，不访问网络或真实存储。
const assert = require('node:assert/strict');
const createDetail = require('../utils/customer-detail');
const { clearToken, setToken } = require('../utils/request');
let token = 'mock-A', denied = false, version = 0, calls = 0;
global.wx = {
  getStorageSync: () => token,
  setStorageSync(key, value) { assert.equal(key, 'erp_token'); token = value; },
  removeStorageSync(key) { assert.equal(key, 'erp_token'); token = ''; },
  showModal: options => options.success({ confirm: true }),
  showToast() {},
};
async function request({ url, method, data }) {
  calls++;
  if (url.endsWith('/orders')) return { items: [], total: 0, page: 1, page_size: 20 };
  if (url === '/chat-records') return method ? { id: 1, customer_id: data.customer_id } : [];
  const id = Number(url.split('/').pop());
  if (url.startsWith('/customers/')) {
    if (denied) throw Error('无权访问');
    return { id, name: '模拟客户' + id };
  }
  assert.equal(url, '/reports/analyze/' + id);
  version++;
  return { customer_id: id, id: version, version, fields: [], summary: '模拟报告' + version };
}
const event = dataset => ({ currentTarget: { dataset } });
async function open(id) {
  const page = createDetail(request, wx);
  page.setData = patch => Object.assign(page.data, patch);
  await page.onLoad({ id });
  page.selectPane(event({ tab: 'report' }));
  return page;
}
async function run() {
  let page = await open(1);
  for (let i = 0; i < 4; i++) await page.generateReport();
  assert.deepEqual(page.data.versions, [4, 3, 2]);
  const before = calls;
  page.selectVersion(event({ version: '2' }));
  assert.equal(page.data.report.sections[0].value, '模拟报告2');
  page.selectVersion(event({ version: 1 }));
  assert.equal(page.data.report.version, 2);
  assert.equal(calls, before);
  await page.loadCustomer();
  assert.equal(page.data.report.version, 2);
  await page.selectPane(event({ tab: 'chat' }));
  page.data.draft = '新对话';
  await page.saveChat();
  page.onUnload();
  assert.equal((await open(2)).data.report, null);
  page = await open(1);
  assert.equal(page.data.report.version, 4);
  assert.equal(page.data.reportStale, true);
  await page.generateReport();
  assert.equal(page.data.reportStale, false);
  page.selectVersion(event({ version: 3 }));
  assert.equal(page.data.reportStale, true);
  denied = true;
  assert.equal((await open(1)).data.report, null);
  denied = false;
  assert.equal((await open(1)).data.report, null);
  for (let i = 1; i <= 11; i++) await (await open(i)).generateReport();
  assert.equal((await open(1)).data.report, null);
  assert.ok((await open(2)).data.report);
  token = 'mock-B';
  assert.equal((await open(2)).data.report, null);
  token = 'mock-A';
  assert.equal((await open(2)).data.report, null);
  await (await open(2)).generateReport();
  clearToken();
  setToken('mock-A');
  assert.equal((await open(2)).data.report, null);
  console.log('PASS recent reports: limits, offline switching, refresh, staleness, denied access, account changes');
}
run().catch(error => { console.error(error); process.exitCode = 1; });
