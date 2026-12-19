// pages/upload/upload.js
const { request, uploadFile } = require('../../utils/request');
const { normalizeDocumentDate } = require('../../utils/document-date');

Page({
  data: {
    // 选中的本地图片
    imagePath: '',
    // 识别状态：idle 未开始 / recognizing 识别中 / done 已出结果
    stage: 'idle',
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
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      sizeType: ['compressed'],
      success: (res) => {
        const path = res.tempFiles[0].tempFilePath;
        this.setData({
          imagePath: path,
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
    this.setData({ stage: 'recognizing' });

    uploadFile({ url: '/documents/recognize', filePath: path })
      .then((res) => {
        // res 是 DocumentRecognizedOut：
        // { document_type, document_date, partner_name, total_amount, items:[{product_name,quantity,unit_price,amount}] }
        // 读不到的字段是空字符串，这里原样填进表单，让人看见"哪里没读到"
        const items = (res.items || []).map((it, i) => ({
          key: i,
          product_name: it.product_name || '',
          quantity: it.quantity || '',
          unit_price: it.unit_price || '',
          amount: it.amount || '',
        }));

        this.setData({
          stage: 'done',
          form: {
            document_type: res.document_type || '采购单',
            document_date: normalizeDocumentDate(res.document_date) === null
              ? res.document_date : normalizeDocumentDate(res.document_date),
            partner_name: res.partner_name || '',
            document_no: '',
            total_amount: res.total_amount || '',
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
        this.setData({ stage: 'done' });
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
    this.setData({ 'form.document_date': e.detail.value });
  },

  onTypeSelect(e) {
    const idx = Number(e.currentTarget.dataset.index);
    this.setData({ 'form.document_type': idx === 0 ? '采购单' : '销售单' });
  },

  // 明细行编辑
  onItemField(e) {
    const { index, field } = e.currentTarget.dataset;
    const path = 'items[' + index + '].' + field;
    const patch = { [path]: e.detail.value };
    // 改了数量或单价，顺手把金额算出来（只做提示，最终以人确认为准）
    const item = this.data.items[index];
    const q = field === 'quantity' ? e.detail.value : item.quantity;
    const p = field === 'unit_price' ? e.detail.value : item.unit_price;
    const qn = parseFloat(q);
    const pn = parseFloat(p);
    if (!isNaN(qn) && !isNaN(pn)) {
      patch['items[' + index + '].amount'] = (qn * pn).toFixed(2);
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

    if (!form.document_type) {
      wx.showToast({ title: '请选择单据类型', icon: 'none' });
      return;
    }
    if (!form.partner_name) {
      wx.showToast({ title: '往来单位不能为空', icon: 'none' });
      return;
    }

    const documentDate = normalizeDocumentDate(form.document_date);
    if (documentDate === null) {
      wx.showToast({ title: '日期无效，请重新选择日期', icon: 'none' });
      return;
    }

    this.setData({ saving: true, 'form.document_date': documentDate });

    // 后端 DocumentCreate 的字段，数值全部传字符串（后端自己转 Decimal）
    const payload = {
      document_type: form.document_type,
      document_date: documentDate || null,
      partner_name: form.partner_name,
      document_no: form.document_no || null,
      total_amount: form.total_amount,
      remark: form.remark || null,
      status: 'PENDING',
      items: items.map((it) => ({
        product_name: it.product_name,
        quantity: it.quantity,
        unit_price: it.unit_price,
        amount: it.amount,
      })),
    };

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
