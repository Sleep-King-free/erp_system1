// pages/detail/detail.js
const { request } = require('../../utils/request');
const { normalizeDocumentDate } = require('../../utils/document-date');

Page({
  data: {
    id: null,
    loading: true,
    doc: null,
    items: [],
    editing: false,
    saving: false,
    editForm: {},
    editError: '',
  },

  onLoad(query) {
    const id = Number(query.id);
    this.setData({ id });
    this.load(id);
  },

  onPullDownRefresh() {
    this.load(this.data.id).then(() => wx.stopPullDownRefresh());
  },

  load(id) {
    return request({ url: '/documents/' + id })
      .then((res) => {
        this.rawDocument = res;
        const isPurchase = res.document_type === '采购单';
        this.setData({
          loading: false,
          doc: {
            id: res.id,
            document_no: res.document_no || '无单号',
            document_type: res.document_type || '',
            isPurchase,
            partner_name: res.partner_name || '未填往来单位',
            dateText: res.document_date || '未填日期',
            amountText: res.total_amount == null ? '待补' : '¥ ' + res.total_amount,
            amountEmpty: res.total_amount == null,
            statusText: res.status === 'CONFIRMED' ? '已确认' : '待确认',
            remark: res.remark || '',
            createdAt: (res.created_at || '').replace('T', ' ').slice(0, 16),
          },
          items: (res.items || []).map((it, i) => ({
            key: it.id || i,
            lineNo: it.line_no,
            product_name: it.product_name || '（未填品名）',
            spec: it.spec || '',
            quantity: it.quantity == null ? '—' : it.quantity,
            unit_price: it.unit_price == null ? '—' : it.unit_price,
            amount: it.amount == null ? '—' : it.amount,
            is_valid: it.is_valid,
          })),
        });
      })
      .catch(() => {
        this.setData({ loading: false });
      });
  },

  startEdit() {
    const raw = this.rawDocument;
    if (!raw) return;
    this.setData({ editing: true, editError: '', editForm: {
      document_type: raw.document_type || '',
      partner_name: raw.partner_name || '',
      document_no: raw.document_no || '',
      document_date: raw.document_date || '',
      total_amount: raw.total_amount == null ? '' : String(raw.total_amount),
      status: raw.status,
      remark: raw.remark || '',
    } });
  },

  cancelEdit() { if (!this.data.saving) this.setData({ editing: false }); },
  onEditField(event) {
    if (this.data.saving) return;
    this.setData({ ['editForm.' + event.currentTarget.dataset.field]: event.detail.value });
  },
  onEditStatus(event) {
    if (!this.data.saving) this.setData({ 'editForm.status': event.detail.value ? 'CONFIRMED' : 'PENDING' });
  },
  async saveEdit() {
    if (this.data.saving) return;
    const form = this.data.editForm;
    const date = normalizeDocumentDate(form.document_date);
    const amount = form.total_amount.trim();
    if (!form.document_type.trim() || !form.partner_name.trim()) {
      this.setData({ editError: '请填写单据类型和往来单位' }); return;
    }
    if (date === null) { this.setData({ editError: '日期无效，请重新选择' }); return; }
    if (amount && !/^\d{1,12}(\.\d{1,2})?$/.test(amount)) {
      this.setData({ editError: '合计请填写非负金额，最多两位小数' }); return;
    }
    this.setData({ saving: true, editError: '' });
    try {
      await request({ url: '/documents/' + this.data.id, method: 'PUT', data: {
        ...form, document_date: date || null, total_amount: amount || null,
        document_no: form.document_no.trim() || null, remark: form.remark.trim() || null,
      } });
      this.setData({ editing: false });
      await this.load(this.data.id);
      wx.showToast({ title: '已保存修改', icon: 'success' });
    } catch (error) {
      this.setData({ editError: error.message || '保存失败，请重试' });
    } finally { this.setData({ saving: false }); }
  },

  copyNo() {
    const no = this.data.doc && this.data.doc.document_no;
    if (!no || no === '无单号') return;
    wx.setClipboardData({ data: no });
  },
});
