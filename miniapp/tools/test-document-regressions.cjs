// 本地回归测试：模拟微信接口，不上传图片、不写入数据库。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { normalizeDocumentDate } = require('../utils/document-date');

function loadPage(relative, network, wx) {
  let page;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', relative), 'utf8'), {
    Page: (definition) => { page = definition; },
    require: (name) => name.endsWith('/document-date')
      ? { normalizeDocumentDate } : { ...network, uploadFile: options => network.uploadFile(options) },
    wx,
    setTimeout: () => {},
  });
  page.setData = function (patch) {
    for (const [key, value] of Object.entries(patch)) {
      if (key.startsWith('form.')) this.data.form[key.slice(5)] = value;
      else if (key.startsWith('items[')) {
        const [, index, field] = key.match(/^items\[(\d+)\]\.(\w+)$/);
        this.data.items[index][field] = value;
      }
      else this.data[key] = value;
    }
  };
  return page;
}

async function main() {
  const dates = [
    ['2024年9月20日', '2024-09-20'], ['2024-09-20', '2024-09-20'],
    [' 2024年 9月 20日 ', '2024-09-20'], ['2024/9/20', '2024-09-20'],
    ['2024.9.20', '2024-09-20'], ['2024-2-29', '2024-02-29'],
    ['2000-2-29', '2000-02-29'], ['1900-2-29', null],
    ['2023年2月29日', null], ['2024-04-31', null], ['2024-13-01', null],
    ['2024-00-01', null], ['2024-01-00', null], ['0000-01-01', null],
    ['09/20/2024', null], ['2024-9/20', null], ['未知', null],
    ['', ''], [null, ''], [undefined, ''],
  ];
  for (const [input, expected] of dates) assert.equal(normalizeDocumentDate(input), expected);

  const sent = [];
  const messages = [];
  const network = {
    uploadFile: async () => ({ document_type: '询价函', document_date: '2024年9月20日',
      partner_name: '测试单位', total_amount: '82125', items: [{ product_name: '测试品', quantity: '1', unit_price: '82125', amount: '82125' }] }),
    request: async (options) => { sent.push(options); return {}; },
  };
  const wx = { showToast: (options) => messages.push(options.title), showModal: () => {} };
  const page = loadPage('pages/upload/upload.js', network, wx);
  page.recognize('mock-image');
  await new Promise(setImmediate);
  assert.equal(page.data.form.document_date, '2024-09-20');
  assert.equal(page.data.form.document_type, '询价函');
  // 旧表单缓存里的中文日期也必须在提交前转换。
  page.data.form.document_date = '2024年9月20日';
  page.save();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].data.document_date, '2024-09-20');
  assert.equal(sent[0].data.document_type, '询价函');
  assert.equal(sent[0].data.status, 'PENDING');
  await new Promise(setImmediate);

  page.data.form = { document_type: '询价函', partner_name: '测试单位', document_date: '2023年2月29日' };
  page.save();
  assert.equal(sent.length, 1, '非法日期不得发起保存请求');
  assert.equal(messages.at(-1), '日期无效，请重新选择日期');
  assert.equal(page.data.saving, false);
  page.data.form.document_date = '';
  page.save();
  assert.equal(sent[1].data.document_date, null, '保留后端允许日期为空的行为');
  await new Promise(setImmediate);

  const modals = [];
  let accept = false;
  wx.showModal = opt => {
    modals.push(opt.content);
    if (opt.success) opt.success({confirm:accept});
  };
  const edit = (field, value) => page.onItemField({
    currentTarget:{dataset:{index:0,field}}, detail:{value},
  });
  const sample = { document_type:'发票', document_date:'2026/2/29', partner_name:'模拟单位',
    total_amount:'17.00', items:[{product_name:'样品', quantity:'2', unit_price:'10', amount:'18.00'}] };
  network.uploadFile = async () => sample;
  page.recognize('mock-discount');
  await new Promise(setImmediate);
  assert.equal(page.data.pickerDate,'');
  assert.equal(page.data.form.document_date,'2026/2/29');
  assert.equal(page.data.types[page.data.typeIndex],'发票');
  page.onDate({detail:{value:'2026-02-28'}});
  edit('product_name','修正名称');
  assert.equal(page.data.items[0].amount,'18.00');
  edit('amount','17.00');
  edit('quantity','3');
  assert.equal(page.data.items[0].amount,'17.00');
  page.save();
  assert.match(modals.at(-1),/第1行金额/);
  assert.equal(sent.length,2);
  assert.equal(page.data.saving,false);
  assert.equal(page.data.form.total_amount,'17.00');
  accept=true;
  page.save();
  page.save();
  assert.equal(sent.length,3);
  assert.equal(sent.at(-1).data.items[0].amount,'17.00');
  assert.equal(sent.at(-1).data.document_date,'2026-02-28');
  assert.equal(sent.at(-1).data.status,'PENDING');
  await new Promise(setImmediate);

  network.uploadFile = async () => ({...sample,document_date:'2024.2.29',total_amount:0,
    items:[{product_name:'模拟灯条',quantity:0,unit_price:'1.00'}]});
  page.recognize('mock-zero');
  await new Promise(setImmediate);
  assert.equal(page.data.items[0].quantity,'0');
  assert.equal(page.data.form.total_amount,'0');
  edit('quantity','1.005');
  assert.equal(page.data.items[0].amount,'1.01');
  edit('quantity','2x');
  assert.equal(page.data.items[0].amount,'');
  page.save();
  assert.match(modals.at(-1),/第1行数量/);
  edit('quantity','1');
  edit('unit_price','1,2');
  page.save();
  assert.match(modals.at(-1),/第1行单价/);
  edit('unit_price','2.10');
  edit('quantity','3');
  assert.equal(page.data.items[0].amount,'6.30');
  page.data.form.total_amount='3 4';
  page.save();
  assert.match(modals.at(-1),/合计格式/);
  page.data.form.total_amount='7';
  accept=false;
  page.save();
  assert.match(modals.at(-1),/明细金额之和/);
  edit('quantity','');
  page.save();
  assert.match(modals.at(-1),/缺少数量/);
  assert.equal(sent.length,3);

  network.uploadFile = async () => ({items:[]});
  page.recognize('mock-blank');
  await new Promise(setImmediate);
  page.save();
  assert.equal(messages.at(-1),'请选择单据类型');
  page.onTypeSelect({detail:{value:'3'}});
  assert.equal(page.data.form.document_type,'询价函');
  network.uploadFile = async () => { throw Error('offline'); };
  page.recognize('mock-offline');
  await new Promise(setImmediate);
  assert.equal(page.data.recognitionFailed,true);
  assert.equal(page.data.form.document_type,'');
  assert.equal(sent.length,3);
  console.log('PASS: manual discounts, half-up, zero, cancellation, invalid numbers, empty result and OCR failure');

  const list = loadPage('pages/list/list.js', network, wx);
  for (const [type, label, style] of [
    ['采购单', '采', 'purchase'], ['销售单', '销', 'sale'],
    ['询价函', '询', 'other'], ['报价单', '单', 'other'], ['', '单', 'other'],
  ]) {
    const row = list.decorate({ document_type: type });
    assert.equal(row.document_type, type);
    assert.equal(row.typeLabel, label);
    assert.equal(row.typeClass, style);
  }
  const template = fs.readFileSync(path.join(__dirname, '../pages/list/list.wxml'), 'utf8');
  assert.ok(template.includes('{{item.typeLabel}}'));
  assert.ok(template.includes('item.document_type'));
  console.log('PASS: 20 date cases; recognition/save validation; 5 document types; template bindings. No database writes.');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
