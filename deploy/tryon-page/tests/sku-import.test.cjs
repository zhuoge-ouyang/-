// 只测清单解析与映射。浏览器负责真实解码及 IndexedDB，见工作台的集成测试。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../src/sku-import.js'), 'utf8');
const logic = source.split('  const launch = document.createElement')[0] + `
  let current;
  return { parseCSV, readFolder, sourceHost, serializeSkuCloth, importedLook, async verify(folder) {
    current = { urls: [] };
    try { await verifyFolder(folder, current); }
    finally { current.urls.forEach(url => URL.revokeObjectURL(url)); }
  } };
})();
skuImport;`;
const tools = (lib = []) => vm.runInNewContext(logic, {
  URL, TextDecoder, S: { lib }, loadImg: async () => ({ naturalWidth: 1, naturalHeight: 1 }),
});
function file(name, data) {
  return Object.assign(new Blob([data]), { name: name.split('/').at(-1), webkitRelativePath: name });
}
const header = 'LOOK,单品,品牌,款号,颜色,图种,商品页,图片来源,文件,状态,备注';
function folderFile(...rows) { return file('商品包/清单.csv', [header, ...rows].join('\r\n')); }

test('按原 LOOK 和单品映射，支持 UTF-8 BOM、引号、逗号与换行', async () => {
  const { parseCSV } = tools();
  const [r] = parseCSV('\uFEFF' + header + '\r\nLOOK 001,下装,"A,B",123,白色,白底图,,,a.jpg,已收,"近""白""\r\n面料"\r\n');
  assert.equal(r.look, 'LOOK 001');
  assert.equal(r.part, '下装');
  assert.equal(r.brand, 'A,B');
  assert.equal(r.note, '近"白"\n面料');
  assert.throws(() => parseCSV(header + '\nA,B'), /列数与表头不符/);
  assert.throws(() => parseCSV(header + '\n"A,B'), /未闭合/);
  assert.throws(() => parseCSV('LOOK,单品'), /清单缺少列/);
});

test('目录分层、原编号、上下装和角色在导入后保留，不按末级目录合并', async () => {
  const { readFolder, verify, serializeSkuCloth } = tools();
  const files = [
    folderFile(
      'LOOK11,上装,品牌,11A,白色,白底图,,,LOOK11/上装/白底图.jpg,已收,',
      'LOOK11,下装,品牌,11B,黑色,细节图,,,LOOK11\\下装\\细节图.jpg,已收,',
      'LOOK12,下装,品牌,12C,红色,上身图,https://example.org/12,https://example.org/image,LOOK12/下装/上身图.jpg,已收,'
    ),
    file('商品包/LOOK11/上装/白底图.jpg', 'A'),
    file('商品包/LOOK11/下装/细节图.jpg', 'B'),
    file('商品包/LOOK12/下装/上身图.jpg', 'C'),
  ];
  const folder = await readFolder(files);
  await verify(folder);
  const [one, two] = folder.groups;
  assert.equal(folder.groups.length, 2);
  assert.deepEqual(Array.from(one.photos, p => p.role), ['white', 'detail']);
  assert.equal(two.photos[0].role, 'fit');
  assert.equal(two.photos[0].sku.page, 'https://example.org/12');
  const saved = serializeSkuCloth({ sku: { key: one.key }, items: one.photos });
  assert.equal(saved.items[1].sku.style, '11B');
  assert.equal(saved.items[1].sku.part, '下装');
  assert.equal(saved.items[1].url, undefined);
  const second = await tools([saved]).readFolder(files);
  assert.equal(second.groups[0].already, true);
  assert.equal(second.groups[1].already, false);
});

test('跳过缺失、越界、未知图种和内容重复的图，允许明确标记共用', async () => {
  const { readFolder, verify } = tools();
  const folder = await readFolder([
    folderFile(
      'L1,上装,B,N,白,白底图,,,a.jpg,已收,',
      'L1,上装,B,N,白,细节图,,,b.jpg,已收,',
      'L1,上装,B,N,白,上身图,,,,缺失,未找到',
      'L1,上装,B,N,白,场景图,,,c.jpg,已收,',
      'L1,下装,B,P,蓝,白底图,,,../a.jpg,已收,',
      'L1,下装,B,P,蓝,上身图,,,a.jpg,已收,上下装共用'
    ),
    file('商品包/a.jpg', 'same'),
    file('商品包/b.jpg', 'same')
  ]);
  await verify(folder);
  const [one] = folder.groups;
  assert.equal(one.photos.length, 2);
  assert.deepEqual(Array.from(one.photos, p => p.role), ['white', 'fit']);
  assert.equal(one.issues.length, 4);
  ['图片重复', '标记缺失', '不支持的图种', '相对路径'].forEach((s, i) => assert.ok(one.issues[i].reason.includes(s)));
});

test('拒绝货号或颜色冲突、不明确的清单和不可直接浏览的来源', async () => {
  const { readFolder, sourceHost } = tools();
  assert.equal(sourceHost('javascript:void(0)'), '');
  assert.equal(sourceHost('https://example.org/p1'), 'example.org');
  await assert.rejects(readFolder([]), /没有找到/);
  await assert.rejects(readFolder([folderFile(), file('商品包/其他/清单.csv', '')]), /多份清单/);
  await assert.rejects(readFolder([folderFile(
    'LOOK01,下装,品牌,A,红色,白底图,,,a.jpg,已收,',
    'LOOK01,下装,品牌,A,白色,细节图,,,b.jpg,已收,'
  )]), /不同品牌、款号或颜色/);
});

test('完全缺图的下装保留在核对单，不交给试衣流程自动选择', async () => {
  const { readFolder, verify, importedLook } = tools();
  const folder = await readFolder([
    folderFile(
      'LOOK01,上装,品牌,T,白色,白底图,,,top.png,已收,',
      'LOOK01,下装,品牌,U,灰色,白底图,,,,缺失,仍在补图'
    ),
    file('商品包/top.png', 'top')
  ]);
  await verify(folder);
  const result = importedLook(folder.groups[0]);
  assert.deepEqual(Array.from(result.sku.parts), ['上装']);
  assert.doesNotMatch(result.name, /下装/);
  assert.equal(result.sku.missing[0].part, '下装');
});
