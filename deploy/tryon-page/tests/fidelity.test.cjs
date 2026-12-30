// 纯函数回归，无需安装浏览器或 API Key。运行 node --test tests/fidelity.test.cjs
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../src/fidelity.js'), 'utf8');
const { fidelityDraft, fidelityText } = vm.runInNewContext(
  source.slice(0, source.indexOf('const openFidelity')) + '\n({fidelityDraft, fidelityText})'
);

test('无试穿图时，按实际图号生成，不引用不存在的图，核对项单列', () => {
  const one = { name: 'LOOK 08', items: [{role: 'white'}] };
  const result = fidelityText(one, fidelityDraft(one));
  assert.match(result.body, /图2 白底图/);
  assert.doesNotMatch(result.body, /图[34]|核对|资料缺口|试穿图/);
  assert.match(result.review, /缺细节图/);
  assert.match(result.review, /缺试穿图/);
});

test('分开上下装的参考图，并保留原款名和实际的图片顺序', () => {
  const two = { name: 'LOOK 12 轻薄套装', items: [
    { role: 'detail', sku: { part: '下装' } },
    { role: 'white', sku: { part: '上装' } },
    { role: 'fit', sku: { part: '上装' } },
    { role: 'white', sku: { part: '下装' } }
  ] };
  const draft = fidelityDraft(two);
  const { body, review } = fidelityText(two, draft);
  assert.match(body, /LOOK 12 轻薄套装/);
  assert.match(body, /下装　按图5[^\n]+图2只补充/);
  assert.match(body, /上装　按图3[^\n]+参考图4/);
  assert.match(body, /配饰沿用图4/);
  assert.match(review, /下装缺试穿图/);
  assert.match(review, /上装缺细节图/);
  assert.doesNotMatch(review, /上装缺试穿图/);
});

test('手填版本无细节图时，试穿图自动顺延，鞋饰指令互斥', () => {
  const d = { ...fidelityDraft(null), fit: true, detail: false, shoes: 'style', texture: '左上角花饰' };
  const { body } = fidelityText(null, d);
  assert.match(body, /图3 试穿图/);
  assert.match(body, /另搭一双鞋/);
  assert.match(body, /左上角花饰/);
  assert.doesNotMatch(body, /图4|沿用图|细节图/);
  assert.throws(() => fidelityText(null, { ...d, fit: false, shoes: 'fit' }), /没有试穿图/);
});

test('仅有试穿图时不虚构白底或特写', () => {
  const it = {name:'LOOK 09',items:[{role:'fit'}]};
  const d = fidelityDraft(it);
  d.shoes = 'original';
  const { body, review } = fidelityText(it, d);
  assert.match(body, /参考图2/);
  assert.match(body, /保留图1可见的鞋与配饰/);
  assert.doesNotMatch(body, /白底|图3|特写/);
  assert.match(review, /缺白底图/);
});
