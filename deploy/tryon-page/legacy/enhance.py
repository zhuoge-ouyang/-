#!/usr/bin/env python3
"""在甲方原件上加我们的功能，生成部署用的试衣工作台页面（原件一个字不改）。

  python -I -X utf8 enhance.py [原件路径] [输出路径]
  默认：D:\\project\\chaichai\\柴柴网站\\AI试衣工作台.html（甲方 2026-12-05 版）→ 本目录 enhanced.html

加的功能（AI 仍然由每个人在设置里填自己的 Key、直连自己填的接口，和原件一样）：
1. 确认 Key：设置里加“确认”按钮；第 4 步“第一次使用”的 Key 输入框改成点“确认”（或回车）才保存。
   确认时检测 Key 能不能用：只读模型信息（中转不支持就再试 countTokens），不生成图片、不花钱。
   第 4 步检测出 Key 不对就不保存、卡片不收起（原件边输边存，输进第一个字卡片就收起了）。
2. 上传过的照片：每次打开人物照片都记进本机浏览器（和“我的作品”同一个库的 photos 表），
   第 1 步列出来，点一下直接再用，可以删除；“换一张”在有别的历史照片时只回第 1 步，不直接弹选文件。
   生成过的图原件已经有“我的作品”。
3. 按登录账号分开存：页面放在本站 /tryon/ 下时先问后台当前账号（/tryon/api/me），本机浏览器里的
   照片、衣服、作品、Key 按账号分开。分账号以前存的东西由第一个在这台浏览器上登录的账号自动接手
   （只接一次，只补不覆盖，原数据不删）。问后台时登录过期就去登录页；问不到就提示刷新并停下，
   不退回“不分账号”，免得把别人的东西混进来。双击打开本地文件（不在 /tryon/ 下）时照原样不分账号。
4. 右上角账号菜单：显示账号名、管理后台入口（管理员）、退出登录。
5. 自动识别搬到国内（2026-12-07）：原件从国外 jsdelivr 加载识别程序和运算组件（20 多 MB），国内常下不动。
   现在先从本站 /tryon/vendor/ 取（文件由 fetch-vendor.mjs 从 npm / Hugging Face 官方下载并核对校验值，和原来一模一样），
   本站取不到再退回原来的 jsdelivr。识别模型（29MB）：这个浏览器以前从本站下载过（浏览器存一年）就直接用本站的；
   否则国内先用 hf-mirror（不占本站 3 兆带宽，免得一个班同时第一次打开时挤死），不通再用本站，最后 Hugging Face；
   “识别设置 → 模型来源”里多了“本站服务器”可以指定。
6. 新手示例：第 1 步“第一次用？用示例试一下”，载入本站 samples/ 里的示例人物照和示例衣服，直接进入确认区域。
7. 单张生成显示预计费用：第 4 步“一次出几张”下面按张数、清晰度估算（和批量页同一套价格）。

以后要换成“AI 走服务器”的版本：在本脚本的输出上再套服务器版的改动（build.py 目前还是按 12-04 旧原件写的，要先按新原件重写）。

每一处替换都核对出现次数，原件改版后对不上会直接报错停下，不会悄悄生成一个半成品。
"""
import hashlib
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = sys.argv[1] if len(sys.argv) > 1 else r'D:\project\chaichai\柴柴网站\AI试衣工作台.html'
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, 'enhanced.html')
KNOWN_SRC_SHA256 = '6be65b7ea0e799588ae53ca46e50474b51148745137fd986445205559c74097e'   # 2026-12-05 甲方给的版本


def vendor_model_dir():
    """vendor/ 里模型文件夹的名字（hf-提交号前 8 位），页面里的模型地址要和传到服务器的一致。"""
    vd = os.path.join(HERE, 'vendor')
    names = [n for n in os.listdir(vd) if re.fullmatch(r'hf-[0-9a-f]{8}', n)] if os.path.isdir(vd) else []
    if len(names) != 1 or not os.path.isfile(os.path.join(vd, 'transformers@3.5.1', 'transformers.min.js')):
        sys.exit('vendor/ 里没有识别程序和模型（先跑 node fetch-vendor.mjs），或者模型文件夹不止一个')
    return names[0]


HF_DIR = vendor_model_dir()

CSS = r"""
/* ===== 以下由 柴柴网站/deploy/tryon-page/enhance.py 加入 ===== */
/* 右上角账号菜单 */
.acct{position:relative;display:flex}
.acct svg{width:15px;height:15px}
.acct-menu{position:absolute;right:0;top:calc(100% + 6px);width:250px;background:var(--card);border-radius:12px;box-shadow:var(--shadow);padding:6px;z-index:30;font-size:13px}
.acct-menu .info{padding:8px 10px 10px;color:var(--ink2);line-height:1.6;border-bottom:1px solid var(--sep);margin-bottom:4px}
.acct-menu .info b{display:block;color:var(--ink);font-size:14px;margin-bottom:2px}
.acct-menu a{display:block;padding:8px 10px;border-radius:8px;color:var(--ink);text-decoration:none}
.acct-menu a:hover{background:var(--fill)}
@media(max-width:760px){.acct .nm{display:none}}
/* 确认 Key */
.keyrow{display:flex;gap:8px}
.keyrow .tx{flex:1;min-width:0}
.api-msg{line-height:1.5}
.api-msg.ok{color:var(--green)}
.api-msg.bad{color:var(--red)}
/* 上传过的照片 */
.ph-box{padding:12px;display:grid;gap:10px}
.ph-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px}
.ph-head b{font-size:14px}
.ph-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;max-height:min(46vh,520px);overflow-y:auto}
.ph{position:relative;aspect-ratio:3/4;border-radius:9px;overflow:hidden;background:var(--fill)}
.ph .pick{border:0;padding:0;width:100%;height:100%;cursor:pointer;display:block;background:none}
.ph .pick img{width:100%;height:100%;object-fit:cover;display:block;transition:transform .2s}
.ph .pick:hover img{transform:scale(1.04)}
.ph .del{position:absolute;right:4px;top:4px;height:22px;min-width:22px;padding:0 6px;border:0;border-radius:999px;background:rgba(0,0,0,.55);color:#fff;font-size:12px;line-height:22px;cursor:pointer;opacity:0;transition:opacity .15s}
.ph:hover .del,.ph .del:focus-visible,.ph .del.sure{opacity:1}
.ph .del.sure{background:var(--red)}
@media(hover:none){.ph .del{opacity:1}}
/* 新手示例 */
.sample-box b{font-size:14px}
"""

ACCT_HTML = """
    <div class="acct" id="acctWrap" hidden>
      <button class="btn sm" id="acctBtn" aria-haspopup="true" aria-expanded="false" title="账号"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/></svg><span class="nm" id="acctName">账号</span></button>
      <div class="acct-menu" id="acctMenu" hidden>
        <div class="info" id="acctInfo"></div>
        <a href="/tryon/admin" id="acctAdmin" hidden>管理后台</a>
        <a href="/tryon/logout">退出登录</a>
      </div>
    </div>"""

PH_HTML = """    <div class="card ph-box" id="photoHist" hidden>
      <div class="ph-head"><b>上传过的照片</b><span class="cap" id="photoHistN"></span></div>
      <div class="ph-grid" id="photoHistGrid"></div>
      <p class="cap">点一张直接用。照片只存在这台电脑的浏览器里；生成过的图在右上角「我的作品」。</p>
    </div>
    <div class="card sample-box" id="sampleBox" hidden>
      <div class="r"><div style="flex:1;min-width:0"><b>第一次用？</b><span class="cap" style="display:block">用示例照片和示例衣服，把五步完整走一遍。</span></div><button class="btn sm" id="sampleGo">用示例试一下</button></div>
    </div>
"""

QUICK_KEY_HTML = ('<div class="keyrow"><input class="tx" id="quickKey" type="password" autocomplete="off" placeholder="粘贴 Key">'
                  '<button class="btn pri" id="quickKeyOk">确认</button></div><p class="cap api-msg" id="quickKeyMsg" hidden></p>')

API_OK_HTML = ('\n      <div class="r"><span class="cap api-msg" id="apiMsg" style="flex:1;min-width:0">填好后点「确认」：保存并检测 Key 能不能用（不会生成图片）</span>'
               '<button class="btn sm pri" id="apiOk">确认</button></div>')

TOP_JS = r"""// ---------- 按登录账号分开存（柴柴网站/deploy/tryon-page/enhance.py 加的） ----------
// 页面放在本站 /tryon/ 下时，先问后台“当前登录的是谁”，照片、衣服、作品和 Key 都按账号分开存在本机浏览器里：
// 同一台电脑换个账号登录，看不到上一个人的东西，也不会用到别人的 Key。
// 不在 /tryon/ 下（双击打开本地文件）时照原样不分账号。
let keyHold = false;                     // Key 已保存但检测没通过（连不上、检测不了）时，第 4 步的 Key 卡片先留着显示提示
const OLD_DB = 'cloth-crop-paste', OLD_API = 'ccp-api';
const ON_SITE = /^https?:$/.test(location.protocol) && location.pathname.startsWith('/tryon/');
const ACCT = ON_SITE ? await (async () => {
  for (let i = 0; i < 2; i++) {
    try {
      const ac = new AbortController(), t = setTimeout(() => ac.abort(), 5000);
      const r = await fetch('/tryon/api/me', { credentials: 'same-origin', cache: 'no-store', signal: ac.signal }).finally(() => clearTimeout(t));
      if (r.status === 401) { location.href = '/tryon/login'; await new Promise(() => {}); }   // 登录过期：去登录页，不往下走
      const j = r.ok ? await r.json() : null;
      if (j && /^[a-z0-9_-]{2,32}$/.test(j.user || '')) return j;
    } catch {}
    await new Promise(r => setTimeout(r, 800));
  }
  // 问不到账号就停下：退回“不分账号”会把这台电脑上别人的东西混进来
  const bar = document.createElement('div');
  bar.id = 'acctErr';
  bar.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:99;padding:12px 16px;background:#d70015;color:#fff;font:14px/1.6 system-ui,sans-serif;text-align:center';
  bar.innerHTML = '没取到当前登录的账号（网络或服务器出了问题），先刷新页面试试；还不行就 <a href="/tryon/logout" style="color:#fff;text-decoration:underline">重新登录</a>。';
  document.body.appendChild(bar);
  throw new Error('取不到当前登录的账号，页面停止加载');
})() : null;
const NS = ACCT ? '@' + ACCT.user : '';
// 自动识别用的识别程序、运算组件和模型：本站服务器 /tryon/vendor/ 上放了一份（deploy/tryon-page/fetch-vendor.mjs 下载并核对），
// 页面放在本站时才用；双击打开本地文件时照原样从国外网站下载。
const VENDOR = ON_SITE ? location.origin + '/tryon/vendor/' : '';
const SELF_LIB = VENDOR && VENDOR + 'transformers@3.5.1/', SELF_MODELS = VENDOR && VENDOR + '__HF_DIR__/';
let costReady = false;                   // 单张预计费用要等后面的价格表（PRICE）准备好才算
// 把分账号以前的本机库抄一份到当前账号的库（衣服、上次进度、批量队列、作品、照片）。只补不覆盖：账号库里已有的不动。
async function copyOldDB(from, to) {
  const open = (name, ver, up) => new Promise((ok, no) => {
    const r = ver ? indexedDB.open(name, ver) : indexedDB.open(name);
    if (up) r.onupgradeneeded = () => up(r.result);
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
  const done = q => new Promise((ok, no) => { q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
  const src = await open(from), data = {};
  try {
    for (const n of ['k', 'hist', 'photos']) {
      if (!src.objectStoreNames.contains(n)) continue;
      const st = src.transaction(n).objectStore(n), vq = st.getAll(), kq = n === 'k' ? st.getAllKeys() : null;
      data[n] = { vals: await done(vq), keys: kq ? await done(kq) : null };
    }
  } finally { src.close(); }
  if (!Object.values(data).some(d => d.vals.length)) return;
  const dst = await open(to, 2, d => { for (const n of ['k', 'hist', 'photos']) if (!d.objectStoreNames.contains(n)) d.createObjectStore(n, n === 'k' ? undefined : { keyPath: 'id' }); });
  try {
    await new Promise((ok, no) => {
      const tx = dst.transaction(['k', 'hist', 'photos'], 'readwrite');
      // add 遇到已有的会报错：拦下这条错误，不让整批作废
      const add = (n, v, k) => { const q = k === undefined ? tx.objectStore(n).add(v) : tx.objectStore(n).add(v, k); q.onerror = e => { e.preventDefault(); e.stopPropagation(); }; };
      if (data.k) data.k.keys.forEach((k, i) => add('k', data.k.vals[i], k));
      for (const n of ['hist', 'photos']) if (data[n]) data[n].vals.forEach(v => add(n, v));
      tx.oncomplete = ok; tx.onerror = () => no(tx.error); tx.onabort = () => no(tx.error);
    });
  } finally { dst.close(); }
}
// 分账号以前存的东西（不带账号名）：第一个在这台浏览器上登录的账号自动接手，接完记一笔，以后不再接；原数据不删。
// 最多等 8 秒，接不完下次打开再接（只补不覆盖，重来也不会弄乱）。
if (NS && !localStorage.getItem('ccp-legacy-owner')) {
  await Promise.race([(async () => {
    try {
      const api = localStorage.getItem(OLD_API);
      if (api && !localStorage.getItem(OLD_API + NS)) localStorage.setItem(OLD_API + NS, api);
      const names = indexedDB.databases ? (await indexedDB.databases()).map(d => d.name) : [OLD_DB];
      if (names.includes(OLD_DB)) await copyOldDB(OLD_DB, OLD_DB + NS);
      localStorage.setItem('ccp-legacy-owner', ACCT.user);
    } catch (e) { console.warn('接手分账号以前的数据失败，下次打开再试', e); }
  })(), new Promise(r => setTimeout(r, 8000))]);
}
""".replace('__HF_DIR__', HF_DIR)

END_JS = r"""
// ================= 以下由 柴柴网站/deploy/tryon-page/enhance.py 加入 =================

// ---------- 自动识别：识别程序先从本站服务器取 ----------
// 原件从国外 jsdelivr 加载识别程序和运算组件（20 多 MB），国内常下不动。本站有一份一模一样的（按 npm 官方校验值核对过，
// 服务器发压缩版，运算组件压完约 5MB），先用本站的；本站取不到（比如登录过期）再退回原来的国外地址。
async function loadTransformers() {
  if (SELF_LIB) {
    try {
      const m = await import(SELF_LIB + 'transformers.min.js');
      m.env.backends.onnx.wasm.wasmPaths = SELF_LIB;   // 运算组件也从本站取（不设的话它默认去 jsdelivr）
      return m;
    } catch (e) { console.warn('本站的识别程序加载失败，改从国外网站加载', e); }
  }
  return import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1/dist/transformers.min.js');
}
// 本站的识别模型是不是已经存在这个浏览器里（以前从本站下载过）。只查浏览器自己存的，不联网、不下载。
// 网址是 http 时浏览器不给识别程序用它自己的模型缓存（那个只有 https 才有），靠的是浏览器普通的网页缓存：
// 本站的模型文件设了“存一年”，下载过一次就一直在；hf-mirror 的下载链接每次都变，存了也用不上。
async function selfModelCached() {
  try {
    const r = await fetch(SELF_MODELS + 'Xenova/segformer_b2_clothes/resolve/main/onnx/model_quantized.onnx', { cache: 'only-if-cached', mode: 'same-origin' });
    if (r.body) r.body.cancel().catch(() => {});
    return r.ok;
  } catch { return false; }
}
if (!SELF_MODELS) { const o = $('#selSrc option[value="self"]'); if (o) o.remove(); }

// ---------- 单张生成：预计费用 ----------
// 和批量页同一套估算（谷歌官方价：每张出图费 + 约 0.006 美元输入费；要分析衣服时再加约 0.004 美元）。
// 要不要分析衣服和 runGo() 的判断一致：提示词没改过、且还没为这件衣服和这个区域写过。
function genCostInfo() {
  const el = document.getElementById('genCost');
  if (!el || !costReady) return;
  const n = +segVal('gcount'), size = segVal('gsize');
  const infer = !promptDirty && (S.promptKey !== promptKey() || !$('#prompt').value.trim());
  const usd = n * (PRICE[size] + 0.006) + (infer ? 0.004 : 0);
  el.textContent = `预计费用：${n} 张 · ${size}，约 ${usd.toFixed(2)} 美元（≈ ¥${(usd * 7.2).toFixed(1)}，按谷歌官方价估算${infer ? '，含分析衣服' : ''}）`;
}
['gcount', 'gsize'].forEach(n => $(`[data-seg=${n}]`).addEventListener('change', genCostInfo));
$('#prompt').addEventListener('input', genCostInfo);
costReady = true;

// ---------- 新手示例：一张示例人物照 + 一件示例衣服，把五步走一遍 ----------
// 图片放在本站 /tryon/samples/（随页面一起发布）。示例衣服加进“我的衣服”，已经加过就直接选它。
const SAMPLE = { person: 'samples/person-1.jpg', cloth: 'samples/cloth-cardigan.jpg', clothName: '示例·米白开衫' };
async function loadSample() {
  if (running || B.running) { status('正在生成，请等这次完成或先停止', true); return; }
  const btn = $('#sampleGo'), label = btn.textContent;
  btn.disabled = true; btn.textContent = '正在载入…';
  try {
    const file = async (url, name) => {
      const r = await fetch(url, { cache: 'no-cache' });
      if (!r.ok) throw new Error(`示例图片下载失败（${r.status}），请刷新页面再试`);
      const b = await r.blob();
      return new File([b], name, { type: b.type || 'image/jpeg' });
    };
    const [cloth, person] = await Promise.all([file(SAMPLE.cloth, '示例_米白开衫_白底图.jpg'), file(SAMPLE.person, '示例人物.jpg')]);
    const had = S.lib.find(x => x.name === SAMPLE.clothName);
    if (had) selectCloth(had.id); else importGroups([{ name: SAMPLE.clothName, files: [cloth] }]);
    await openPhoto(person, '示例人物.jpg');
    status('示例已载入：等蓝色区域识别好，点「区域没问题，下一步」，再点「开始生成」');
  } catch (e) { status(e.message || String(e), true); }
  finally { btn.disabled = false; btn.textContent = label; }
}
$('#sampleGo').onclick = loadSample;   // 示例卡片什么时候显示见 renderPhotoHist()

// ---------- 确认 Key：检测能不能用 ----------
// 只读一下模型信息（中转不支持就再试 countTokens），不会生成图片、不花钱。
async function checkApi(cfg) {
  const base = cfg.base.replace(/\/+$/, ''), headers = authHeaders(cfg), google = /googleapis\.com/.test(base);
  const ac = new AbortController(), timer = setTimeout(() => ac.abort(), 15000);
  const req = (url, opt = {}) => fetch(url, { ...opt, headers, signal: ac.signal, cache: 'no-store' });
  try {
    let r = await req(`${base}/v1beta/models/${encodeURIComponent(cfg.model)}`);
    if (r.status === 404 || r.status === 405) r = await req(`${base}/v1beta/models/${encodeURIComponent(cfg.text)}:countTokens`, { method: 'POST', body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'hi' }] }] }) });
    if (r.ok) return { state: 'ok', text: '✓ 已保存，Key 可以用。' };
    const txt = await r.text(); let j = {}; try { j = JSON.parse(txt); } catch {}
    const m = ((j.error && j.error.message) || txt || '').slice(0, 160) || `HTTP ${r.status}`;
    if (/location is not supported/i.test(m)) return { state: 'net', text: '已保存，但谷歌不支持现在网络所在的地区，需要在「设置」里换中转地址。' };
    if (r.status === 429) return { state: 'unknown', text: `已保存。Key 是对的，但现在额度用完了或请求太频繁：${m}` };
    if ([400, 401, 403].includes(r.status)) return { state: 'bad', text: `Key 不对或没有权限：${m}` };
    if (r.status === 404 || r.status === 405) return { state: 'unknown', text: '已保存。这个接口地址不支持检测，第一次生成时才能确认 Key 能不能用。' };
    return { state: 'unknown', text: `已保存，但检测时接口返回 ${r.status}：${m}` };
  } catch {
    if (ac.signal.aborted) return { state: 'net', text: '已保存，但检测超时（15 秒没有回应），请检查网络或接口地址。' };
    return google
      ? { state: 'net', text: '已保存，但连不上谷歌接口。国内网络一般连不上谷歌，需要在右上角「设置」里填中转地址。' }
      : { state: 'net', text: '已保存，但检测时连不上这个接口地址（网络不通，或者它不支持检测），第一次生成时才能确认。' };
  } finally { clearTimeout(timer); }
}
const API_TIP = '填好后点「确认」：保存并检测 Key 能不能用（不会生成图片）';
function apiMsg(el, cls, text) { el.hidden = !text; el.className = 'cap api-msg' + (cls ? ' ' + cls : ''); el.textContent = text || ''; }
async function runCheck(cfg, el, btn) {
  const label = btn.textContent;
  btn.disabled = true; btn.textContent = '检测中…'; apiMsg(el, '', '正在检测 Key…');
  try {
    const r = await checkApi(cfg);
    apiMsg(el, r.state === 'ok' ? 'ok' : r.state === 'unknown' ? '' : 'bad', r.text);
    return r.state;
  } finally { btn.disabled = false; btn.textContent = label; }
}
// 设置里的「确认」：先保存（原件改了就自动保存，这里再存一次），再检测
$('#apiOk').onclick = async () => {
  saveApi();
  const cfg = apiCfg();
  if (!cfg.key) { apiMsg($('#apiMsg'), 'bad', '还没填 Key。'); return; }
  if (await runCheck(cfg, $('#apiMsg'), $('#apiOk')) === 'ok') { keyHold = false; apiHint(); }
};
$('#apiKey').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('#apiOk').click(); } });
['#apiKey', '#apiBase', '#apiModel', '#apiText', '#apiAuth'].forEach(s => $(s).addEventListener('input', () => { if (!$('#apiOk').disabled) apiMsg($('#apiMsg'), '', API_TIP); }));
$('#btnSet').addEventListener('click', () => { if (!$('#apiOk').disabled) apiMsg($('#apiMsg'), '', API_TIP); });
// 第 4 步“第一次使用”的 Key：先检测，Key 不对就不保存、卡片留着重新粘贴
async function quickConfirm() {
  const v = $('#quickKey').value.trim(), el = $('#quickKeyMsg'), btn = $('#quickKeyOk');
  if (btn.disabled) return;
  if (!v) { apiMsg(el, 'bad', '先粘贴 Key，再点确认。'); return; }
  const st = await runCheck({ ...apiCfg(), key: v }, el, btn);
  if (st === 'bad') return;
  $('#apiKey').value = v; $('#quickKey').value = '';
  keyHold = st !== 'ok';                 // 连不上、检测不了：Key 已保存，提示先留在卡片上
  saveApi();                             // 里面会调 apiHint()：检测通过就收起卡片
  if (st === 'ok') status('Key 已保存，可以开始生成了');
}
$('#btnGo').addEventListener('click', () => { if (keyHold) { keyHold = false; apiHint(); } });

// ---------- 上传过的照片 ----------
// 每次打开人物照片都记进本机浏览器（和“我的作品”同一个库的 photos 表，按账号分开），第 1 步点一下就能再用。
// “我的作品”看大图时的原图对比也从这张表取，所以删除时：有作品用到的只藏起来不删，没有的才真删。
const PH = { list: [], urls: [] };
// 换照片：有别的历史照片时只回第 1 步让人挑，没有才直接弹选文件框
function pickPhoto() { if (!PH.list.some(x => x.id !== photoId())) $('#filePhoto').click(); }
async function photoHistSave() {
  const id = photoId(), name = S.name, blob = S.srcBlob, W = S.W, H = S.H, orig = S.orig;   // 先记下来，等待期间可能又换了照片
  try {
    const db = await idb();
    const old = await new Promise(r => { const q = db.transaction('photos').objectStore('photos').get(id); q.onsuccess = () => r(q.result || null); q.onerror = () => r(null); });
    let thumb = old && old.thumb;
    if (!thumb) { const t = mk(240, Math.round(240 * H / W)); t.getContext('2d').drawImage(orig, 0, 0, t.width, t.height); thumb = await toBlob(t, 'image/jpeg', 0.85); }
    const e = { ...(old || {}), id, name, blob: (old && old.blob) || blob, W, H, t: Date.now(), thumb, hidden: false };
    await new Promise((ok, no) => { const tx = db.transaction('photos', 'readwrite'); tx.objectStore('photos').put(e); tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
    renderPhotoHist();
  } catch (err) { console.warn('记录上传的照片失败', err); }
}
async function renderPhotoHist() {
  let list = [];
  try {
    const db = await idb();
    list = await new Promise(r => { const q = db.transaction('photos').objectStore('photos').getAll(); q.onsuccess = () => r(q.result || []); q.onerror = () => r([]); });
  } catch {}
  PH.list = list.filter(e => !e.hidden && (e.thumb || e.blob)).sort((a, b) => (b.t || 0) - (a.t || 0));
  PH.urls.forEach(u => URL.revokeObjectURL(u)); PH.urls = [];
  $('#photoHist').hidden = !PH.list.length;
  $('#sampleBox').hidden = !ON_SITE || PH.list.length > 0;   // “第一次用？”只给还没用过照片的人看；示例图在本站，本地打开时不显示
  $('#photoHistN').textContent = `${PH.list.length} 张`;
  const grid = $('#photoHistGrid'); grid.textContent = '';
  for (const e of PH.list) {
    const url = URL.createObjectURL(e.thumb || e.blob); PH.urls.push(url);
    const d = document.createElement('div'); d.className = 'ph'; d.dataset.id = e.id;
    d.innerHTML = '<button class="pick"><img alt="" loading="lazy"></button><button class="del" title="从历史里删除">×</button>';
    d.querySelector('img').src = url;
    d.querySelector('.pick').title = `${e.name} · ${e.W}×${e.H}` + (e.t ? ` · ${fmtT(e.t)}` : '');
    grid.appendChild(d);
  }
}
$('#photoHistGrid').addEventListener('click', async ev => {
  const tile = ev.target.closest('.ph'); if (!tile) return;
  const it = PH.list.find(x => x.id === tile.dataset.id); if (!it) return;
  const del = ev.target.closest('.del');
  if (del) {
    if (del.dataset.sure !== '1') {      // 点第一下变成红色“删除”，3 秒内再点才删
      del.dataset.sure = '1'; del.classList.add('sure'); del.textContent = '删除';
      setTimeout(() => { if (del.isConnected) { del.dataset.sure = ''; del.classList.remove('sure'); del.textContent = '×'; } }, 3000);
      return;
    }
    try {
      const db = await idb();
      const used = await new Promise(r => { const q = db.transaction('hist').objectStore('hist').getAll(); q.onsuccess = () => r((q.result || []).some(h => h.photoId === it.id)); q.onerror = () => r(true); });
      await new Promise(ok => { const tx = db.transaction('photos', 'readwrite'), st = tx.objectStore('photos'); if (used) st.put({ ...it, hidden: true }); else st.delete(it.id); tx.oncomplete = ok; tx.onerror = ok; });
    } catch {}
    renderPhotoHist(); status('已从历史里删除这张照片（用它生成过的作品还在「我的作品」里）');
    return;
  }
  if (running || B.running) { status('正在生成，请等这次完成或先停止', true); return; }
  safe(openPhoto)(it.blob, it.name + '.jpg');   // 存的名字已去掉扩展名，补一个，免得名字里的点被当成扩展名再去掉一次
});

// ---------- 右上角账号菜单 ----------
(() => {
  if (!ACCT) return;                     // 不在本站（双击打开本地文件）时没有账号，不显示
  const btn = $('#acctBtn'), menu = $('#acctMenu'), info = $('#acctInfo');
  $('#acctWrap').hidden = false;
  $('#acctName').textContent = ACCT.user;
  $('#acctAdmin').hidden = ACCT.role !== 'admin';
  const b = document.createElement('b'); b.textContent = ACCT.user;
  const p = document.createElement('div'); p.textContent = '照片、衣服、作品和 Key 都存在这台电脑的浏览器里，按账号分开，换电脑看不到。';
  info.append(b, p);
  const close = () => { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
  btn.addEventListener('click', e => { e.stopPropagation(); if (!menu.hidden) return close(); menu.hidden = false; btn.setAttribute('aria-expanded', 'true'); });
  document.addEventListener('click', e => { if (!menu.hidden && !menu.contains(e.target)) close(); });
  addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
})();

renderPhotoHist();
"""

# (原文, 新文, 原文应出现的次数)
REPLACEMENTS = [
    ('<!DOCTYPE html>\n',
     '<!DOCTYPE html>\n<!-- 由 柴柴网站/deploy/tryon-page/enhance.py 从甲方原件生成（加了确认 Key、上传过的照片、按账号分开存、账号菜单）。'
     '别直接改这个文件，改 enhance.py 后重新生成。 -->\n', 1),
    ('</style>\n</head>', CSS.lstrip('\n') + '</style>\n</head>', 1),
    ('设置</button>\n  </div>\n</header>', '设置</button>' + ACCT_HTML + '\n  </div>\n</header>', 1),
    ('<button class="btn link" id="btnRestore">继续上次</button></div>\n  </section>',
     '<button class="btn link" id="btnRestore">继续上次</button></div>\n' + PH_HTML + '  </section>', 1),
    ('<input class="tx" id="quickKey" type="password" autocomplete="off" placeholder="粘贴 Key">', QUICK_KEY_HTML, 1),
    ('<option value="bearer">Bearer（多数中转）</option></select></div></div>\n    </details></div>',
     '<option value="bearer">Bearer（多数中转）</option></select></div></div>' + API_OK_HTML + '\n    </details></div>', 1),
    # 本机库、接口设置按账号分开（NS 在 TOP_JS 里算好；不分账号时是空字符串，和原件一样）
    ("indexedDB.open('cloth-crop-paste', 2)", "indexedDB.open('cloth-crop-paste' + NS, 2)", 1),
    ("localStorage.getItem('ccp-api')", "localStorage.getItem('ccp-api' + NS)", 1),
    ("localStorage.setItem('ccp-api', ", "localStorage.setItem('ccp-api' + NS, ", 1),
    ("  $('#keyCard').hidden = !!apiCfg().key;\n", "  $('#keyCard').hidden = !!apiCfg().key && !keyHold;\n", 1),
    ("$('#quickKey').addEventListener('input', () => { $('#apiKey').value = $('#quickKey').value.trim(); saveApi(); });\n",
     "// 第一次使用的 Key：点「确认」或回车才检测、保存（原件边输边存；enhance.py 改的，quickConfirm 在文件末尾）\n"
     "$('#quickKeyOk').onclick = () => quickConfirm();\n"
     "$('#quickKey').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); quickConfirm(); } });\n", 1),
    ("  if (!maskBlob) autoDetect();\n  status(`已导入照片 · ${S.W}×${S.H}`);\n",
     "  if (!maskBlob) autoDetect();\n  photoHistSave();   // 记进“上传过的照片”（enhance.py 加的）\n  status(`已导入照片 · ${S.W}×${S.H}`);\n", 1),
    ("goStep(1); $('#filePhoto').click();", "goStep(1); pickPhoto();", 3),
    # 自动识别：识别程序先从本站取；模型来源多一个“本站服务器”
    ("  try { T ??= await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1/dist/transformers.min.js'); }\n",
     "  try { T ??= await loadTransformers(); }   // 先从本站服务器取识别程序（enhance.py 改的，loadTransformers 在文件末尾）\n", 1),
    ("  const order = v === 'hf' ? ['hf'] : v === 'mirror' ? ['mirror'] : inCN ? ['mirror', 'hf'] : ['hf', 'mirror'];\n",
     "  // 模型来源（enhance.py 加了本站）：这个浏览器以前从本站下载过模型、还存着，就直接用本站的（不联网）；\n"
     "  // 否则国内先用 hf-mirror（大文件实际从 Hugging Face 海外下载点发，不占本站 3 兆带宽，但链接每次不同、每次打开都重新下载），\n"
     "  // 不通再用本站（第一次下载 29MB，之后浏览器存一年），最后 Hugging Face。本站只放了“快速”精度的模型。\n"
     "  if (v === 'self' && prec !== 'q8') { bar.hidden = true; throw new Error('本站服务器只放了“快速”精度的识别模型：请在“识别设置”里把精度换成“快速”，或换个模型来源。'); }\n"
     "  const useSelf = !!SELF_MODELS && prec === 'q8';\n"
     "  const selfFirst = useSelf && v === 'auto' && await selfModelCached();\n"
     "  const order = v === 'hf' ? ['hf'] : v === 'mirror' ? ['mirror'] : v === 'self' ? ['self'] : selfFirst ? (inCN ? ['self', 'mirror', 'hf'] : ['self', 'hf', 'mirror']) : useSelf ? (inCN ? ['mirror', 'self', 'hf'] : ['hf', 'mirror', 'self']) : inCN ? ['mirror', 'hf'] : ['hf', 'mirror'];\n", 1),
    ("    T.env.remoteHost = src === 'mirror' ? 'https://hf-mirror.com/' : 'https://huggingface.co/';\n",
     "    T.env.remoteHost = src === 'self' ? SELF_MODELS : src === 'mirror' ? 'https://hf-mirror.com/' : 'https://huggingface.co/';\n", 1),
    ('<option value="hf">Hugging Face</option></select>',
     '<option value="hf">Hugging Face</option><option value="self">本站服务器（国内）</option></select>', 1),
    # 单张预计费用：“一次出几张”下面加一行；页面每次刷新状态（refresh）时重算
    ('<button data-v="4">4 张</button></div></div></div>',
     '<button data-v="4">4 张</button></div><p class="cap" id="genCost"></p></div></div>', 1),
    ("  updatePair(); genRatioInfo();\n}", "  updatePair(); genRatioInfo(); genCostInfo();\n}", 1),
    # 放在最后两条：插入的代码块里不含上面任何一条的原文，不影响上面的计数
    ('<script type="module">\n{\n', '<script type="module">\n{\n' + TOP_JS, 1),
    ('\nloadLib(); goStep(1); detUI();\n}', '\n' + END_JS + '\nloadLib(); goStep(1); detUI();\n}', 1),
]


def main():
    with open(SRC, 'rb') as f:
        raw = f.read()
    sha = hashlib.sha256(raw).hexdigest()
    html = raw.decode('utf-8')
    if '\r\n' in html:
        sys.exit('原件是 CRLF 换行，替换规则按 LF 写的，请先确认原件')
    if sha != KNOWN_SRC_SHA256:
        print(f'注意：原件和 2026-12-05 的版本不同（sha256 {sha}），下面逐条核对替换点')
    for old, new, n in REPLACEMENTS:
        got = html.count(old)
        if got != n:
            sys.exit(f'替换点对不上（应出现 {n} 次，实际 {got} 次）：{old[:80]!r}')
        html = html.replace(old, new)
    # 生成结果自查：本机库和接口设置都必须带账号名；换照片不能再直接弹选文件框；Key 不能再边输边存
    for bad in ("indexedDB.open('cloth-crop-paste', 2)", "localStorage.setItem('ccp-api',", "localStorage.getItem('ccp-api')",
                "goStep(1); $('#filePhoto').click();", "$('#quickKey').addEventListener('input'"):
        if bad in html:
            sys.exit(f'生成结果里还有不该有的内容：{bad}')
    for need, n in (("'cloth-crop-paste' + NS", 1), ("'ccp-api' + NS", 2), ('id="apiOk"', 1), ('id="quickKeyOk"', 1),
                    ('id="photoHist"', 1), ('photoHistSave();', 1), ('id="acctWrap"', 1), ('id="btnGo"', 1),
                    ('cdn.jsdelivr.net', 1), ('await loadTransformers()', 1), ('await selfModelCached()', 1), ("'/tryon/vendor/'", 1), (HF_DIR + '/', 1),
                    ('__HF_DIR__', 0), ('id="genCost"', 1), ('genRatioInfo(); genCostInfo();', 1), ('id="sampleBox"', 1), ('<option value="self">', 1)):
        if html.count(need) != n:
            sys.exit(f'生成结果里“{need}”应出现 {n} 次，实际 {html.count(need)} 次')
    tmp = OUT + '.tmp'
    with open(tmp, 'w', encoding='utf-8', newline='\n') as f:
        f.write(html)
    os.replace(tmp, OUT)
    out_sha = hashlib.sha256(html.encode('utf-8')).hexdigest()
    print(f'原件 sha256 {sha}\n已生成 {OUT}\n大小 {len(html.encode("utf-8"))} 字节，sha256 {out_sha}')


if __name__ == '__main__':
    main()
