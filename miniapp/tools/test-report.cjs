// 独立进程模拟原生详情页，所有记录均为虚构数据。
const assert = require('node:assert/strict');
const createDetail = require('../utils/customer-detail');
let token = 'first', confirm = false, calls = 0, reply;
global.wx = {
  getStorageSync: () => token,
  showModal: options => options.success({ confirm }),
  showToast() {},
};
const valid = {
  id: 5, customer_id: 7, version: 2, summary: '模拟概况',
  fields: [{ id: 3, field_key: 'budget', value: '未知', credibility: 0, source_text: '尚未确定' }],
};
async function request(options) {
  if (options.url === '/customers/7') return { id: 7, name: '模拟甲' };
  if (options.url.endsWith('/orders')) return { page: 1, page_size: 20, total: 0, items: [] };
  if (options.url === '/chat-records') return options.method ? { id: 1, customer_id: 7 } : [];
  calls++;
  assert.equal(options.url, '/reports/analyze/7');
  assert.equal(options.method, 'POST');
  assert.equal(options.quiet, true);
  return reply();
}
const page = createDetail(request, wx);
page.setData = patch => Object.assign(page.data, patch);
const tab = tab => page.selectPane({ currentTarget: { dataset: { tab } } });
async function main() {
  await page.onLoad({ id: 7 });
  tab('report');
  await page.generateReport();
  assert.equal(calls, 0);
  confirm = true;
  reply = () => valid;
  await Promise.all([page.generateReport(), page.generateReport()]);
  assert.equal(calls, 1);
  assert.equal(page.data.report.fields[0].confidence, '0%');
  assert.equal(page.data.report.fields[0].source, '尚未确定');
  reply = () => ({ ...valid, fields: [] });
  await page.generateReport();
  assert.deepEqual(page.data.report.fields, []);
  assert.equal(page.data.report.sections[0].value, '模拟概况');
  await tab('chat');
  page.data.draft = '新记录';
  await page.saveChat();
  tab('report');
  assert.equal(page.data.reportStale, true);
  reply = () => ({ ...valid, customer_id: 8, summary: '错误客户' });
  await page.generateReport();
  assert.match(page.data.reportError, /未能确认/);
  assert.doesNotMatch(JSON.stringify(page.data), /错误客户/);
  reply = () => ({ ...valid, summary: '（降级）示例', personality_type: '占位类型' });
  await page.generateReport();
  assert.equal(page.data.report.fallback, true);
  assert.doesNotMatch(JSON.stringify(page.data.report), /占位类型|尚未确定/);
  for (const reason of ['该客户暂无聊天记录，无法分析', '无权分析该客户', 'timeout']) {
    reply = () => { throw new Error(reason); };
    const before = calls;
    await page.generateReport();
    assert.equal(calls, before + 1);
    assert.ok(page.data.reportError);
  }
  assert.equal(page.data.report, null);
  let finish;
  reply = () => new Promise(resolve => { finish = resolve; });
  for (const scenario of ['switch', 'detach']) {
    const pending = page.generateReport();
    await new Promise(resolve => setImmediate(resolve));
    tab('chat');
    assert.equal(page.data.reportOpen, true);
    if (scenario === 'switch') token = 'second';
    else page.onUnload();
    finish(valid);
    await pending;
    assert.equal(page.data.report, null);
    token = 'first';
  }
  console.log('PASS report: cancel, double tap, evidence, new chats, isolation, fallback, errors, account and detach');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
