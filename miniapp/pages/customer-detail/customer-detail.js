const { request } = require('../../utils/request');

Page({
  data: {
    customer: null, loading: true, error: '',
    orders: [], orderPage: 0, orderTotal: 0,
    orderLoading: false, orderError: '', ordersFinished: false,
  },

  onLoad(options) {
    this.customerId = String(options.id || '');
    return this.loadCustomer();
  },

  async loadCustomer() {
    if (!/^[1-9]\d*$/.test(this.customerId || '')) {
      this.setData({ customer: null, loading: false, error: '客户编号无效，请返回列表重新选择' });
      return;
    }
    if (this.pending || this.data.orderLoading) return;
    this.pending = true;
    this.setData({ loading: true, error: '', customer: null,
      orders: [], orderPage: 0, orderTotal: 0, orderError: '', ordersFinished: false });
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
      await this.loadOrders(1);
    } catch (error) {
      this.setData({ error: error.message || '客户资料加载失败，请重试' });
    } finally {
      this.pending = false;
      this.setData({ loading: false });
    }
  },

  async loadOrders(page) {
    if (!this.data.customer || this.data.orderLoading) return;
    this.setData({ orderLoading: true, orderError: '' });
    try {
      const result = await request({
        url: '/customers/' + this.customerId + '/orders',
        data: { page, page_size: 20 },
      });
      if (!result || !Array.isArray(result.items) || !Number.isInteger(result.total) || result.total < 0) {
        throw new Error('订单数据返回异常，请重试');
      }
      const incoming = result.items.map((item) => ({
        id: item.id,
        amount: item.amount == null ? '未填写' : String(item.amount),
        date: item.order_date || '未填写日期',
        salesName: item.sales_name || '未填写业务员',
      }));
      const orders = page === 1 ? incoming : this.data.orders.concat(incoming);
      this.setData({ orders, orderPage: page, orderTotal: result.total,
        ordersFinished: orders.length >= result.total || incoming.length === 0 });
    } catch (error) {
      this.setData({ orderError: error.message || '订单加载失败，请重试' });
    } finally { this.setData({ orderLoading: false }); }
  },

  moreOrders() {
    if (!this.data.ordersFinished) return this.loadOrders(this.data.orderPage + 1);
  },

  onPullDownRefresh() {
    return this.loadCustomer().then(() => wx.stopPullDownRefresh());
  },
});
