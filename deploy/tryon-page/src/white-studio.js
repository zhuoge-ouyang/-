// ===== 以下由 src/white-studio.js 注入：摄影棚的外壳 =====
// 三维取景、摆姿和界面是甲方做的白棚，「主图场景」和「拍一套」是我们接上去的。源码在 white-studio/，打包成 samples/white-studio/index.html，点开才下载。
// 她的样式是写给整页的，会和工作台打架，所以装在一个 iframe 里。这里管开关、用学员自己的 Key 发请求、存进度、把成片存进「我的作品」。
// 关掉只是收起来：主图、镜头和正在拍的都还在，再打开接着用。
const WS_PAGE = 'samples/white-studio/index.html';
const WS = { on: false, api: null, loading: null, ready: null, live: 0, calls: new Set(), src: null, from: null };
const wsEl = document.createElement('div');
wsEl.className = 'ws'; wsEl.inert = true;
wsEl.innerHTML = `<div class="ws-wait"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m15 2.5-6 10.4m12.9-3.3H10m9.4 9.1-6-10.4m-4.5 13.2 6-10.4M2.2 14.5H14M4.5 5.3l6 10.4"/></svg>
  <p role="status"></p><div class="ws-acts" hidden><button class="btn" data-ws="close">返回</button><button class="btn pri" data-ws="retry"></button></div></div>`;
document.body.append(wsEl);
const ws$ = s => wsEl.querySelector(s);

// ---------- 打开和收起 ----------
// 打开时在浏览历史里加一格，后退键就能回来；网址不变，刷新后靠 history.state 认出来，自动重新打开
const wsHere = () => !!(history.state && history.state.ws);
function wsShow(on) {
  if (on !== WS.on) {
    WS.on = on; wsEl.classList.toggle('on', on); wsEl.inert = !on;
    if (on) WS.from = document.activeElement;
    else {
      if (HM.scene === 'home') homeWorks();
      if (WS.live) status('摄影棚还在拍，拍好会放进「我的作品」');
    }
  }
  // 摄影棚盖在最上面时，下面的首页和工作台不接收点击和键盘
  hEl.inert = on || HM.scene !== 'home'; appEl.inert = on || HM.scene === 'home';
  if (on) wsFocus(); else if (WS.from && WS.from.isConnected) { WS.from.focus({ preventScroll: true }); WS.from = null; }
}
const wsClose = () => { if (wsHere()) history.back(); else wsShow(false); };
const wsFocus = () => { const f = ws$('iframe'); if (f && WS.api) f.contentWindow.focus(); };      // 粘贴图片、撤销姿势的按键要送进摄影棚里
async function openWhiteStudio(photo = null, name = '') {
  if (!wsHere()) history.pushState({ ws: 1 }, '');
  wsShow(true);
  const api = await wsLoad(); if (!api) return;
  api.refresh(); if (WS.on) wsFocus();
  if (photo) await api.load(new File([photo], name || '作品', { type: photo.type }));
}
addEventListener('popstate', () => { if (wsHere() && HAS_ASSETS) openWhiteStudio(); else wsShow(false); });

// ---------- 下载和启动 ----------
function wsWait(text, again = '') {
  ws$('p').textContent = text; ws$('.ws-acts').hidden = !again; ws$('[data-ws=retry]').textContent = again;
  wsEl.classList.toggle('bad', !!again); wsEl.classList.remove('ok');
}
const wsLoad = () => WS.loading ??= (async () => {
  wsWait('正在布置影棚…');
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) throw new Error('这个浏览器打不开三维画面。请用最新版的 Chrome 或 Edge，并在浏览器设置的「系统」里打开图形加速。');
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  let r, html;
  try { r = await fetch(WS_PAGE, { credentials: 'same-origin', cache: 'no-cache' }); html = await r.text(); }
  catch (e) { console.warn(e); throw new Error('摄影棚没下载下来，请检查网络再试。'); }
  // 登录过期时服务器会把请求转到登录页，拿回来的就不是摄影棚了
  if (!html.includes('name="white-studio"')) throw Object.assign(new Error(r.ok ? '登录过期了，请重新登录。' : `摄影棚没下载下来（${r.status}），请稍后再试。`), { login: r.ok });
  const frame = document.createElement('iframe'); frame.title = '摄影棚'; frame.srcdoc = html;
  const ready = new Promise((ok, no) => { WS.ready = ok; frame.onload = () => no(new Error('摄影棚没能启动，请刷新网页再试。')); });   // 正常启动会先叫 ready，再触发 onload
  wsEl.prepend(frame);
  WS.api = await ready; wsEl.classList.add('ok');
  return WS.api;
})().catch(e => {
  console.warn(e); WS.loading = null; ws$('iframe')?.remove();
  wsWait(e.message, e.login ? '重新登录' : '再试一次'); ws$('[data-ws=retry]').dataset.login = e.login ? 1 : '';
  return null;
});
wsEl.addEventListener('click', e => {
  const b = e.target.closest('[data-ws]'); if (!b) return;
  if (b.dataset.ws === 'close') wsClose(); else if (b.dataset.login) location.reload(); else openWhiteStudio();
});

// ---------- 发请求 ----------
function wsStatus() {
  const cfg = apiCfg(); let to = '接口地址'; try { to = new URL(cfg.base).hostname; } catch {}
  return { key: !!cfg.key, model: cfg.model === API_DEF.model ? 'Nano Banana 2.1' : cfg.model, to: to.endsWith('googleapis.com') ? 'Gemini' : to };
}
// 估价（元）：图片按官方价 PRICE，再加参考图和思考的部分，零头是 2026-12-30 真拍 20 张的平均。文字模型 2027 年起涨一倍，按涨完的算。
// 主图场景要多送全景和家具清单，比白棚贵一点。换了别的模型不知道价钱，返回 null
function wsQuote(size, room) {
  if (apiCfg().model !== API_DEF.model) return null;
  const pano = PRICE['2K'] + .012, usd = { shot: PRICE[size] + (room ? .02 : .018), text: room ? .052 : .03, pano, room: .03 + pano, fix: PRICE['1K'] + .02 };
  return Object.fromEntries(Object.entries(usd).map(([k, v]) => [k, v * 7.2]));
}
// 报错照甲方那张对照表说大白话，原文留在控制台
const WS_WHY = { 400: '请检查图片与模型参数。', 401: 'API Key 不对，请到「设置」里检查。', 403: '这把 Key 没有生图权限，请到「设置」里检查。', 404: '当前模型不可用，请到「设置」里检查生图模型。', 429: '额度不足或请求频繁，稍后再试。', 500: '模型繁忙，请稍后再试。', 503: '模型繁忙，请稍后再试。' };
function wsWhy(e) {
  const m = e.message || String(e), code = (m.match(/^接口返回 (\d+)/) || [])[1];
  if (/location is not supported/i.test(m)) return '谷歌不支持现在网络所在的地区，要换个网络，或者在「设置」里换中转地址。';
  if (code && (WS_WHY[code] || /api.?key/i.test(m))) return `接口返回 ${code}。${/api.?key/i.test(m) ? WS_WHY[401] : WS_WHY[code]}`;
  const none = m.match(/^模型没有返回图片(（[^）]*）)?/);
  return none ? none[0] + '。请检查主图与姿势，或稍后再试。' : m.replace(/([^。！？])$/, '$1。');
}
// 摄影棚的请求单独记着：工作台里点「停止」不会掐断它，它里面点「停止」也不影响工作台
async function wsCall(run) {
  const old = new Set(inflight), wait = run(), mine = [...inflight].filter(c => !old.has(c));
  mine.forEach(c => { inflight.delete(c); WS.calls.add(c); }); WS.live++;
  try { return await wait; }
  catch (e) { console.warn(e); throw Object.assign(new Error(e.cancel ? '已停止' : wsWhy(e)), { cancel: !!e.cancel }); }
  finally { mine.forEach(c => WS.calls.delete(c)); WS.live--; }
}
// 里面传来的一串东西：图片是 data 地址，其余是文字
const wsParts = list => list.map(p => p.startsWith('data:image/') ? { inline_data: { mime_type: p.slice(5, p.indexOf(';')), data: p.slice(p.indexOf(',') + 1) } } : { text: p });
async function wsAsk({ parts, what }) {
  const cfg = apiCfg(), url = `${cfg.base.replace(/\/+$/, '')}/v1beta/models/${encodeURIComponent(cfg.text)}:generateContent`;
  const j = await wsCall(() => sendXHR(url, authHeaders(cfg), { contents: [{ role: 'user', parts: wsParts(parts) }], generationConfig: { responseMimeType: 'application/json' } }, what));
  if (j.promptFeedback && j.promptFeedback.blockReason) throw new Error('请求被拦截：' + j.promptFeedback.blockReason);
  const text = (((((j.candidates || [])[0] || {}).content || {}).parts) || []).filter(p => p.text && !p.thought).map(p => p.text).join('');
  try { return JSON.parse(text.replace(/^\s*```(?:json)?|```\s*$/g, '')); } catch { throw new Error(`${what}的结果不完整，没法用。可以再点一次。`); }
}
const wsPaint = ({ parts, ratio, size, what }) => wsCall(() => callModel(wsParts(parts), apiCfg(), ratio, size, undefined, 'campaign', what));

// ---------- 成片存进「我的作品」 ----------
// 主图连着拍几张都是同一张，只转一次
async function wsPhoto({ source, name }) {
  if (!WS.src || WS.src.source !== source || WS.src.photo.name !== name) {
    const blob = await (await fetch(source)).blob(), c = await blobToCanvas(blob);
    WS.src = { source, photo: { name, blob, W: c.width, H: c.height } };
  }
  return WS.src.photo;
}
const wsKeep = async ({ blob, name, tag, ratio, hero }) => histAdd({ res: blob, patch: null, clothId: null, clothName: `${tag} ${name}`, mode: tag, ratio, photo: await wsPhoto(hero) });
// quiet 是成套拍的：一张张不提示，全拍完再说一声
async function wsShoot({ parts, ratio, size, name, tag, hero, quiet }) {
  const tell = (...a) => { if (!WS.on && !quiet) status(...a); };
  let blob; try { blob = await wsPaint({ parts, ratio, size, what: '拍摄' }); } catch (e) { tell('摄影棚这张没拍成：' + e.message, true); throw e; }
  const saved = await wsKeep({ blob, name, tag, ratio, hero }), t = new Date(), n = (v, l = 2) => String(v).padStart(l, '0');
  tell(saved ? '摄影棚拍好一张，已放进「我的作品」' : '摄影棚拍好一张，但没能存进「我的作品」，请回摄影棚下载', !saved);
  return { blob, saved, url: quiet ? '' : URL.createObjectURL(blob), file: `${tag}_${t.getFullYear()}${n(t.getMonth() + 1)}${n(t.getDate())}_${n(t.getHours())}${n(t.getMinutes())}${n(t.getSeconds())}.${{ 'image/png': 'png', 'image/webp': 'webp' }[blob.type] || 'jpg'}` };
}

// ---------- 存进度 ----------
// 和工作台的进度放在同一个地方，每个账号各一份。钥匙名都以 studio 开头
async function wsStore(mode, run) {
  const db = await idb();
  try { return await new Promise((ok, no) => { const tx = db.transaction('k', mode), q = run(tx.objectStore('k')); tx.oncomplete = () => ok(q && q.result); tx.onerror = tx.onabort = () => no(tx.error); }); }
  finally { db.close(); }
}
const wsDB = {
  get: key => wsStore('readonly', s => s.get(key)),
  put: files => wsStore('readwrite', s => { for (const [k, v] of Object.entries(files)) if (v === null) s.delete(k); else s.put(v, k); }),
  wipe: () => wsStore('readwrite', s => { const q = s.getAllKeys(); q.onsuccess = () => q.result.filter(k => /^studio(-|$)/.test(k)).forEach(k => s.delete(k)); })
};

// iframe 里的 white-studio/host.js 从这里取东西
window.WhiteStudioHost = {
  user: ACCT ? ACCT.user : '', ready: api => WS.ready && WS.ready(api), status: wsStatus, close: wsClose, settings: () => { $('#setModal').hidden = false; $('#apiKey').focus(); },
  quote: wsQuote, ask: wsAsk, paint: wsPaint, shoot: wsShoot, keep: wsKeep, stop: () => WS.calls.forEach(c => c.abort('cancel')), store: wsDB,
  zip: async (files, name) => download(await makeZip(files), name), album: openLookbook, said: text => { if (!WS.on) status(text); },
  // 「先看一套示例」：samples/white-studio/demo/ 里的一套，点了才下载
  demo: async file => { const r = await fetch('samples/white-studio/demo/' + file, { credentials: 'same-origin', redirect: 'error' }); if (!r.ok) throw new Error(`示例 ${file} 没取到：${r.status}`); return r.blob(); },
};
// 设置弹窗能盖在摄影棚上面，关掉后马上用新填的 Key
new MutationObserver(() => { if ($('#setModal').hidden && WS.api) { WS.api.refresh(); if (WS.on) wsFocus(); } }).observe($('#setModal'), { attributes: true, attributeFilter: ['hidden'] });
// 焦点偶尔会落在摄影棚外面，这时按键不能改到下面工作台里的东西。设置和画册开着时照常
addEventListener('keydown', e => { if (WS.on && $('#setModal').hidden && !document.querySelector('dialog[open]')) e.stopPropagation(); }, true);
addEventListener('beforeunload', e => { if (WS.live) e.preventDefault(); });       // 有花钱的请求还没回来，关网页前提醒一下

$('#lbWhite').hidden = !HAS_ASSETS;
$('#lbWhite').onclick = () => { const v = V.list[V.at]; if (v && v.res) openWhiteStudio(v.res, v.title); };
if (wsHere() && HAS_ASSETS) openWhiteStudio();
