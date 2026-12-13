// pages/detail/detail.js
const { request } = require('../../utils/request');

Page({
  data: {
    id: null,
    loading: true,
    doc: null,
    items: [],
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

  copyNo() {
    const no = this.data.doc && this.data.doc.document_no;
    if (!no || no === '无单号') return;
    wx.setClipboardData({ data: no });
  },
});
