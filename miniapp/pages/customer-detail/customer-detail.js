const { request } = require('../../utils/request');

Page({
  data: { customer: null, loading: true, error: '' },

  onLoad(options) {
    this.customerId = String(options.id || '');
    return this.loadCustomer();
  },

  async loadCustomer() {
    if (!/^[1-9]\d*$/.test(this.customerId || '')) {
      this.setData({ customer: null, loading: false, error: '客户编号无效，请返回列表重新选择' });
      return;
    }
    if (this.pending) return;
    this.pending = true;
    this.setData({ loading: true, error: '', customer: null });
    try {
      const result = await request({ url: '/customers/' + this.customerId });
      if (!result || String(result.id) !== this.customerId) {
        throw new Error('客户资料返回异常，请重试');
      }
      this.setData({ customer: {
        name: result.name || '未填写姓名',
        contact: result.contact || '未填写',
        phone: result.phone || '未填写',
        industry: result.industry || '未填写',
        source: result.source || '未填写',
        importance: result.importance_level || '未填写',
      } });
    } catch (error) {
      this.setData({ error: error.message || '客户资料加载失败，请重试' });
    } finally {
      this.pending = false;
      this.setData({ loading: false });
    }
  },

  onPullDownRefresh() {
    return this.loadCustomer().then(() => wx.stopPullDownRefresh());
  },
});
