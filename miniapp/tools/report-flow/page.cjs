// 以标准流替代微信网络传输，调用原页面方法与请求层。不启动监听端口。
const assert = require('node:assert/strict');
const lines = require('node:readline').createInterface({ input: process.stdin });
const queue = [];
const statuses = [];
lines.on('line', line => {
  const response = JSON.parse(line);
  statuses.push(response.statusCode);
  queue.shift()(response);
});
global.wx = {
  getStorageSync: () => 'fixture',
  showModal: options => options.success({ confirm: true }),
  showToast() {},
  request({ url, method, data, header, success }) {
    assert.equal(header.Authorization, 'Bearer fixture');
    const path = new URL(url).pathname;
    queue.push(success);
    process.stdout.write(JSON.stringify({ path, method, data }) + '\n');
  },
};
const { request } = require('../../utils/request');
const createDetail = require('../../utils/customer-detail');
const event = dataset => ({ currentTarget: { dataset } });
async function open() {
  const page = createDetail(request, wx);
  page.setData = patch => Object.assign(page.data, patch);
  await page.onLoad({ id: 1 });
  assert.equal(page.data.customer.name, '模拟客户1');
  assert.equal(page.data.orderError, '');
  return page;
}
async function main() {
  const p = await open();
  const tab = tab => p.selectPane(event({ tab }));
  await tab('report');
  await p.generateReport();
  assert.equal(statuses.at(-1), 400);
  assert.match(p.data.reportError, /聊天记录/);
  await assert.rejects(request({ url: '/reports/analyze/2', method: 'POST', quiet: true }), /无权/);
  assert.equal(statuses.at(-1), 403);
  for (const [i, value] of ['客户：预算三万元以内', '销售：周四演示'].entries()) {
    await tab('chat');
    p.editChat({ detail: { value } });
    await p.saveChat();
    assert.equal(p.data.chats.length, i + 1);
    assert.equal(p.data.draft, '');
    await tab('report');
    if (i) assert.equal(p.data.reportStale, true);
    await p.generateReport();
    const report = p.data.report;
    assert.equal(report.version, i + 1);
    assert.equal(report.sections[0].value, '模拟分析 ' + (i + 1));
    const field = report.fields[0];
    if (field) {
      assert.equal(field.source, '预算三万元以内');
      assert.equal(field.confidence, i ? '60%' : '90%');
      assert.equal(field.guidance, i ? '待人工确认' : 'AI 生成');
    }
    await p.reviewSource(event({ field: field ? field.id : 0 }));
    assert.equal(p.data.visibleChats.length, field ? 1 : i + 1);
    assert.ok(p.data.visibleChats.some(row => row.content.includes('预算三万元以内')));
    await tab('report');
  }
  await p.generateReport();
  assert.deepEqual(p.data.report, { version: 3, fallback: true });
  p.onUnload();
  const reopened = await open();
  reopened.selectPane(event({ tab: 'report' }));
  assert.deepEqual(reopened.data.versions, [3, 2, 1]);
  const before = statuses.length;
  reopened.selectVersion(event({ version: 1 }));
  assert.equal(reopened.data.report.sections[0].value, '模拟分析 1');
  assert.equal(reopened.data.reportStale, true);
  assert.equal(statuses.length, before);
  console.error('PASS 小程序请求层、空记录、归属校验、保存、核对、降级、重进回看');
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => {
  lines.close();
  process.stdin.unref();
});
