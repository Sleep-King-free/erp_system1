const { request, getToken } = require('../../utils/request');

function contact(row) {
  const name = row.name || '未填写姓名';
  const demo = /^【模拟数据】/.test(name);
  const title = name.replace(/^【模拟数据】\s*/, '') || name;
  const chars = Array.from(title.replace(/[\s【】]/g, ''));
  return {
    id: row.id, name, title, demo,
    initial: (demo ? chars.slice(-2) : chars.slice(0, 2)).join('') || '客',
    tone: row.id % 5, vip: row.importance_level === 'VIP',
    contact: row.contact || '', industry: row.industry || '',
    preview: '', stamp: '', latest: 0, state: 'pending',
  };
}

function summary(rows, id) {
  if (!Array.isArray(rows) || rows.some(r => !r || r.customer_id !== id ||
    !Number.isInteger(r.id) || typeof r.content !== 'string')) throw Error('记录异常');
  if (!rows.length) return { state: 'empty' };
  // 服务端按记录 ID 递增返回，取最后保存的记录。
  const last = rows[rows.length - 1];
  const time = (last.occurred_at || '').replace('T', ' ');
  const now = new Date();
  const pad = n => ('0' + n).slice(-2);
  const today = [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join('-');
  const lines = last.content.trim().split(/\r?\n/);
  const preview = lines[lines.length - 1].trim().slice(0, 90);
  return { state: 'ok', preview: preview || '空白记录', latest: last.id,
    stamp: time.slice(0, 10) === today ? time.slice(11, 16) : time.slice(0, 10) };
}

Page({
  data: { visible: [], keyword: '', vipOnly: false, loading: false, error: '',
    pending: 0, failed: 0, previewing: false },

  onShow() { return this.loadCustomers(); },
  onHide() { this.generation++; },
  onUnload() { this.generation++; },
  onPullDownRefresh() {
    return this.loadCustomers().finally(() => wx.stopPullDownRefresh());
  },

  async loadCustomers() {
    const generation = this.generation = (this.generation || 0) + 1;
    this.token = getToken();
    this.rows = [];
    this.setData({ loading: true, error: '', visible: [], previewing: false, pending: 0, failed: 0 });
    try {
      const result = await request({ url: '/customers' });
      if (generation !== this.generation || this.token !== getToken()) return;
      if (!Array.isArray(result)) throw Error('客户数据格式异常，请重试');
      this.rows = result.map(contact);
      this.filterCustomers();
      this.setData({ loading: false });
      await this.morePreviews();
    } catch (error) {
      if (generation === this.generation) this.setData({ error: error.message || '客户加载失败，请重试', loading: false });
    }
  },

  async morePreviews() {
    if (this.data.previewing) return;
    const generation = this.generation;
    const active = () => generation === this.generation && this.token === getToken();
    const queue = this.rows.filter(r => r.state === 'pending').slice(0, 20);
    if (!queue.length) return;
    this.setData({ previewing: true });
    const worker = async () => {
      while (queue.length && active()) {
        const row = queue.shift();
        try {
          const chats = await request({ url: '/chat-records', data: { customer_id: row.id },
            quiet: true, timeout: 6000 });
          if (!active()) return;
          Object.assign(row, summary(chats, row.id));
        } catch (_) {
          if (!active()) return;
          row.state = 'failed';
        }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    if (!active()) return;
    this.rows.sort((a,b) => b.latest - a.latest || a.id - b.id);
    this.setData({ previewing: false });
    this.filterCustomers();
  },

  goCustomer(event) {
    const id = event.currentTarget.dataset.id;
    wx.navigateTo({ url: '/pages/customer-detail/customer-detail?id=' + encodeURIComponent(id) + '&view=chat' });
  },
  onSearch(event) { this.setData({ keyword: event.detail.value }); this.filterCustomers(); },
  clearSearch() { this.setData({ keyword: '' }); this.filterCustomers(); },
  setScope(event) { this.setData({ vipOnly: event.currentTarget.dataset.scope === 'vip' }); this.filterCustomers(); },
  filterCustomers() {
    const keyword = this.data.keyword.trim().toLowerCase();
    const rows = this.rows || [];
    this.setData({
      visible: rows.filter(r => (!this.data.vipOnly || r.vip) &&
        [r.name, r.contact, r.industry].some(s => s.toLowerCase().includes(keyword))),
      pending: rows.filter(r => r.state === 'pending').length,
      failed: rows.filter(r => r.state === 'failed').length,
    });
  },
});
