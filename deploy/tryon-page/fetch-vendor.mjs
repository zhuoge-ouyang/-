// 下载并核对试衣工作台“自动识别衣服”要用的第三方文件，放进本目录 vendor/，准备传到服务器 /srv/tryon/vendor/。
// 原来这些文件由浏览器从国外网站（cdn.jsdelivr.net、hf-mirror.com / huggingface.co）下载，国内常下不动。
//
//   node fetch-vendor.mjs          只下载、核对、列出文件（不改任何东西，可重复跑）
//
// 1. 识别程序：npm 官方包 @huggingface/transformers@3.5.1（甲方页面里写死的版本），按 npm 登记的 sha512 校验整包，
//    取出页面用到的 transformers.min.js 和它加载的运算组件（ORT 的 .mjs + .wasm）。
// 2. 识别模型：Hugging Face 上的 Xenova/segformer_b2_clothes，固定到当前提交，只取“快速 · 29MB”（q8）用到的文件，
//    大文件按官方登记的 sha256 核对，小文件按 git 校验值核对。
// js/mjs/wasm 各压一份 .gz（nginx 的 gzip_static 直接发压缩版，省带宽）。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

// 注意：别用 new URL(import.meta.url).pathname，中文文件夹名会变成 %E6%9F%B4… 这样的编码，文件会写到乱码文件夹里
const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, 'vendor');
const PKG = '@huggingface/transformers', VER = '3.5.1';
const MODEL = 'Xenova/segformer_b2_clothes';
const MODEL_FILES = ['config.json', 'preprocessor_config.json', 'onnx/model_quantized.onnx'];

const sha = (alg, buf, enc = 'hex') => crypto.createHash(alg).update(buf).digest(enc);
async function get(url, type = 'buf') {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { redirect: 'follow' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return type === 'json' ? await r.json() : Buffer.from(await r.arrayBuffer());
    } catch (e) {
      if (i >= 3) throw new Error(`${url} 下载失败：${e.message}`);
      await new Promise(r => setTimeout(r, 1500 * i));
    }
  }
}
// 极简 tar 解包（npm 包是 ustar 格式，文件名都很短）
function untar(buf) {
  const files = new Map();
  for (let off = 0; off + 512 <= buf.length;) {
    const h = buf.subarray(off, off + 512);
    if (h.every(b => b === 0)) break;
    const str = (a, b) => h.subarray(a, b).toString('utf8').replace(/\0.*$/s, '');
    const name = (str(345, 500) ? str(345, 500) + '/' : '') + str(0, 100);
    const size = parseInt(str(124, 136).trim() || '0', 8), type = String.fromCharCode(h[156] || 48);
    if (type === '0' || type === '\0') files.set(name, buf.subarray(off + 512, off + 512 + size));
    off += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}
function save(rel, data, gz) {
  const p = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, data);
  const row = { file: rel.replace(/\\/g, '/'), bytes: data.length, sha256: sha('sha256', data) };
  if (gz) { const z = zlib.gzipSync(data, { level: 9 }); fs.writeFileSync(p + '.gz', z); row.gz = z.length; }
  return row;
}

const rows = [];
// ---------- 1. 识别程序 ----------
const meta = await get(`https://registry.npmjs.org/${PKG.replace('/', '%2F')}/${VER}`, 'json');
const tgz = await get(meta.dist.tarball);
const want = meta.dist.integrity.replace(/^sha512-/, ''), got = sha('sha512', tgz, 'base64');
if (got !== want) throw new Error(`npm 包校验不对：登记 ${want}，下载 ${got}`);
console.log(`npm 包 ${PKG}@${VER} 校验通过（sha512 与 npm 登记一致，${tgz.length} 字节）`);
const tar = untar(zlib.gunzipSync(tgz));
const dist = [...tar.keys()].filter(k => k.startsWith('package/dist/')).sort();
console.log('包里的 dist 文件：\n  ' + dist.map(k => `${k.slice(13)}  ${tar.get(k).length}`).join('\n  '));
const lib = tar.get('package/dist/transformers.min.js');
if (!lib) throw new Error('包里没有 dist/transformers.min.js');
// 识别程序运行时会再去加载哪些运算组件：从程序里找 ort-wasm 开头的文件名
const refs = [...new Set(lib.toString('utf8').match(/ort-wasm[\w.-]*\.(?:mjs|wasm)/g) || [])];
console.log('transformers.min.js 里提到的运算组件文件名：', refs.join(', ') || '（没找到）');
rows.push(save(`transformers@${VER}/transformers.min.js`, lib, true));
for (const k of dist) {
  const n = k.slice(13);
  if (/^ort-wasm.*\.(mjs|wasm)$/.test(n)) rows.push(save(`transformers@${VER}/${n}`, tar.get(k), true));
}

// ---------- 2. 识别模型 ----------
const rev = (await get(`https://huggingface.co/api/models/${MODEL}/revision/main`, 'json')).sha;
if (!/^[0-9a-f]{40}$/.test(rev)) throw new Error('取不到模型当前的提交号');
const tree = [...await get(`https://huggingface.co/api/models/${MODEL}/tree/${rev}`, 'json'), ...await get(`https://huggingface.co/api/models/${MODEL}/tree/${rev}/onnx`, 'json')];
const MDIR = `hf-${rev.slice(0, 8)}/${MODEL}/resolve/main`;
for (const f of MODEL_FILES) {
  const t = tree.find(x => x.path === f);
  if (!t) throw new Error(`模型仓库里没有 ${f}`);
  const data = await get(`https://huggingface.co/${MODEL}/resolve/${rev}/${f}`);
  if (t.lfs) { if (sha('sha256', data) !== t.lfs.oid || data.length !== t.lfs.size) throw new Error(`${f} 校验不对`); }
  else if (sha('sha1', Buffer.concat([Buffer.from(`blob ${data.length}\0`), data])) !== t.oid) throw new Error(`${f} 校验不对`);
  const row = save(`${MDIR}/${f}`, data, false);
  if (/\.onnx$/.test(f)) row.gzWouldBe = zlib.gzipSync(data, { level: 6 }).length;
  rows.push(row);
}
console.log(`模型 ${MODEL} 固定到提交 ${rev}，${MODEL_FILES.length} 个文件校验通过`);

fs.writeFileSync(path.join(OUT, 'MANIFEST.txt'),
  `# 由 deploy/tryon-page/fetch-vendor.mjs 生成，${new Date().toISOString()}\n# npm ${PKG}@${VER} integrity ${meta.dist.integrity}\n# hf ${MODEL} @ ${rev}\n` +
  rows.map(r => `${r.sha256}  ${r.bytes}  ${r.file}`).join('\n') + '\n');
console.table(rows.map(r => ({ file: r.file, MB: (r.bytes / 1048576).toFixed(2), gzMB: r.gz ? (r.gz / 1048576).toFixed(2) : r.gzWouldBe ? `(压缩后 ${(r.gzWouldBe / 1048576).toFixed(2)})` : '' })));
console.log('模型路径前缀：' + `hf-${rev.slice(0, 8)}/`);
