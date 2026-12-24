const recent = require('./recent-reports');
const labels = new Map([
  ['personality_type', '性格类型'], ['budget', '预算'], ['authority', '决策权'],
  ['need', '需求'], ['timeline', '时间安排'],
]);
const text = value => typeof value === 'string' ? value.trim() : '';
const positive = value => Number.isSafeInteger(value) && value > 0;

function formatReport(raw, id) {
  if (!raw || raw.customer_id !== Number(id) || !positive(raw.id) ||
      !positive(raw.version) || !Array.isArray(raw.fields)) throw new Error('invalid report');
  const sections = [
    ['客户概况', raw.summary], ['性格类型', raw.personality_type],
    ['性格分析', raw.personality_analysis], ['沟通建议', raw.companion_advice],
    ['行动建议', raw.action_suggestions],
  ].map(([title, value]) => ({ title, value: text(value) })).filter(row => row.value);
  // 现有接口以此前缀标记示例数据，不向销售展示占位结论。
  if (sections.some(row => row.value.startsWith('（降级）'))) {
    return { version: raw.version, fallback: true };
  }
  const fields = raw.fields.map(row => {
    if (!row || !positive(row.id) || !text(row.field_key)) throw new Error('invalid field');
    const score = row.credibility;
    const scored = Number.isInteger(score) && score >= 0 && score <= 100;
    return {
      id: row.id, key: row.field_key, title: labels.get(row.field_key) || row.field_key,
      value: text(row.value) || '未提供', source: text(row.source_text),
      confidence: scored ? score + '%' : '未提供',
      guidance: !scored ? '请核对原文' : score >= 80 ? 'AI 生成' : score >= 50 ? '待人工确认' : '仅供参考',
      caution: scored && score < 50,
    };
  });
  if (!sections.length && !fields.length) throw new Error('empty report');
  return { version: raw.version, sections, fields, fallback: false };
}

async function follow(page, job, getToken) {
  const token = page.detailToken;
  const id = page.customerId;
  const visible = () => !page.disposed && page.customerId === id && page.reportJob === job;
  page.reportJob = job;
  page.setData({ reportPending: true, reportError: '' });
  try {
    const result = await job.done;
    if (!visible() || token !== getToken()) return;
    if (result) page.setData(result);
    else page.setData({ report: null, versions: [], reportError: '客户访问状态已变化，请重新打开客户。' });
  } catch (error) {
    if (token !== getToken()) return;
    const message = error && error.message;
    const denied = message === '无权分析该客户' || message === '客户不存在';
    if (!visible()) return;
    if (denied) page.setData({ report: null, versions: [] });
    page.setData({ reportError: denied ? message :
      message === '该客户暂无聊天记录，无法分析' ? '请先在聊天记录中保存一条对话。' :
        recent.view(token, id).reportError });
  } finally {
    if (visible()) {
      if (token !== getToken()) page.setData({ report: null, versions: [], reportError: '登录状态已变更，请重新打开客户。' });
      page.setData({ reportPending: false });
      page.reportJob = null;
    }
  }
}

module.exports = async function analyze(page, request, wx, getToken) {
  const id = page.customerId;
  const token = getToken();
  const active = () => !page.disposed && page.customerId === id && token === getToken();
  if (!active() || !page.data.customer || !page.data.reportOpen || page.data.analyzing || page.data.reportPending) return;
  if (!token || token !== page.detailToken) {
    page.setData({ report: null, versions: [], reportError: '登录状态已变更，请重新打开客户。' });
    return;
  }
  const running = recent.current(token, id);
  if (running) return follow(page, running, getToken);
  page.setData({ analyzing: true });
  try {
    const answer = await new Promise((resolve, reject) => wx.showModal({
      title: '生成客户分析报告？',
      content: '将把该客户全部已保存的聊天记录提交给 AI 分析，保存新版本，并可能自动添加标签或创建审核任务。请确认已获授权。',
      confirmText: '确认生成', success: resolve, fail: reject,
    }));
    if (!answer.confirm || !active()) return;
    const job = recent.start(token, id, async () => {
      const raw = await request({ url: '/reports/analyze/' + id, method: 'POST', quiet: true, timeout: 90000 });
      return formatReport(raw, id);
    }, getToken);
    await follow(page, job, getToken);
  } catch (_) {
    if (active()) page.setData({ reportError: '未能打开确认框，尚未提交。' });
  } finally {
    if (!page.disposed && page.customerId === id) {
      if (!active()) page.setData({ report: null, versions: [], reportError: '登录状态已变更，请重新打开客户。' });
      page.setData({ analyzing: false });
    }
  }
};

module.exports.resume = function resume(page, getToken) {
  const job = recent.current(page.detailToken, page.customerId);
  if (job && job !== page.reportJob) return follow(page, job, getToken);
};
