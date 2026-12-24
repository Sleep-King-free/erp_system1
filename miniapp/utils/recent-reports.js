// 仅保存在当前小程序进程内。客户详情请求成功后才能恢复。
const customers = new Map();
let session = '';

function clear() {
  customers.clear();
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
  };
}

function remember(token, id, report) {
  const others = entries(token, id).filter(entry => entry.report.version !== report.version);
  customers.delete(id);
  customers.set(id, [{ report, stale: false }, ...others.slice(0, 2)]);
  if (customers.size > 10) customers.delete(customers.keys().next().value);
  return view(token, id);
}

function markStale(token, id) {
  if (session !== token) return;
  for (const entry of customers.get(id) || []) entry.stale = true;
}

function forget(token, id) {
  if (session === token) customers.delete(id);
}

module.exports = { clear, view, remember, markStale, forget };
