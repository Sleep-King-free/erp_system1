// 模拟网络，不访问业务数据库。
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
let page, mode = 'ok', stopRefresh = false;
const calls = [];
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../pages/customer-detail/customer-detail.js'), 'utf8'), {
  Page: (value) => { page = value; },
  require: name => name.endsWith('/customer-detail') ? require('../utils/customer-detail') : ({ request: async (options) => {
    calls.push(options);
    if (!options.url.endsWith('/orders')) return { id: 7, name: '模拟客户' };
    if (mode === 'fail') throw new Error('订单查询失败');
    if (mode === 'invalid') return { items: [] };
    const meta = { page: options.data.page, page_size: 20 };
    if (mode === 'empty') return { ...meta, total: 0, items: [] };
    if (mode === 'wrongPage') meta.page++;
    const total = mode === 'added' ? 23 : mode === 'removed' ? 21 : 22;
    const firstId = total - (options.data.page - 1) * 20;
    const count = Math.min(20, firstId);
    const length = mode === 'gap' ? 0 : mode === 'short' ? count - 1 : count;
    return { ...meta, total, items: Array.from({ length }, (_, i) => ({
      id: mode === 'duplicate' ? 22 : firstId - i,
      customer_id: mode === 'foreign' ? 8 : 7,
      amount: '123.45', order_date: '2026-01-02', sales_id: 4,
      sales_name: meta.page === 1 ? '模拟业务员' : null,
    })) };
  } }),
  wx: { stopPullDownRefresh: () => { stopRefresh = true; } },
});
page.setData = function (patch) { Object.assign(this.data, patch); };
(async () => {
  await page.onLoad({ id: '7' });
  assert.equal(page.data.orders.length, 20);
  assert.equal(page.data.orders[0].amount, '123.45');
  assert.equal(page.data.orders[0].salesName, '模拟业务员');
  assert.equal(page.data.ordersFinished, false);
  mode = 'fail';
  await Promise.all([page.moreOrders(), page.moreOrders()]);
  assert.equal(calls.length, 3);
  assert.equal(page.data.orders.length, 20);
  assert.equal(page.data.orderPage, 1);
  assert.equal(page.data.orderError, '订单查询失败');
  assert.equal(page.data.customer.name, '模拟客户');
  for (mode of ['foreign', 'wrongPage']) {
    await page.moreOrders();
    assert.ok(page.data.orderError, mode);
    assert.equal(page.data.orders.length, 20);
    assert.equal(page.data.orderPage, 1);
    assert.equal(page.data.orderTotal, 22);
  }
  page.setData({ draft: '模拟草稿', query: '询价' });
  for (mode of ['added', 'removed', 'short', 'duplicate', 'gap']) {
    await page.moreOrders();
    assert.match(page.data.orderError, /第一页/, mode);
    assert.equal(page.data.orders.length, 0);
    assert.equal(page.data.orderPage, 0);
    assert.equal(page.data.orderTotal, 0);
    mode = 'ok';
    await page.moreOrders();
    assert.equal(calls.at(-1).data.page, 1);
    assert.equal(page.data.orders.length, 20);
    assert.equal(page.data.draft, '模拟草稿');
    assert.equal(page.data.query, '询价');
  }
  mode = 'ok';
  await page.moreOrders();
  assert.equal(page.data.orders.length, 22);
  assert.equal(page.data.orders[20].salesName, '#4');
  assert.equal(page.data.ordersFinished, true);
  const count = calls.length;
  await page.moreOrders();
  assert.equal(calls.length, count);
  mode = 'empty';
  await page.onPullDownRefresh();
  assert.equal(stopRefresh, true);
  assert.equal(page.data.orders.length, 0);
  assert.equal(page.data.orderTotal, 0);
  mode = 'invalid';
  await page.loadCustomer();
  assert.equal(page.data.orderError, '订单数据返回异常，请重试');
  assert.equal(page.data.loading, false);
  mode = 'ok';
  await page.moreOrders();
  assert.equal(page.data.orderPage, 1);
  assert.equal(page.data.orderError, '');
  console.log('PASS: fields, pagination, failed-page retry, preserved customer data, empty state, refresh, invalid response');
})().catch((error) => { console.error(error); process.exitCode = 1; });
