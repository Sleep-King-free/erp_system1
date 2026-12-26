// 仅按显式角色排版，原始 content 仍用于搜索和保存。
function conversation(content) {
  const lines = content.split(/\r?\n/);
  if (lines.length > 120) return [{ key: 0, role: 'note', text: content }];
  return lines.map((text, key) => {
    const match = text.match(/^\s*(客户|销售|业务员)\s*[：:]\s*(.+)$/);
    if (!match) return { key, role: 'note', text };
    return { key, role: match[1] === '客户' ? 'client' : 'sales', label: match[1], text: match[2] };
  }).filter(line => line.text.trim());
}

const analyze = require('./report');
const recent = require('./recent-reports');
const followUp = require('./follow-up');
const { getToken } = require('./request');
module.exports = function createDetail(request, wx) {
  return {
    data: {
      followOpen: false, followDraft: null, followRows: [], followError: '', followToday: '',
      followQuery: '', followCount: 0, followMatches: 0, followPage: 1, followPages: 1,
      compareVersions: [], comparison: null,
      reportOpen: false, analyzing: false, reportPending: false, report: null, versions: [], reportError: '', reportStale: false, review: null,
      importing: false, fromFile: false, importError: '',
      levelSaving: false, levelError: '',
      chatOpen: false, saving: false, reading: false, chatError: '',
      draft: '', query: '', chats: [], visibleChats: [],
      customer: null, loading: true, error: '',
      orders: [], orderPage: 0, orderTotal: 0,
      orderLoading: false, orderError: '', ordersFinished: false,
    },

    ...followUp.methods(getToken),

    onLoad(options) {
      this.detailToken = wx.getStorageSync ? getToken() : '';
      this.customerId = String(options.id || '');
      this.setData({ chatOpen: options.view === 'chat' });
      return this.loadCustomer();
    },

    async loadCustomer() {
      if (this.data.analyzing) return;
      if (!/^[1-9]\d*$/.test(this.customerId || '')) {
        this.setData({ customer: null, loading: false, error: '客户编号无效，请返回列表重新选择' });
        return;
      }
      if (this.data.importing || this.data.levelSaving || this.data.saving || this.data.reading || this.pending || this.data.orderLoading) return;
      this.pending = true;
      this.setData({ loading: true, error: '', levelError: '', customer: null,
        orders: [], orderPage: 0, orderTotal: 0, orderError: '', ordersFinished: false });
      try {
        const result = await request({ url: '/customers/' + this.customerId });
        if (this.disposed) return;
        if (this.detailToken && this.detailToken !== getToken()) throw new Error('登录状态已变更，请重新打开客户。');
        if (!result || String(result.id) !== this.customerId) {
          throw new Error('客户资料返回异常，请重试');
        }
        if (this.detailToken) {
          this.setData(followUp.open(this.detailToken, this.customerId));
          const version = this.data.report && this.data.report.version;
          this.setData(recent.view(this.detailToken, this.customerId, version));
          analyze.resume(this, getToken);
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
        if (!this.disposed) {
          recent.forget(this.detailToken, this.customerId);
          if ([401, 403, 404].includes(error.statusCode)) followUp.forget(this.detailToken, this.customerId);
          this.setData({ followRows: [], followDraft: null });
          this.setData({ report: null, versions: [], review: null, error: error.message || '客户资料加载失败，请重试' });
        }
      } finally {
        this.pending = false;
        if (!this.disposed) this.setData({ loading: false });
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
        if (this.disposed) return;
        if (!result || !Array.isArray(result.items) || !Number.isSafeInteger(result.total) || result.total < 0 ||
            result.page !== page || result.page_size !== 20 || result.items.length > result.page_size) {
          throw new Error('订单数据返回异常，请重试');
        }
        const previous = page === 1 ? [] : this.data.orders;
        const seen = new Set(previous.map(order => order.id));
        for (const item of result.items) {
          if (!item || item.customer_id !== Number(this.customerId) || !Number.isInteger(item.id)) {
            throw new Error('订单与客户不匹配，请重试');
          }
          seen.add(item.id);
        }
        const expected = Math.min(result.page_size, result.total - previous.length);
        if ((page > 1 && result.total !== this.data.orderTotal) ||
            result.items.length !== expected || seen.size !== previous.length + result.items.length) {
          // 只重置订单分页，宽屏会话也能直接重试，无需刷新客户资料。
          this.setData({ orders: [], orderPage: 0, orderTotal: 0, ordersFinished: false });
          throw new Error('订单列表已变化或返回不完整，请从第一页重新加载');
        }
        const incoming = result.items.map((item) => ({
          id: item.id,
          amount: item.amount == null ? '未填写' : String(item.amount),
          date: item.order_date || '未填写日期',
          salesName: item.sales_name || (item.sales_id ? '#' + item.sales_id : '未填写业务员'),
        }));
        const orders = previous.concat(incoming);
        this.setData({ orders, orderPage: page, orderTotal: result.total,
          ordersFinished: orders.length === result.total });
      } catch (error) {
        if (!this.disposed) this.setData({ orderError: error.message || '订单加载失败，请重试' });
      } finally { if (!this.disposed) this.setData({ orderLoading: false }); }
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
        if (this.notifyList) this.notifyList({ vip: level === 'VIP' });
        wx.showToast({ title: '已设为' + level, icon: 'success' });
      } catch (error) {
        this.setData({ levelError: '未确认等级变更，请下拉刷新核对。' });
      } finally {
        this.setData({ levelSaving: false });
      }
    },

    selectPane(e) {
      const tab = e.currentTarget.dataset.tab;
      if (this.data.analyzing || this.data.importing || this.data.saving || this.data.reading) return;
      if (tab === 'chat' && !this.data.chatOpen) return this.toggleChat();
      if (tab === 'chat' && this.data.review) {
        this.setData({ review: null });
        return this.readChats();
      }
      if (tab !== 'chat') this.setData({ chatOpen: false, reportOpen: tab === 'report', followOpen: tab === 'follow', review: null });
    },

    compareVersion(e) {
      const { report, reportOpen, analyzing, reportPending } = this.data;
      if (!reportOpen || !report || report.fallback || analyzing || reportPending || this.disposed) return;
      if (!this.detailToken || this.detailToken !== getToken()) {
        this.setData({ report: null, versions: [], comparison: null, reportError: '登录状态已变更，请重新打开客户。' });
        return;
      }
      const version = Number(e.currentTarget.dataset.version);
      this.setData({ comparison: recent.compare(this.detailToken, this.customerId, report.version, version) });
    },

    selectVersion(e) {
      if (!this.data.reportOpen || this.data.analyzing || this.data.reportPending || this.disposed) return;
      if (!this.detailToken || this.detailToken !== getToken()) {
        this.setData({ report: null, versions: [], reportError: '登录状态已变更，请重新打开客户。' });
        return;
      }
      const version = Number(e.currentTarget.dataset.version);
      if (this.data.versions.includes(version)) {
        this.setData(recent.view(this.detailToken, this.customerId, version));
      }
    },

    reviewSource(e) {
      const { report, reportOpen, analyzing, reading } = this.data;
      if (!reportOpen || !report || report.fallback || analyzing || this.data.reportPending || reading || this.disposed) return;
      if (!this.detailToken || this.detailToken !== getToken()) {
        this.setData({ report: null, versions: [], reportError: '登录状态已变更，请重新打开客户。' });
        return;
      }
      const id = Number(e.currentTarget.dataset.field);
      const field = report.fields.find(row => row.id === id);
      if (id !== 0 && !field) return;
      const review = { title: field ? field.title : '全部记录', source: field ? field.source : '' };
      this.setData({ review, chatOpen: true, reportOpen: false, visibleChats: [] });
      return this.readChats();
    },

    generateReport() {
      return analyze(this, request, wx, getToken);
    },

    toggleChat() {
      if (this.data.importing || this.data.saving || this.data.reading) return;
      this.setData({ chatOpen: !this.data.chatOpen, reportOpen: false, followOpen: false });
      if (this.data.chatOpen) return this.readChats();
    },

    filterChats(e) {
      const query = e.detail.value.trim().toLowerCase();
      this.setData({ query: e.detail.value, visibleChats: this.data.chats.filter(r =>
        r.content.toLowerCase().includes(query)) });
    },

    onUnload() {
      this.disposed = true;
    },

    async importChat() {
      const { saving, reading, importing, customer, draft } = this.data;
      if (!customer || saving || reading || importing) return;
      if (!wx.chooseMessageFile || !wx.getFileSystemManager) {
        this.setData({ importError: '当前环境无法选择文件，请手动粘贴。' });
        return;
      }
      const id = this.customerId;
      this.setData({ importing: true, importError: '' });
      try {
        const result = await new Promise((resolve, reject) => wx.chooseMessageFile({
          count: 1, type: 'file', extension: ['txt', 'TXT'],
          success: resolve, fail: reject,
        }));
        if (this.disposed || this.customerId !== id) return;
        const file = result.tempFiles && result.tempFiles[0];
        if (!file || !file.path || !/\.txt$/i.test(file.name || file.path)) {
          throw new Error('请选择 .txt 文本文件。');
        }
        if (file.size > 32768) throw new Error('文件过大，请拆分为每份不超过 5000 字符。');
        const { data } = await new Promise((resolve, reject) => wx.getFileSystemManager().readFile({
          filePath: file.path, encoding: 'utf8', success: resolve, fail: reject,
        }));
        if (this.disposed || this.customerId !== id) return;
        if (typeof data !== 'string' || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffd]/.test(data)) {
          throw new Error('无法识别文本，请另存为 UTF-8 编码的 TXT 文件。');
        }
        const text = data.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
        if (!text) throw new Error('文件没有文字，请重新选择。');
        if (text.length > 5000) throw new Error('超过 5000 字符，请拆分后重新导入。');
        if (draft) {
          const answer = await new Promise((resolve, reject) => wx.showModal({
            title: '替换当前草稿？', content: '导入后会替换输入框中的文字，已保存的记录不受影响。',
            confirmText: '替换', cancelText: '保留草稿', success: resolve, fail: reject,
          }));
          if (!answer.confirm) return;
        }
        if (!this.disposed && this.customerId === id && this.data.draft === draft) {
          this.setData({ draft: text, fromFile: true });
        }
      } catch (e) {
        if (!this.disposed && this.customerId === id && !/cancel/i.test(e && e.errMsg || '')) {
          this.setData({ importError: e instanceof Error ? e.message : '读取失败，请重选文件或粘贴内容。' });
        }
      } finally {
        if (!this.disposed) this.setData({ importing: false });
      }
    },

    editChat(e) {
      const draft = e.detail.value;
      this.setData({ draft, fromFile: !!draft && this.data.fromFile, importError: '' });
    },

    async readChats() {
      if (this.data.importing || this.data.saving || this.data.reading || !this.data.customer) return;
      this.setData({ reading: true, chatError: '' });
      const id = Number(this.customerId);
      try {
        const rows = await request({ url: '/chat-records', data: { customer_id: id }, loading: false });
        if (this.disposed) return;
        if (this.detailToken && this.detailToken !== getToken()) {
          this.setData({ report: null, versions: [], review: null, chats: [], visibleChats: [], chatError: '登录状态已变更，请重新打开客户。' });
          return;
        }
        if (!Array.isArray(rows) || rows.some(r => !r || r.customer_id !== id || typeof r.content !== 'string')) {
          throw new Error('聊天记录异常，请重新加载');
        }
        const chats = rows.map(r => ({ id: r.id, content: r.content,
          lines: conversation(r.content), source: r.channel === 'TXT导入' ? 'TXT 导入' : '',
          time: (r.occurred_at || '').replace('T',' ').slice(0,16) })).reverse();
        const review = this.data.review;
        if (review) {
          const source = review.source.replace(/\r\n/g, '\n');
          this.setData({ chats, visibleChats: chats.filter(row => row.content.replace(/\r\n/g, '\n').includes(source)) });
        } else {
          this.setData({ chats });
          this.filterChats({ detail: { value: this.data.query } });
        }
      } catch (e) {
        if (!this.disposed) this.setData({ chatError: e.message || '读取失败' });
      } finally { if (!this.disposed) this.setData({ reading: false }); }
    },

    async saveChat() {
      if (this.data.importing || this.data.saving || this.data.reading || this.data.chatError || !this.data.customer) return;
      const content = this.data.draft.trim();
      if (!content) return wx.showToast({ title: '请填写聊天内容', icon: 'none' });
      this.setData({ saving: true });
      const id = Number(this.customerId);
      try {
        const row = await request({ url: '/chat-records', method: 'POST',
          data: { customer_id: id, content, channel: this.data.fromFile ? 'TXT导入' : '手动录入' } });
        if (!row || !row.id || row.customer_id !== id) throw new Error();
        recent.markStale(this.detailToken, this.customerId);
        this.setData({ draft: '', query: '', fromFile: false, importError: '', reportStale: !!this.data.report, reportError: '' });
        if (this.notifyList) this.notifyList({ message: row });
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
  };
};
