// 跟进接口尚未提供。只在当前登录的内存中保存，不复用聊天接口。
const customers = new Map();
let session = '';

function clear() {
  session = '';
  customers.clear();
}

function empty() {
  return { content: '', date: '', time: '', advice: '', version: 0 };
}

function stamp(now) {
  const pad = n => String(n).padStart(2, '0');
  return now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate()) +
    ' ' + pad(now.getHours()) + ':' + pad(now.getMinutes());
}

function open(token, id) {
  if (session !== token) {
    clear();
    session = token;
  }
  if (!customers.has(id)) customers.set(id, { draft: empty(), rows: [] });
  const state = customers.get(id);
  return { followDraft: state.draft, followRows: state.rows, followError: '', followToday: stamp(new Date()).slice(0, 10) };
}

function forget(token, id) {
  if (session === token) customers.delete(id);
}

function stateFor(page, getToken) {
  if (page.disposed || !page.data.customer) return;
  const token = getToken();
  if (!token || token !== session || token !== page.detailToken || !customers.has(page.customerId)) {
    page.setData({ followRows: [], followDraft: empty(), followError: '登录状态已变更，请重新打开客户。' });
    return;
  }
  return customers.get(page.customerId);
}

function methods(getToken) {
  return {
    followAdvice() {
      const { report, reportOpen, analyzing, reportPending } = this.data;
      if (!reportOpen || analyzing || reportPending || !report || report.fallback) return;
      const advice = report.sections.find(row => row.title === '行动建议');
      const state = stateFor(this, getToken);
      if (!advice || !state) return;
      state.draft = { ...state.draft, version: report.version, advice: advice.value };
      this.setData({ followDraft: state.draft, followOpen: true, chatOpen: false, reportOpen: false, followError: '' });
    },

    editFollow(e) {
      const state = stateFor(this, getToken);
      if (!state || !this.data.followOpen) return;
      const field = e.currentTarget.dataset.field;
      const draft = { ...state.draft };
      if (field === 'clearTime') draft.date = draft.time = '';
      else if (field === 'clearAdvice') { draft.advice = ''; draft.version = 0; }
      else if (['content','date','time'].includes(field)) draft[field] = e.detail.value;
      else return;
      state.draft = draft;
      this.setData({ followDraft: draft, followError: '' });
    },

    saveFollow() {
      const state = stateFor(this, getToken);
      if (!state || !this.data.followOpen) return;
      const { content, date, time, version } = state.draft;
      const error = followError => this.setData({ followError });
      if (!content.trim() || content.length > 1000) return error('请填写 1 至 1000 字的实际跟进情况。');
      const now = new Date();
      let next = '';
      if (date || time) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time))
          return error('请同时选择下次跟进的日期和时间，或清除时间。');
        const [year, month, day, hour, minute] = (date + '-' + time).split(/[-:]/).map(Number);
        const target = new Date(year, month - 1, day, hour, minute);
        next = date + ' ' + time;
        if (stamp(target) !== next || target <= now) return error('请选择有效且晚于当前时间的跟进时间。');
      }
      const row = { id: state.rows.length + 1, content: content.trim(), version, next, created: stamp(now) };
      state.rows = [row, ...state.rows];
      state.draft = empty();
      this.setData({ followRows: state.rows, followDraft: state.draft, followError: '' });
    },
  };
}

module.exports = { open, forget, clear, methods };
