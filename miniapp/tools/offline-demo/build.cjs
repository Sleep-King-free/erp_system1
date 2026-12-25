// 从已验收的本地截图和讲稿生成独立 HTML，不扫描其他目录，不覆盖文件。
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../../..');
const assets = [
  ["客户说了什么？","客户提出两个条件，预算在三万元以内，先看演示。销售随后问周四下午是否方便。","w3-sim-20261224-234824/report1.jpg"],
  ["把对话整理成行动建议","销售确认后生成报告。示例中已经生成三版，当前回看第 2 版。","w3-sim-20261224-234824/selected.jpg"],
  ["预算明确，时间待确认","示例中预算为 90%，时间安排为 45%。两个分数表达的是不同程度的把握。","w3-sim-20261224-234824/fields.jpg"],
  ["回到客户的原话","点“核对原文”，查看匹配的整条记录，确认说话人和上下文。","w3-sim-20261224-234824/evidence.jpg"],
  ["谁来复核？","管理员能按报告号定位待审核任务。当前列表只读。","w4-compare-20261225-000644/preview1120.png"],
  ["“扩产”会打上什么标签？","输入“明年扩产，预算待确认”，页面试算命中“产能升级”和“已提预算”。","w4-ui-20261225-113849/verified1120.png"],
  ["建议和事实分开记录","行动建议留在参考区。销售收到客户回复后，再手动填写沟通结果和下次时间。","w4-ui-20261225-113849/follow.jpg"],
  ["下次联系前，知道该做什么","跟进时间线保留结果、参考版本和计划时间，可按内容或日期查找。","w4-ui-20261225-113849/saved.jpg"],
];

function read(relative) {
  let current = root;
  for (const part of relative.split('/')) {
    current = path.join(current, part);
    if (fs.lstatSync(current).isSymbolicLink()) throw Error('不支持链接路径 ' + relative);
  }
  return fs.readFileSync(current);
}

function build() {
  const guide = read('miniapp/tools/demo-guide.md').toString().replace(/\r/g, '');
  const sections = [...guide.matchAll(/^### (\d+)\. (.+?)（(\d+) 秒）\n\n(.+)\n\n画面标注为(.+)。$/gm)];
  const questions = [...guide.matchAll(/^\*\*(.+?)\*\*\n\n(.+)$/gm)];
  if (sections.length !== assets.length || !questions.length) throw Error('讲稿章节或问答格式不完整');
  const steps = sections.map(([, n, label, seconds, note, flag], i) => {
    if (Number(n) !== i + 1) throw Error('请检查章节顺序');
    const [title, lead, file] = assets[i];
    const bytes = read('server/build/' + file);
    const jpg = file.endsWith('.jpg');
    if (bytes.readUInt16BE() !== (jpg ? 0xffd8 : 0x8950)) throw Error('截图格式异常 ' + file);
    return [label, title, lead, note, flag, 'data:image/' + (jpg?'jpeg':'png') + ';base64,' + bytes.toString('base64'), Number(seconds)];
  });
  const escape = s => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const qa = questions.map(([, q, a]) => '<strong>' + escape(q) + '</strong><p>' + escape(a) + '</p>').join('\n');
  return read('miniapp/tools/offline-demo/template.html').toString()
    .replace('__QA__', () => qa)
    .replace('__STEPS__', () => JSON.stringify(steps).replaceAll('<','\\u003c'));
}

if (require.main === module) {
  const html = build();
  const base = path.join(root, 'server/build');
  const out = fs.mkdtempSync(path.join(base, 'demo-'));
  const file = path.join(out, 'index.html');
  fs.writeFileSync(file, html, { flag: 'wx' });
  console.log(file);
}
module.exports = { build, assets };
