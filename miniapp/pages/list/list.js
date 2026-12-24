// pages/list/list.js
const { request } = require('../../utils/request');

Page({
  data: {
    list: [],
    total: 0,
    page: 1,
    pageSize: 20,
    loading: false,
    finished: false,
    // 筛选条
    types: ['全部', '采购单', '销售单'],
    activeType: 0,
  },

  onShow() {
    // 每次回到这页都刷新：从上传页刚记完一笔，回来必须能看到
    this.refresh();
  },

  onPullDownRefresh() {
    this.refresh().then(() => wx.stopPullDownRefresh());
  },

  onReachBottom() {
    if (this.data.finished || this.data.loading) return;
    this.loadPage(this.data.page + 1);
  },

  refresh() {
    this.setData({ page: 1, finished: false, list: [] });
    return this.loadPage(1);
  },

  loadPage(page) {
    if (this.data.loading) return Promise.resolve();
    this.setData({ loading: true });

    const params = { page, page_size: this.data.pageSize };
    const type = this.data.types[this.data.activeType];
    if (type !== '全部') params.document_type = type;

    return request({
      url: '/documents',
      data: params,
    })
      .then((res) => {
        // 后端返回 { total, page, page_size, items }
        const items = (res.items || []).map(this.decorate);
        const list = page === 1 ? items : this.data.list.concat(items);

        this.setData({
          list,
          total: res.total || 0,
          page,
          finished: list.length >= (res.total || 0) || items.length < this.data.pageSize,
          loading: false,
        });
      })
      .catch(() => {
        this.setData({ loading: false });
      });
  },

  // 把原始数据加工成列表要显示的样子
  decorate(raw) {
    const isPurchase = raw.document_type === '采购单';
    const isSale = raw.document_type === '销售单';
    return {
      id: raw.id,
      document_no: raw.document_no || '无单号',
      document_type: raw.document_type || '',
      isPurchase,
      typeClass: isPurchase ? 'purchase' : isSale ? 'sale' : 'other',
      typeLabel: isPurchase ? '采' : isSale ? '销' : raw.document_type === '询价函' ? '询' : '单',
      partner_name: raw.partner_name || '未填往来单位',
      dateText: raw.document_date || '未填日期',
      amountText: raw.total_amount == null ? '金额待补' : '¥ ' + raw.total_amount,
      amountEmpty: raw.total_amount == null,
      status: raw.status,
      statusText: raw.status === 'CONFIRMED' ? '已确认' : '待确认',
    };
  },

  onTypeChange(e) {
    const idx = Number(e.currentTarget.dataset.index);
    if (idx === this.data.activeType) return;
    this.setData({ activeType: idx });
    this.refresh();
  },

  openLedger() {
    wx.navigateTo({ url: '/pages/ledger/ledger' });
  },

  goDetail(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: '/pages/detail/detail?id=' + id });
  },

  goUpload() {
    // 从 tabBar 切过去要用 switchTab
    wx.switchTab({ url: '/pages/upload/upload' });
  },
});
