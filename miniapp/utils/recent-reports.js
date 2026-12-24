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
    compareVersions: list.filter(entry => entry !== current && !entry.report.fallback)
      .map(entry => entry.report.version),
    comparison: null,
    reportError: warnings.get(id) || '',
  };
}

function parts(report) {
  const rows = new Map();
  for (const section of report.sections) rows.set('section:' + section.title, section);
  for (const field of report.fields) {
    const key = 'field:' + field.key;
    const value = field.value + ' · 可信度 ' + field.confidence + '\n原文依据 · ' + (field.source || '未提供');
    const previous = rows.get(key);
    rows.set(key, { title: field.title + '（字段）', value: previous ? previous.value + '\n' + value : value });
  }
  return rows;
}

function compare(token, id, a, b) {
  if (!token || token !== session || a === b) return null;
  const reports = (customers.get(id) || []).map(entry => entry.report)
    .filter(report => !report.fallback && (report.version === a || report.version === b))
    .sort((left, right) => left.version - right.version);
  if (reports.length !== 2) return null;
  const [before, after] = reports.map(parts);
  const changes = [];
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const left = before.get(key), right = after.get(key);
    if (left && right && left.value === right.value) continue;
    changes.push({ key, title: (left || right).title,
      before: left ? left.value : '该版未提供', after: right ? right.value : '该版未提供' });
  }
  return { from: reports[0].version, to: reports[1].version, changes };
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

module.exports = { clear, view, compare, markStale, forget, current, start };
