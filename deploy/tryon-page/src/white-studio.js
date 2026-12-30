// ===== 以下由 src/white-studio.js 注入：白棚摄影室的外壳 =====
// 三维取景、摆姿、提示词和界面都是甲方做的网页，源码在 white-studio/，打包成 samples/white-studio/index.html，点开才下载。
// 她的样式是写给整页的，会和工作台打架，所以装在一个 iframe 里。这里管开关、用学员自己的 Key 拍摄、把成片存进「我的作品」。
// 关掉只是收起来：底图、样片和正在拍的那张都还在，再打开接着用。刷新网页才会清空。
const WS_PAGE = 'samples/white-studio/index.html';
const WS = { on: false, api: null, loading: null, ready: null, live: 0, src: null, from: null };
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
      if (WS.live) status('白棚还在拍，拍好会放进「我的作品」');
    }
  }
  // 白棚盖在最上面时，下面的首页和工作台不接收点击和键盘
  hEl.inert = on || HM.scene !== 'home'; appEl.inert = on || HM.scene === 'home';
  if (on) wsFocus(); else if (WS.from && WS.from.isConnected) { WS.from.focus({ preventScroll: true }); WS.from = null; }
}
const wsClose = () => { if (wsHere()) history.back(); else wsShow(false); };
const wsFocus = () => { const f = ws$('iframe'); if (f && WS.api) f.contentWindow.focus(); };      // 粘贴图片、撤销姿势的按键要送进白棚里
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
  catch (e) { console.warn(e); throw new Error('白棚没下载下来，请检查网络再试。'); }
  // 登录过期时服务器会把请求转到登录页，拿回来的就不是白棚了
  if (!html.includes('name="white-studio"')) throw Object.assign(new Error(r.ok ? '登录过期了，请重新登录。' : `白棚没下载下来（${r.status}），请稍后再试。`), { login: r.ok });
  const frame = document.createElement('iframe'); frame.title = '白棚摄影室'; frame.srcdoc = html;
  const ready = new Promise((ok, no) => { WS.ready = ok; frame.onload = () => no(new Error('白棚没能启动，请刷新网页再试。')); });   // 正常启动会先叫 ready，再触发 onload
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

// ---------- 拍一张 ----------
function wsStatus() {
  const cfg = apiCfg(), own = cfg.model === API_DEF.model;
  let to = '接口地址'; try { to = new URL(cfg.base).hostname; } catch {}
  return { key: !!cfg.key, model: own ? 'Nano Banana 2.1' : cfg.model, to: to.endsWith('googleapis.com') ? 'Gemini' : to, price: own ? `约 ${((PRICE['1K'] + .006) * 7.2).toFixed(1)} 元` : '可能计费' };
}
// 报错照甲方那张对照表说大白话，原文留在控制台
const WS_WHY = { 400: '请检查图片与模型参数。', 401: 'API Key 不对，请到「设置」里检查。', 403: '这把 Key 没有生图权限，请到「设置」里检查。', 404: '当前模型不可用，请到「设置」里检查生图模型。', 429: '额度不足或请求频繁，稍后再试。', 500: '模型繁忙，请稍后再试。', 503: '模型繁忙，请稍后再试。' };
function wsWhy(e) {
  const m = e.message || String(e), code = (m.match(/^接口返回 (\d+)/) || [])[1];
  if (/location is not supported/i.test(m)) return '谷歌不支持现在网络所在的地区，要换个网络，或者在「设置」里换中转地址。';
  if (code && (WS_WHY[code] || /api.?key/i.test(m))) return `接口返回 ${code}。${/api.?key/i.test(m) ? WS_WHY[401] : WS_WHY[code]}`;
  const none = m.match(/^模型没有返回图片(（[^）]*）)?/);
  return none ? none[0] + '。请检查底图与姿势，或稍后再试。' : m.replace(/([^。！？])$/, '$1。');
}
const wsData = url => ({ inline_data: { mime_type: url.slice(5, url.indexOf(';')), data: url.slice(url.indexOf(',') + 1) } });
// 底图连着拍几张都是同一张，只转一次
async function wsPhoto(source, name) {
  if (!WS.src || WS.src.source !== source || WS.src.photo.name !== name) {
    const blob = await (await fetch(source)).blob(), c = await blobToCanvas(blob);
    WS.src = { source, photo: { name, blob, W: c.width, H: c.height } };
  }
  return WS.src.photo;
}
async function wsShoot({ source, guide, ratio, prompt, name, ref }) {
  // 两张图的说明和最后那句要求都是甲方的原话
  const parts = [{ text: '图一：主视觉真人底图，仅以此图确定人物身份和服装细节。' }, wsData(source), { text: '图二：白模构图，严格遵循此图姿势、透视、留白及取景范围。' }, wsData(guide), { text: prompt + '\n只输出一张满版真实时装摄影照片，不要拼图、三维白模、参考图边框、标题或水印。' }];
  const old = new Set(inflight), wait = callModel(parts, apiCfg(), ratio, '1K', undefined, 'campaign', '白棚拍摄');
  inflight.forEach(c => { if (!old.has(c)) inflight.delete(c); });      // 工作台里点「停止」，不该掐断白棚正在拍的这张
  WS.live++;
  try {
    const res = await wait, d = new Date(), t = [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()].map(n => String(n).padStart(2, '0'));
    const saved = await histAdd({ res, patch: null, clothId: null, clothName: '白棚 ' + name, mode: '白棚', ratio, photo: await wsPhoto(source, ref) });
    if (!WS.on) status(saved ? '白棚拍好一张，已放进「我的作品」' : '白棚拍好一张，但没能存进「我的作品」，请回白棚下载', !saved);
    return { url: URL.createObjectURL(res), saved, file: `白棚_${t.slice(0, 3).join('')}_${t.slice(3).join('')}.${{ 'image/png': 'png', 'image/webp': 'webp' }[res.type] || 'jpg'}` };
  } catch (e) {
    console.warn(e); const why = wsWhy(e);
    if (!WS.on) status('白棚这张没拍成：' + why, true);
    throw new Error(why);
  } finally { WS.live--; }
}
// iframe 里的 white-studio/host.js 从这里取东西
window.WhiteStudioHost = {
  user: ACCT ? ACCT.user : '', ready: api => WS.ready && WS.ready(api), status: wsStatus, shoot: wsShoot, close: wsClose,
  settings: () => { $('#setModal').hidden = false; $('#apiKey').focus(); },
};
// 设置弹窗能盖在白棚上面，关掉后白棚马上用新填的 Key
new MutationObserver(() => { if ($('#setModal').hidden && WS.api) { WS.api.refresh(); if (WS.on) wsFocus(); } }).observe($('#setModal'), { attributes: true, attributeFilter: ['hidden'] });
// 焦点偶尔会落在白棚外面，这时按键不能改到下面工作台里的东西
addEventListener('keydown', e => { if (WS.on && $('#setModal').hidden) e.stopPropagation(); }, true);
addEventListener('beforeunload', e => { if (WS.live) e.preventDefault(); });       // 有花钱的请求还没回来，关网页前提醒一下

$('#lbWhite').hidden = !HAS_ASSETS;
$('#lbWhite').onclick = () => { const v = V.list[V.at]; if (v && v.res) openWhiteStudio(v.res, v.title); };
if (wsHere() && HAS_ASSETS) openWhiteStudio();
