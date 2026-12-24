const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const base = path.join(__dirname, '../pages/customer-detail/customer-detail');
let page, text, cancel = false, replace = false, fail = false;
const file = { name: 'test.TXT', path: 'mock.txt', size: 100 };
const posts = [];
const wx = {
  chooseMessageFile(o) {
    if (cancel) return o.fail({errMsg:'chooseMessageFile:fail cancel'});
    o.success({tempFiles:[file]});
  },
  getFileSystemManager: () => ({
    readFile(o) {
      assert.equal(o.encoding, 'utf8');
      if (fail) return o.fail({errMsg:'readFile:fail'});
      o.success({data:text});
    }
  }),
  showModal(o) { o.success({confirm:replace}); },
  showToast() {}
};
async function request(o) {
  if (o.method === 'POST') {
    const row = {id:posts.length+1,...o.data};
    posts.push(row);
    return row;
  }
  return posts;
}
vm.runInNewContext(fs.readFileSync(base+'.js','utf8'), {
  Page: p => { page=p; }, wx, require: name => name.endsWith('/customer-detail') ? require('../utils/customer-detail') : ({request})
});
page.setData = patch => Object.assign(page.data,patch);
page.customerId='7';
page.setData({customer:{name:'测试客户'},chatOpen:true,loading:false});
const edit=value=>page.editChat({detail:{value}});
(async()=>{
  for (const [,handler] of fs.readFileSync(base+'.wxml','utf8').matchAll(/bind(?:tap|input)="(\w+)"/g))
    assert.equal(typeof page[handler],'function');
  edit('草稿');
  for(text of ['  ','x'.repeat(5001),'\ufffd','\0']){
    await page.importChat();
    assert.ok(page.data.importError);
    assert.equal(page.data.draft,'草稿');
  }
  text='\ufeff客户：灯具\r\n销售：报价';
  file.name='a.pdf'; await page.importChat(); assert.ok(page.data.importError);
  file.name='a.txt'; file.size=40000; await page.importChat(); assert.ok(page.data.importError);
  file.size=100; fail=true; await page.importChat();assert.ok(page.data.importError);
  fail=false;cancel=true; await page.importChat();assert.equal(page.data.importError,'');
  cancel=false; await page.importChat();assert.equal(page.data.draft,'草稿');
  replace=true;await page.importChat();
  assert.equal(page.data.draft,'客户：灯具\n销售：报价');
  assert.equal(posts.length,0);
  edit(page.data.draft+'单');
  await Promise.all([page.saveChat(),page.saveChat()]);
  assert.equal(posts.length,1);
  assert.equal(posts[0].customer_id,7);
  assert.equal(posts[0].channel,'TXT导入');
  assert.equal(posts[0].content,'客户：灯具\n销售：报价单');
  assert.equal(page.data.draft,'');
  edit('手动');await page.saveChat();assert.equal(posts[1].channel,'手动录入');
  text='字'.repeat(5000);await page.importChat();assert.equal(page.data.draft.length,5000);
  console.log('PASS: import preview, cancel, draft, validation, binding, save once, manual input');
})().catch(e=>{console.error(e);process.exitCode=1});
