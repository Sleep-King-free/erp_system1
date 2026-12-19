// 模拟网络，不访问业务数据库。
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
let page, mode = 'ok', stopRefresh = false;
const calls = [];
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../pages/customer-detail/customer-detail.js'), 'utf8'), {
  Page: (value) => { page = value; },
  require: () => ({ request: async (options) => {
    calls.push(options);
    if (!options.url.endsWith('/orders')) return { id: 7, name: '模拟客户' };
    if (mode === 'fail') throw new Error('订单查询失败');
    if (mode === 'invalid') return { items: [] };
    if (mode === 'empty') return { total: 0, items: [] };
    return { total: 2, items: [{ id: options.data.page, amount: '123.45', order_date: '2026-01-02', sales_name: '模拟业务员' }] };
  } }),
  wx: { stopPullDownRefresh: () => { stopRefresh = true; } },
});
page.setData = function (patch) { Object.assign(this.data, patch); };
(async () => {
  await page.onLoad({ id: '7' });
  assert.equal(page.data.orders.length, 1);
  assert.equal(page.data.orders[0].amount, '123.45');
  assert.equal(page.data.orders[0].salesName, '模拟业务员');
  assert.equal(page.data.ordersFinished, false);
  mode = 'fail';
  await page.moreOrders();
  assert.equal(page.data.orders.length, 1);
  assert.equal(page.data.orderPage, 1);
  assert.equal(page.data.orderError, '订单查询失败');
  assert.equal(page.data.customer.name, '模拟客户');
  mode = 'ok';
  await page.moreOrders();
  assert.equal(page.data.orders.length, 2);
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
