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
    pending: 0, failed: 0, previewing: false, wide: false, panels: [], selectedId: 0 },

  onShow() {
    const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync && wx.getSystemInfoSync();
    this.resize(info && info.windowWidth);
    return this.loadCustomers();
  },
  onResize(event) { this.resize(event.size.windowWidth); },
  resize(width) {
    // 缩窄时保留正在编辑的详情，改成单栏并显示返回入口。
    this.setData({ wide: width >= 760 });
  },
  onHide() {
    this.generation++;
    if (this.data.previewing) this.setData({ previewing: false });
  },
  onUnload() { this.generation++; },
  onPullDownRefresh() {
    return this.loadCustomers().finally(() => wx.stopPullDownRefresh());
  },

  async loadCustomers() {
    const sameUser = this.token === getToken();
    if (!sameUser || !this.drafts) this.drafts = new Map();
    const selected = sameUser ? this.data.selectedId : 0;
    if (selected && !this.rememberPanel()) return this.morePreviews();
    this.setData({ panels: [], selectedId: 0 });
    const generation = this.generation = (this.generation || 0) + 1;
    this.token = getToken();
    this.rows = [];
    this.setData({ loading: true, error: '', visible: [], previewing: false, pending: 0, failed: 0 });
    try {
      const result = await request({ url: '/customers' });
      if (generation !== this.generation || this.token !== getToken()) return;
      if (!Array.isArray(result)) throw Error('客户数据格式异常，请重试');
      this.rows = result.map(contact);
      const allowed = new Set(this.rows.map(row => row.id));
      for (const id of this.drafts.keys()) if (!allowed.has(id)) this.drafts.delete(id);
      if (selected && allowed.has(selected)) this.openPanel(selected);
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
          const result = summary(chats, row.id);
          if (!row.latest || result.latest >= row.latest) Object.assign(row, result);
        } catch (_) {
          if (!active()) return;
          if (!row.latest) row.state = 'failed';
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
    const id = Number(event.currentTarget.dataset.id);
    if (this.token !== getToken()) return;
    if (this.data.wide || (this.drafts && this.drafts.has(id))) {
      if (id !== this.data.selectedId && this.rememberPanel()) this.openPanel(id);
      return;
    }
    wx.navigateTo({ url: '/pages/customer-detail/customer-detail?id=' + encodeURIComponent(id) + '&view=chat' });
  },
  rememberPanel() {
    const id = this.data.selectedId;
    if (!id) return true;
    const panel = this.selectComponent('#conversation');
    // 连续点击时，原生组件可能尚未切换到当前选中的客户。
    if (!panel || !panel.data.session || panel.data.session.id !== id) return false;
    const { saving, importing, levelSaving, draft, fromFile } = panel.data;
    if (saving || importing || levelSaving || panel.data.analyzing) {
      wx.showToast({ title: '正在处理，请稍后切换', icon: 'none' });
      return false;
    }
    if (draft) this.drafts.set(id, { draft, fromFile });
    else this.drafts.delete(id);
    return true;
  },
  openPanel(id) {
    if (!this.rows.some(row => row.id === id)) return;
    const saved = this.drafts.get(id) || { draft: '', fromFile: false };
    this.setData({ selectedId: id, panels: [{ id, ...saved }] });
  },
  closePanel() {
    if (this.rememberPanel()) this.setData({ panels: [], selectedId: 0 });
  },
  panelUpdated(event) {
    const { id, vip, message } = event.detail;
    if (this.token !== getToken() || id !== this.data.selectedId) return;
    const row = this.rows.find(r => r.id === id);
    if (!row) return;
    if (typeof vip === 'boolean') row.vip = vip;
    if (message && message.customer_id === id && Number.isInteger(message.id) &&
        typeof message.content === 'string' && (!message.occurred_at || typeof message.occurred_at === 'string')) {
      this.drafts.delete(id);
      Object.assign(row, summary([message], id));
      this.rows.sort((a,b) => b.latest - a.latest || a.id - b.id);
    }
    this.filterCustomers();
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
