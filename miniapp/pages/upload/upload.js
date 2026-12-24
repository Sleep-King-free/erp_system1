// pages/upload/upload.js
const { request, uploadFile } = require('../../utils/request');
const { normalizeDocumentDate } = require('../../utils/document-date');

const MONEY = /^\d{1,12}(?:\.\d{1,2})?$/;
const QUANTITY = /^\d{1,9}(?:\.\d{1,3})?$/;
const clean = value => value == null ? '' : String(value).trim();

function scaled(text, places) {
  const [whole, fraction = ''] = text.split('.');
  return Number(whole + (fraction + '000').slice(0, places));
}

// 数量按千分之一、单价按分计算，分开整数和小数部分避免大整数相乘丢精度。
function lineAmount(q, p) {
  if (!QUANTITY.test(q) || !MONEY.test(p)) return '';
  const units = scaled(q, 3);
  const cents = scaled(p, 2);
  const tail = units % 1000;
  const sum = Math.floor(units / 1000) * cents + tail * Math.floor(cents / 1000)
    + Math.floor((tail * (cents % 1000) + 500) / 1000);
  if (sum >= 1e14) return '';
  return Math.floor(sum / 100) + '.' + ('0' + sum % 100).slice(-2);
}

function review(items, total) {
  if (total && !MONEY.test(total)) return { error: '合计格式错误，请核对金额' };
  let sum = 0, complete = items.length > 0, warning = '';
  for (const [i, row] of items.entries()) {
    const { quantity, unit_price, amount } = row;
    const label = '第' + (i + 1) + '行';
    if (quantity && !QUANTITY.test(quantity)) return { error: label + '数量格式错误，最多3位小数' };
    if (unit_price && !MONEY.test(unit_price)) return { error: label + '单价格式错误，最多2位小数' };
    if (amount && !MONEY.test(amount)) return { error: label + '金额格式错误，最多2位小数' };
    if (!quantity || !amount) complete = false;
    if (!quantity && !warning) warning = label + '缺少数量，保存后将标为无效行。';
    if (quantity && unit_price) {
      const expected = lineAmount(quantity, unit_price);
      if (!expected) return { error: label + '数量乘单价超出金额范围，请核对' };
      if (!warning && amount && scaled(amount, 2) !== scaled(expected, 2)) {
        warning = label + '金额与数量乘单价不一致。';
      }
    }
    if (amount) sum += scaled(amount, 2);
  }
  if (complete && total && sum !== scaled(total, 2)) warning += '明细金额之和与合计不一致。';
  return { warning };
}

Page({
  data: {
    // 选中的本地图片
    imagePath: '',
    // 识别状态：idle 未开始 / recognizing 识别中 / done 已出结果
    stage: 'idle',
    recognitionFailed: false,
    typeIndex: 0, pickerDate: '',
    types: ['采购单', '销售单', '采购清单', '询价函', '发票', '送货单', '快递面单', '其他'],
    // 表单（全部是字符串，与后端识别接口一致）
    form: {
      document_type: '采购单',
      document_date: '',
      partner_name: '',
      document_no: '',
      total_amount: '',
      remark: '',
    },
    items: [],
    saving: false,
  },

  // ---------- 选图 ----------

  chooseImage() {
    if (this.data.saving) return;
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      sizeType: ['compressed'],
      success: (res) => {
        const path = res.tempFiles[0].tempFilePath;
        this.setData({
          imagePath: path,
          typeIndex: 0, pickerDate: '',
          stage: 'idle',
          form: {
            document_type: '采购单',
            document_date: '',
            partner_name: '',
            document_no: '',
            total_amount: '',
            remark: '',
          },
          items: [],
        });
        this.recognize(path);
      },
    });
  },

  // ---------- 识别 ----------

  recognize(path) {
    this.setData({ stage: 'recognizing', recognitionFailed: false });

    uploadFile({ url: '/documents/recognize', filePath: path })
      .then((res) => {
        // res 是 DocumentRecognizedOut：
        // { document_type, document_date, partner_name, total_amount, items:[{product_name,quantity,unit_price,amount}] }
        // 读不到的字段是空字符串，这里原样填进表单，让人看见"哪里没读到"
        const items = (res.items || []).map((it, i) => ({
          key: i,
          product_name: it.product_name || '',
          quantity: clean(it.quantity),
          unit_price: clean(it.unit_price),
          amount: clean(it.amount),
        }));

        const normalized = normalizeDocumentDate(res.document_date);
        this.setData({
          stage: 'done',
          typeIndex: Math.max(0, this.data.types.indexOf(res.document_type)),
          pickerDate: normalized || '',
          form: {
            document_type: res.document_type || '',
            document_date: normalized === null ? res.document_date : normalized,
            partner_name: res.partner_name || '',
            document_no: '',
            total_amount: clean(res.total_amount),
            remark: '',
          },
          items,
        });

        // 一行都没识别出来，提示他手动填
        if (!items.length) {
          wx.showToast({ title: '没识别到明细，请手动添加', icon: 'none', duration: 2500 });
        }
      })
      .catch(() => {
        // 识别失败也让他能手动填，不要卡死在这一步
        this.setData({ stage: 'done', recognitionFailed: true, 'form.document_type': '' });
        wx.showModal({
          title: '识别失败',
          content: '可以手动填写下面的表单，一样能保存。',
          showCancel: false,
        });
      });
  },

  // 重拍/重选
  retake() {
    this.chooseImage();
  },

  previewImage() {
    if (!this.data.imagePath) return;
    wx.previewImage({ urls: [this.data.imagePath] });
  },

  // ---------- 表单编辑 ----------

  onField(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ ['form.' + field]: e.detail.value });
  },

  onDate(e) {
    this.setData({ 'form.document_date': e.detail.value, pickerDate: e.detail.value });
  },

  onTypeSelect(e) {
    const typeIndex = Number(e.detail.value);
    this.setData({ typeIndex, 'form.document_type': this.data.types[typeIndex] });
  },

  // 明细行编辑
  onItemField(e) {
    const { index, field } = e.currentTarget.dataset;
    const path = 'items[' + index + '].' + field;
    const patch = { [path]: e.detail.value };
    const item = this.data.items[index];
    // 只更新自动计算的金额，不能覆盖原单折扣或手填金额。
    const base = 'items[' + index + '].';
    if (field === 'amount') patch[base + 'manualAmount'] = true;
    if ((field === 'quantity' || field === 'unit_price') &&
        !item.manualAmount && (!item.amount || item.autoAmount)) {
      const q = field === 'quantity' ? e.detail.value : item.quantity;
      const p = field === 'unit_price' ? e.detail.value : item.unit_price;
      patch[base + 'amount'] = lineAmount(clean(q), clean(p));
      patch[base + 'autoAmount'] = true;
    }
    this.setData(patch);
  },

  addItem() {
    const items = this.data.items.concat({
      key: Date.now(),
      product_name: '',
      quantity: '',
      unit_price: '',
      amount: '',
    });
    this.setData({ items });
  },

  removeItem(e) {
    const index = Number(e.currentTarget.dataset.index);
    const items = this.data.items.slice();
    items.splice(index, 1);
    this.setData({ items });
  },

  // ---------- 保存 ----------

  save() {
    const { form, items, saving } = this.data;
    if (saving) return;

    if (!clean(form.document_type)) {
      wx.showToast({ title: '请选择单据类型', icon: 'none' });
      return;
    }
    if (!clean(form.partner_name)) {
      wx.showToast({ title: '往来单位不能为空', icon: 'none' });
      return;
    }
    if (clean(form.document_no).length > 50 || clean(form.partner_name).length > 100) {
      wx.showModal({ title: '请核对单据', content: '单号最多50字，往来单位最多100字。', showCancel: false });
      return;
    }

    const documentDate = normalizeDocumentDate(form.document_date);
    if (documentDate === null) {
      wx.showToast({ title: '日期无效，请重新选择日期', icon: 'none' });
      return;
    }

    // 后端 DocumentCreate 的字段，数值全部传字符串（后端自己转 Decimal）
    const payload = {
      document_type: clean(form.document_type),
      document_date: documentDate || null,
      partner_name: clean(form.partner_name),
      document_no: clean(form.document_no) || null,
      total_amount: clean(form.total_amount),
      remark: form.remark || null,
      status: 'PENDING',
      items: items.map((it) => ({
        product_name: it.product_name,
        quantity: clean(it.quantity),
        unit_price: clean(it.unit_price),
        amount: clean(it.amount),
      })),
    };

    const { error, warning } = review(payload.items, payload.total_amount);
    if (error) {
      wx.showModal({ title: '请核对数字', content: error, showCancel: false });
      return;
    }
    this.setData({ saving: true, 'form.document_date': documentDate });
    if (warning) {
      wx.showModal({
        title: '请核对单据', content: warning + '是否保留当前输入并按待确认状态保存？',
        confirmText: '仍然保存', cancelText: '返回修改',
        success: result => result.confirm ? this.submitDocument(payload) : this.setData({ saving: false }),
        fail: () => this.setData({ saving: false }),
      });
      return;
    }
    this.submitDocument(payload);
  },

  submitDocument(payload) {
    request({ url: '/documents', method: 'POST', data: payload, loading: true })
      .then(() => {
        this.setData({ saving: false });
        wx.showToast({ title: '已入账', icon: 'success' });
        // 清空表单，避免同一张单误存两次
        this.setData({
          imagePath: '',
          stage: 'idle',
          form: {
            document_type: '采购单',
            document_date: '',
            partner_name: '',
            document_no: '',
            total_amount: '',
            remark: '',
          },
          items: [],
        });
        setTimeout(() => {
          wx.switchTab({ url: '/pages/list/list' });
        }, 800);
      })
      .catch(() => {
        this.setData({ saving: false });
      });
  },
});
