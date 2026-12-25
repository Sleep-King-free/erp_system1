// 只测试离线包内容与交互逻辑，像素布局另行在浏览器中复核。
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { build, assets } = require('./build.cjs');
const html = build();
assert(!/https?:|fetch\(|XMLHttpRequest|__STEPS__|__QA__/.test(html));
assert.equal((html.match(/<strong>[^<]+？<\/strong>/g) || []).length, 5);
const nodes = new Map();
function get(key) {
  if (key === 'dialog[open]') return [...nodes.values()].find(node => node.open);
  if (!nodes.has(key)) nodes.set(key, {
    children: [], hidden: true, clientWidth: 390, clientHeight: 550, offsetLeft: 0,
    style: {}, dataset: {},
    get offsetWidth() { return parseFloat(this.style.width) || 300; },
    get offsetHeight() { return this.offsetWidth*1.5; },
    classList: { toggle() {} },
    appendChild(node) { node.offsetLeft = this.children.length * 90; this.children.push(node); },
    setAttribute(k,v) { this[k] = v; if(k==='data-scale') this.dataset.scale=v; },
    showModal() { this.open = true; },
    close() { this.open = false; },
  });
  return nodes.get(key);
}
const document = {
  querySelector: get,
  createElement: () => get(Symbol()),
  querySelectorAll: () => [get('#answers'), get('#photo')],
};
const window = { scrollY: 340, scrollTo(x,y) { this.scrollY = y; } };
const ctx = vm.createContext({document,window});
vm.runInContext(html.split('<script>')[1].split('</script>')[0],ctx,{timeout:2000});
const index = () => vm.runInContext('index',ctx);
const key = key => document.onkeydown({key, preventDefault() {}});
assert.equal(get('nav').children.length,8);
assert.equal(vm.runInContext('steps.reduce((s,r)=>s+r[6],0)',ctx),180);
for (let i=0; i<assets.length; i++) {
  assert.equal(get('h1').textContent,assets[i][0]);
  assert.equal(get('nav').children[i]['aria-current'],'true');
  const source = path.resolve(__dirname,'../../../server/build',assets[i][2]);
  assert.deepEqual(Buffer.from(get('#zoom img').src.split(',')[1],'base64'),fs.readFileSync(source));
  get('#zoom').onclick();
  assert.equal(get('#photo img').src,get('#zoom img').src);
  key('ArrowRight');
  assert.equal(index(),i);
  const photo = get('#photo img');
  assert.equal(photo.dataset.scale,'1');
  get('#double').onclick();
  assert.equal(photo.offsetWidth,600);
  get('#triple').onclick();
  assert.equal(photo.offsetWidth,900);
  get('#fit').onclick();
  photo.onclick({offsetX:225,offsetY:300});
  assert.equal(get('#viewport').scrollLeft,480);
  assert.equal(get('#viewport').scrollTop,625);
  assert.equal(get('#triple')['aria-pressed'],'true');
  assert.equal(get('#photo').open,true);
  get('#closePhoto').onclick();
  assert.equal(get('#photo').open,false);
  get('#next').onclick();
}
assert.equal(index(),0);
get('#notes').onclick();
assert(!get('aside').hidden);
get('#faq').onclick();
assert(get('#answers').open);
key('End');
assert.equal(index(),0);
get('#answers').onclick({target:{tagName:'BUTTON'}});
get('nav').children[3].onclick();
for (const [action,expected] of [['ArrowLeft',2],['PageDown',3],['End',7],['PageUp',6],['Home',0]]) {
  window.scrollY = 500;
  key(action);
  assert.equal(index(),expected);
  assert.equal(window.scrollY,0);
}
console.log('PASS 8 original screenshots, 180 seconds, 5 questions, offline content, controls and dialog isolation');
