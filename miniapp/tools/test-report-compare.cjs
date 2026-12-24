const assert = require('node:assert/strict');
const createDetail = require('../utils/customer-detail');
let token = 'fixture', calls = 0;
global.wx = { getStorageSync: () => token, showModal: o => o.success({ confirm: true }) };
async function request({ url }) {
  if (url.endsWith('/orders')) return { items: [], page: 1, page_size: 20, total: 0 };
  if (url.startsWith('/customers/')) return { id: Number(url.split('/').pop()), name: '模拟客户' };
  const version = ++calls;
  const first = version === 1;
  return {
    id: version, customer_id: 1, version, summary: version === 4 ? '（降级）示例' : '相同概况',
    action_suggestions: first ? '先询问' : '预约演示', companion_advice: first ? '电话联系' : null,
    fields: [{ id: version, field_key: 'budget', value: '三万元', credibility: first ? 0 : 90,
      source_text: first ? '尚未明确' : '预算三万元' }],
  };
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
  const p = await open(1);
  const compare = version => p.compareVersion(event({ version }));
  for (let i = 0; i < 3; i++) await p.generateReport();
  compare(1);
  const diff = p.data.comparison;
  assert.deepEqual([diff.from, diff.to], [1, 3]);
  assert.equal(diff.changes.length, 3);
  assert.equal(diff.changes[0].after, '该版未提供');
  assert.equal(diff.changes[1].after, '预约演示');
  assert.match(diff.changes[2].before, /0%/);
  assert.match(diff.changes[2].after, /90%.*\n.*预算三万元/);
  compare(2);
  assert.deepEqual(p.data.comparison.changes, []);
  compare(0);
  assert.equal(p.data.comparison, null);
  p.selectVersion(event({ version: 1 }));
  compare(3);
  assert.deepEqual(p.data.comparison, diff);
  assert.equal(calls, 3);
  const other = await open(2);
  other.compareVersion(event({ version: 1 }));
  assert.equal(other.data.comparison, null);
  await p.generateReport();
  assert.equal(p.data.comparison, null);
  p.selectVersion(event({ version: 2 }));
  assert.deepEqual(p.data.compareVersions, [3]);
  compare(4);
  assert.equal(p.data.comparison, null);
  token = 'other';
  compare(3);
  assert.equal(p.data.report, null);
  console.log('PASS report comparison: order, missing values, evidence, identical, fallback and isolation');
}
run().catch(error => { console.error(error); process.exitCode = 1; });
