// 仅保存在当前小程序进程内。客户详情请求成功后才能恢复。
const customers = new Map();
const pending = new Map();
const warnings = new Map();
let session = '';

function clear() {
  customers.clear();
  pending.clear();
  warnings.clear();
  session = '';
}

function entries(token, id) {
  if (session !== token) {
    clear();
    session = token;
  }
  return customers.get(id) || [];
}

function view(token, id, version) {
  const list = entries(token, id);
  const current = list.find(entry => entry.report.version === version) || list[0];
  return {
    report: current ? current.report : null,
    reportStale: current ? current.stale : false,
    versions: list.map(entry => entry.report.version),
    reportError: warnings.get(id) || '',
  };
}

function remember(token, id, report, stale) {
  const others = entries(token, id).filter(entry => entry.report.version !== report.version);
  customers.delete(id);
  warnings.delete(id);
  customers.set(id, [{ report, stale }, ...others.slice(0, 2)]);
  if (customers.size > 10) customers.delete(customers.keys().next().value);
  return view(token, id);
}

function markStale(token, id) {
  if (session !== token) return;
  const job = pending.get(id);
  if (job) job.stale = true;
  for (const entry of customers.get(id) || []) entry.stale = true;
}

function forget(token, id) {
  if (session !== token) return;
  customers.delete(id);
  warnings.delete(id);
  const job = pending.get(id);
  if (job) job.invalid = true;
}

function current(token, id) {
  return session === token && pending.get(id);
}

// 仅合并用户已确认的请求。页面卸载不取消已交给服务端的任务。
function start(token, id, generate, getToken) {
  entries(token, id);
  if (pending.has(id)) return pending.get(id);
  const job = { stale: false, invalid: false };
  pending.set(id, job);
  job.done = (async () => {
    try {
      const report = await generate();
      if (current(token, id) !== job || token !== getToken() || job.invalid) return null;
      return remember(token, id, report, job.stale);
    } catch (error) {
      if (current(token, id) !== job || token !== getToken() || job.invalid) return null;
      const message = error && error.message;
      if (message === '无权分析该客户' || message === '客户不存在') {
        forget(token, id);
      } else if (message !== '该客户暂无聊天记录，无法分析') {
        warnings.set(id, '未能确认生成结果，后台可能已保存新版本，请勿重复提交。');
        if (warnings.size > 10) warnings.delete(warnings.keys().next().value);
      }
      throw error;
    } finally {
      if (current(token, id) === job) pending.delete(id);
    }
  })();
  return job;
}

module.exports = { clear, view, markStale, forget, current, start };
