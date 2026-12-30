// 离线测试，运行 node --test tests/studio.test.cjs。所有接口和事件节点均为内存桩。
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = readFileSync(path.join(__dirname, '../src/studio.js'), 'utf8');

function load(stubs = {}) {
  const env = {
    document: { querySelectorAll: () => [] }, $: () => ({}),
    fetch: () => assert.fail('本地写作不能发送请求'), ...stubs
  };
  return vm.runInNewContext(source + '\n;({ STUDIO_FIELDS, castingCopy, filmCopy, editorialCopy, studioAI, openWriter })', env);
}

const product = '金色吊带裙', idea = '海风与晨光';
const input = (choice, focus = 0) => ({ product, idea, choice, focus });
function checkRows(rows, count) {
  assert.equal(rows.length, count);
  assert.equal(new Set(rows.map(r => r.title)).size, count);
  for (const row of rows) {
    assert.deepEqual(Object.keys(row).sort(), ['text', 'title']);
    assert.ok(row.title.trim());
    assert.ok(row.text.includes(product) && row.text.includes(idea));
    assert.doesNotMatch(row.text, /undefined|\[object Object\]/);
    assert.ok(Object.getOwnPropertyDescriptor(row, 'text').writable);
  }
}

test('选角：六种写法分别返回 3 / 2 / 2 / 6 / 1 / 1 条，换气质和换身份分开', () => {
  const { castingCopy, STUDIO_FIELDS } = load();
  const counts = [3, 2, 2, 6, 1, 1];
  assert.equal(STUDIO_FIELDS.casting.choices.length, counts.length);
  STUDIO_FIELDS.casting.focus.forEach((_, focus) => {
    counts.forEach((count, choice) => {
      const rows = castingCopy(input(choice, focus));
      checkRows(rows, count);
      for (const row of rows) assert.match(row.text, /成年模特/);
      if (choice === 0) assert.equal(rows.filter(r => /推荐/.test(r.title) && /理由/.test(r.text)).length, 1);
      if (choice === 1) assert.notEqual(rows[0].text, rows[1].text);
      if (choice === 2) for (const row of rows) assert.match(row.text, /仅调整妆发/);
      if (choice === 3) {
        assert.deepEqual(Array.from(rows, row => row.title), ['正脸','45° 半侧脸','完整侧脸','全身正面','全身侧面','全身背面']);
        for (const row of rows) assert.match(row.text, /唯一身份参考/);
      }
      if (choice === 4) assert.match(rows[0].text, /头脚完整/);
      if (choice === 5) assert.match(rows[0].text, /4∶3 横幅/);
    });
  });
});

test('分镜：三条独立镜头从 0 秒起，连续版无缝写满 15 秒，声音和动作用同一时间基准', () => {
  const { filmCopy, STUDIO_FIELDS } = load();
  STUDIO_FIELDS.film.focus.forEach((name, focus) => {
    for (const choice of [0, 1]) {
      const rows = filmCopy(input(choice, focus));
      checkRows(rows, 3);
      rows.forEach(({title, text}, i) => {
        const start = choice ? i * 5 : 0;
        assert.ok(title.startsWith('A' + (i + 1)));
        assert.ok(text.startsWith(title + '　' + start + '–' + (start + 5) + ' 秒\n'));
        const times = Array.from(text.matchAll(/^(\d+)–(\d+) 秒　\S.+$/gm), m => [+m[1], +m[2]]);
        assert.deepEqual(times, Array.from({length:5}, (_, j) => [start + j, start + j + 1]));
        assert.match(text, /机位　/);
        assert.match(text, /声音　.+本镜第 [1-5] 秒.+无配乐、无旁白/);
      });
      assert.ok(rows.some(row => row.text.includes(name)));
    }
  });
});

test('大片：每个场景均支持九镜和三镜，编号连续，每镜含摄影、造型、动作及验收要求', () => {
  const { editorialCopy, STUDIO_FIELDS } = load();
  STUDIO_FIELDS.editorial.focus.forEach((_, focus) => {
    for (const choice of [0, 1]) {
      const rows = editorialCopy(input(choice, focus));
      checkRows(rows, choice ? 3 : 9);
      rows.forEach(({title, text}, i) => {
        assert.ok(title.startsWith(String(i + 1).padStart(2, '0') + ' · '));
        for (const label of ['场景','造型','摄影','动作','验收']) assert.ok(text.includes('\n' + label + '　'));
        assert.match(text, /\d+mm/);
      });
    }
  });
});

// 直接调用事件回调，检查编辑是否写回当前镜头以及实际导出的文本。
test('改写单镜后切走再切回，保留修改，空白稿禁止导出', async () => {
  const nodes = new Map(), saved = [];
  const node = () => ({
    value:'', children:[], classList:{toggle(){}}, addEventListener(){}, setAttribute(){}, removeAttribute(){}, showModal(){},
    scrollIntoView(){}, replaceChildren(...items) { this.children = items; },
    querySelector(key) { if (!nodes.has(key)) nodes.set(key, node()); return nodes.get(key); }
  });
  const { openWriter } = load({
    document: { querySelectorAll:() => [], createElement:node, body:{append(){}} },
    hEsc: String, Blob,
    download: async blob => { saved.push(await blob.text()); return true; }
  });
  openWriter('film');
  const body = nodes.get('.st-text'), tabs = nodes.get('.st-nav').children;
  const first = body.value;
  tabs[1].onclick();
  body.value = '手动修改第 2 镜'; body.oninput();
  tabs[0].onclick();
  assert.equal(body.value, first);
  tabs[1].onclick();
  assert.equal(body.value, '手动修改第 2 镜');
  await nodes.get('#stExport').onclick();
  assert.equal(saved.length, 1);
  assert.ok(saved[0].includes(first));
  assert.match(saved[0], /手动修改第 2 镜/);
  body.value = '   '; body.oninput();
  await nodes.get('#stExport').onclick();
  assert.equal(saved.length, 1);
});

const valid = Array.from({length:3}, (_, i) => ({title:'第' + (i+1) + '镜', text:'描述主体、场景、动作与光线，保留原有构图。'}));
function response(text) {
  const parts = [{thought:true,text:'内部内容不应混入结果'}, {text:text.slice(0, 5)}, {text:text.slice(5)}];
  return { ok:true, json:async () => ({ candidates:[{ content:{ parts } }] }) };
}
function request(reply, image = null) {
  const sent = [];
  const api = load({
    fetch:async (url, options) => { sent.push({url, ...options}); return reply(); },
    authHeaders:() => ({}), imgPart:async (file, size) => ({file, size})
  });
  const original = api.filmCopy(input(0)), before = JSON.stringify(original);
  const signal = new AbortController().signal;
  const call = api.studioAI('film', input(0), image, api.STUDIO_FIELDS.film, original,
    {base:'https://mock.invalid/', text:'test-model'}, signal);
  return {call,sent,signal, unchanged:() => assert.equal(JSON.stringify(original), before)};
}

test('模型：有效数组按顺序返回，不混入 thought 字段，不改变原稿', async () => {
  const { call, sent, signal, unchanged } = request(() => response(JSON.stringify(valid)), '模拟图片');
  assert.deepEqual(JSON.parse(JSON.stringify(await call)), valid);
  unchanged();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].method, 'POST');
  assert.equal(sent[0].signal, signal);
  assert.equal(sent[0].redirect, 'error');
  const payload = JSON.parse(sent[0].body);
  assert.equal(payload.generationConfig.responseMimeType, 'application/json');
  assert.deepEqual(payload.contents[0].parts[0], {file:'模拟图片',size:1280});
});

for (const [label, json] of [
  ['空结果', null], ['非数组', {}], ['缺镜头', valid.slice(0,2)], ['多镜头', [...valid,valid[0]]],
  ['空行', [null,...valid.slice(1)]],
  ...Object.entries({
    缺标题:{text:valid[0].text}, 空标题:{...valid[0],title:' '}, 超长标题:{...valid[0],title:'a'.repeat(121)},
    缺正文:{title:'A1'}, 正文非字符串:{...valid[0],text:[]}, 空正文:{...valid[0],text:'   '},
    正文过短:{...valid[0],text:'过短'}, 正文过长:{...valid[0],text:'a'.repeat(12001)}
  }).map(([key, row]) => [key, [row,...valid.slice(1)]])
]) {
  test('模型拒绝' + label + '，不重试、不替换原稿', async () => {
    const req = request(() => response(JSON.stringify(json)));
    await assert.rejects(req.call, /不完整/);
    assert.equal(req.sent.length, 1);
    req.unchanged();
  });
}

for (const [label,reply] of [
  ['非法 JSON', () => response('{bad')],
  ['缺失候选内容', () => ({ok:true,json:async () => ({candidates:[]})})],
  ['HTTP 429', () => ({ok:false,status:429})],
  ['网络中断', () => { throw new Error('离线'); }],
  ['取消请求', () => { throw new Error('AbortError'); }]
]) {
  test('模型遇到' + label + '时返回错误，保留原稿且不重试', async () => {
    const req = request(reply);
    await assert.rejects(req.call);
    assert.equal(req.sent.length, 1);
    req.unchanged();
  });
}
