const { request } = require('../../utils/request');

Page({
  data: { customers: [], visible: [], keyword: '', loading: false, error: '' },

  onShow() { return this.loadCustomers(); },
  onPullDownRefresh() {
    return this.loadCustomers().then(() => wx.stopPullDownRefresh());
  },

  async loadCustomers() {
    if (this.data.loading) return;
    this.setData({ loading: true, error: '', customers: [], visible: [] });
    try {
      const result = await request({ url: '/customers' });
      if (!Array.isArray(result)) throw new Error('客户数据格式异常，请重试');
      const customers = result.map((item) => ({
        id: item.id,
        name: item.name || '未填写姓名',
        initial: (item.name || '客').slice(0, 1),
        contact: item.contact || '',
        industry: item.industry || '',
        importance: item.importance_level || '普通',
      }));
      this.setData({ customers });
      this.filterCustomers();
    } catch (error) {
      this.setData({ error: error.message || '客户加载失败，请重试' });
    } finally {
      this.setData({ loading: false });
    }
  },

  goCustomer(event) {
    const id = event.currentTarget.dataset.id;
    wx.navigateTo({ url: '/pages/customer-detail/customer-detail?id=' + encodeURIComponent(id) });
  },

  onSearch(event) {
    this.setData({ keyword: event.detail.value });
    this.filterCustomers();
  },

  filterCustomers() {
    const keyword = this.data.keyword.trim().toLowerCase();
    this.setData({ visible: this.data.customers.filter((item) =>
      item.name.toLowerCase().includes(keyword)) });
  },
});
