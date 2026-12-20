const { request } = require('../../utils/request');

Page({
  data: {
    levelSaving: false, levelError: '',
    chatOpen: false, saving: false, reading: false, chatError: '',
    draft: '', query: '', chats: [], visibleChats: [],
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
    if (this.data.levelSaving || this.data.saving || this.data.reading || this.pending || this.data.orderLoading) return;
    this.pending = true;
    this.setData({ loading: true, error: '', levelError: '', customer: null,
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
      if (this.data.chatOpen) this.readChats();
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

  async changeLevel(event) {
    const level = event.currentTarget.dataset.level;
    const { customer, levelSaving, loading } = this.data;
    if (!customer || loading || levelSaving || !['普通', 'VIP'].includes(level) ||
        customer.importance === level) return;
    const id = this.customerId;
    this.setData({ levelSaving: true, levelError: '' });
    try {
      const result = await request({
        url: '/customers/' + id, method: 'PUT',
        data: { importance_level: level },
      });
      if (!result || String(result.id) !== id || result.importance_level !== level) {
        throw new Error('客户等级返回异常');
      }
      if (this.customerId !== id) return;
      this.setData({ customer: { ...customer, importance: level } });
      wx.showToast({ title: '已设为' + level, icon: 'success' });
    } catch (error) {
      this.setData({ levelError: '未确认等级变更，请下拉刷新核对。' });
    } finally {
      this.setData({ levelSaving: false });
    }
  },

  toggleChat() {
    if (this.data.saving || this.data.reading) return;
    this.setData({ chatOpen: !this.data.chatOpen });
    if (this.data.chatOpen) return this.readChats();
  },

  filterChats(e) {
    const query = e.detail.value.trim().toLowerCase();
    this.setData({ query: e.detail.value, visibleChats: this.data.chats.filter(r =>
      r.content.toLowerCase().includes(query)) });
  },

  editChat(e) { this.setData({ draft: e.detail.value }); },

  async readChats() {
    if (this.data.saving || this.data.reading || !this.data.customer) return;
    this.setData({ reading: true, chatError: '' });
    const id = Number(this.customerId);
    try {
      const rows = await request({ url: '/chat-records', data: { customer_id: id }, loading: false });
      if (!Array.isArray(rows) || rows.some(r => !r || r.customer_id !== id || typeof r.content !== 'string')) {
        throw new Error('聊天记录异常，请重新加载');
      }
      const chats = rows.map(r => ({ id: r.id, content: r.content,
        time: (r.occurred_at || '').replace('T',' ').slice(0,16) })).reverse();
      this.setData({ chats });
      this.filterChats({ detail: { value: this.data.query } });
    } catch (e) {
      this.setData({ chatError: e.message || '读取失败' });
    } finally { this.setData({ reading: false }); }
  },

  async saveChat() {
    if (this.data.saving || this.data.reading || this.data.chatError || !this.data.customer) return;
    const content = this.data.draft.trim();
    if (!content) return wx.showToast({ title: '请填写聊天内容', icon: 'none' });
    this.setData({ saving: true });
    const id = Number(this.customerId);
    try {
      const row = await request({ url: '/chat-records', method: 'POST',
        data: { customer_id: id, content, channel: '手动录入' } });
      if (!row || !row.id || row.customer_id !== id) throw new Error();
      this.setData({ draft: '', query: '' });
      wx.showToast({ title: '已保存' });
    } catch (e) {
      this.setData({ chatError: '保存结果未确认，草稿已保留。请刷新记录核对后再提交。' });
      return;
    } finally { this.setData({ saving: false }); }
    await this.readChats();
  },

  moreOrders() {
    if (!this.data.ordersFinished) return this.loadOrders(this.data.orderPage + 1);
  },

  onPullDownRefresh() {
    return this.loadCustomer().then(() => wx.stopPullDownRefresh());
  },
});
