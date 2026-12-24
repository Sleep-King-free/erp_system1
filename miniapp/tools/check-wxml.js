// check-wxml.js —— 粗略校验 WXML 用到的变量是否都在 JS 的 data 里定义
// 用法：node check-wxml.js（在 miniapp 目录下）
const fs = require('fs');
const path = require('path');

// 从 JS 的 data 块里提取顶层字段名
function dataKeys(jsPath) {
  const src = fs.readFileSync(jsPath, 'utf8');
  const start = src.indexOf('data: {');
  if (start === -1) return new Set();
  // 从 data: { 往后做简单的括号配平，取出整个对象体
  let depth = 0;
  let begin = -1;
  let body = '';
  for (let i = start; i < src.length; i++) {
    const c = src[i];
    if (c === '{') {
      depth++;
      if (depth === 1) begin = i + 1;
    } else if (c === '}') {
      depth--;
      if (depth === 0) {
        body = src.slice(begin, i);
        break;
      }
    }
  }
  const keys = new Set();
  const re = /(?:^|,)\s*([A-Za-z_][A-Za-z0-9_]*)\s*:/gm;
  let r;
  while ((r = re.exec(body))) keys.add(r[1]);
  return keys;
}

// 从 WXML 里提取 {{ }} 中的标识符
function wxmlVars(wxmlPath) {
  const src = fs.readFileSync(wxmlPath, 'utf8');
  const vars = new Set();
  const re = /\{\{([\s\S]*?)\}\}/g;
  let m;
  while ((m = re.exec(src))) {
    let expr = m[1];
    expr = expr.replace(/'[^']*'/g, '').replace(/"[^"]*"/g, '');
    const idRe = /(?<![.\w])([A-Za-z_][A-Za-z0-9_]*)/g;
    let i;
    while ((i = idRe.exec(expr))) {
      vars.add(i[1]);
    }
  }
  for (const [,alias] of src.matchAll(/wx:for-item="(\w+)"/g)) vars.delete(alias);
  return vars;
}

const RESERVED = new Set(['true', 'false', 'null', 'undefined', 'index', 'item', 'length']);

const pages = require('../app.json').pages.map(path => path.split('/').pop());
let bad = 0;
pages.forEach((p) => {
  const base = path.join(__dirname, '../pages', p, p);
  const jsPath = p === 'customer-detail' ? path.join(__dirname, '../utils/customer-detail.js') : base + '.js';
  const keys = dataKeys(jsPath);
  const vars = wxmlVars(base + '.wxml');
  const missing = [...vars].filter((v) => !keys.has(v) && !RESERVED.has(v));
  if (missing.length) {
    bad++;
    console.log('[!] ' + p + '  WXML 用了 data 里没有的变量: ' + missing.join(', '));
  } else {
    console.log('[OK] ' + p + '  data 字段: ' + [...keys].join(', '));
  }
});

console.log('\n结论: ' + (bad === 0 ? '全部通过' : bad + ' 个页面有问题'));
if (bad) process.exitCode = 1;
