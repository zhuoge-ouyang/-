// ===== 以下由 src/home.js 注入：首页 =====

// ---------- 首页：先选“做什么”，再进工作台 ----------
// 首页盖在工作台上面，是同一个网页、不跳转：网址带 #work 是工作台，不带是首页，浏览器的后退键能在两者之间来回。
// 示例图在本站 samples/demo/（deploy/tryon-page/make-demo-assets.py 生成，文件名和这里的清单对应）。
// 双击打开本地文件时浏览器不让网页读取旁边的图片文件，所以示例那几排只在本站显示（和原来的“用示例试一下”一样）。
const DEMO_DIR = 'samples/demo/';
const DEMO = {
  // [文件名前缀, 名称, 类型（决定第 3 步默认换哪些部位：dress 短裙不含腿，dress-long 长裙含腿）, 卡片上写的品类, 有哪几张图（w 白底 d 细节 f 上身）]
  // 甲方给的 4 款裙子各有 3 张图；其余是从免费图库找来的，每件只有 1 张（出处见素材文件夹里的 网络示例图\来源.txt）
  clothes: [
    ['c01', '金色交叉吊带长裙', 'dress-long', '长裙', 'wdf'], ['c02', '灰色亚麻短袖 T 恤', 'top', '上衣', 'w'], ['c03', '红色修身西装外套', 'top', '外套', 'w'],
    ['c04', '水洗灰黑牛仔裤', 'pants', '长裤', 'w'], ['c05', '米白系带针织开衫', 'top', '上衣', 'w'], ['c06', '蓝色挂脖蕾丝短裙', 'dress', '短裙', 'wdf'],
    ['c07', '天蓝色长款大衣', 'top', '外套', 'w'], ['c08', '孔雀印花半身裙', 'bottom', '半身裙', 'w'], ['c09', '米白短袖针织衫', 'top', '上衣', 'w'],
    ['c10', '砖红色抹胸短裙', 'dress', '短裙', 'wdf'], ['c11', '绿色千鸟格西装', 'top', '外套', 'w'], ['c12', '灰色短款西装外套', 'top', '外套', 'w'],
    ['c13', '焦糖色蕾丝拼接长裙', 'dress-long', '长裙', 'wdf'],
  ],
  // m01…m12：每位是全身还是半身（写在卡片上）
  models: ['全身', '全身', '全身', '全身', '全身', '半身', '半身', '全身', '全身', '全身', '半身', '全身', '全身', '全身', '全身', '半身'],
  heads: 12,    // h01…h12：和上面的模特不是同一批人
};
const SHOTS = { w: ['white', '白底图'], d: ['detail', '细节图'], f: ['fit', 'fitting图'] };
const HM = { scene: document.documentElement.dataset.scene === 'work' ? 'work' : 'home', picked: false, urls: [] };
const hEl = $('#home'), hPage = $('#hpage'), appEl = $('.app');
const pad2 = n => String(n).padStart(2, '0');
const modelName = i => `示例模特 ${pad2(i + 1)}`, headName = i => `示例头像 ${pad2(i + 1)}`;
const hEsc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const HI = {
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  swap: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M7 8h12l-3.5-3.5M17 16H5l3.5 3.5"/></svg>',
  spark: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l1.9 6.1L20 10l-6.1 1.9L12 18l-1.9-6.1L4 10l6.1-1.9z"/></svg>',
  left: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg>',
  right: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
  person: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="8" r="3.6"/><path d="M5 20c0-3.6 3.1-6 7-6s7 2.4 7 6"/></svg>',
  hanger: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 8.5V8a2.2 2.2 0 10-2.2-2.2M12 8.5l8.3 6.2a1.3 1.3 0 01-.8 2.3h-15a1.3 1.3 0 01-.8-2.3z"/></svg>',
};

// ---------- 两个场景之间切换 ----------
function setScene(name, push = true) {
  if (name !== 'work') name = 'home';
  const changed = name !== HM.scene;
  HM.scene = name;
  document.documentElement.dataset.scene = name;
  hEl.inert = name !== 'home'; appEl.inert = name === 'home';   // 看不见的那一层不接收点击和键盘
  if (changed && push) history.pushState(null, '', name === 'work' ? '#work' : location.pathname + location.search);
  if (name === 'home') { if (changed) hToast.classList.remove('show'); homeRefresh(); } else homeMenu(false);   // 工作台里还没消失的旧提示不带到首页
}
addEventListener('popstate', () => setScene(location.hash === '#work' ? 'work' : 'home', false));
function enterWork() { if (S.gallery) openGallery(false); setScene('work'); }
const homeBusy = () => { if (running || B.running) { status('正在生成，请等这次完成或先停止', true); return true; } return false; };
// 工作台的快捷键（B 画笔、撤销等）绑在整个窗口上；在首页时拦下来，免得在首页按键改到工作台里的东西。设置弹窗开着时不拦（Esc 要能关它）。
addEventListener('keydown', e => {
  if (HM.scene !== 'home' || !$('#setModal').hidden) return;
  if (e.key === 'Escape') homeMenu(false);
  e.stopPropagation();
}, true);

// ---------- 首页上的提示：照抄工作台那条提示（status() 写的），不另起一套 ----------
const wToast = $('#toast'), hToast = $('#htoast');
new MutationObserver(() => {
  hToast.textContent = wToast.textContent;
  hToast.className = 'htoast' + (wToast.classList.contains('show') ? ' show' : '') + (wToast.classList.contains('err') ? ' err' : '');
}).observe(wToast, { attributes: true, attributeFilter: ['class'], childList: true, characterData: true, subtree: true });

// ---------- 生成卡片 ----------
const tile = (cls, file) => `<span class="tl ${cls}"><img src="${DEMO_DIR}${file}" alt="" draggable="false"></span>`;
const HOT = [
  { act: 'cloth', cls: 'cloth', t: '一键换衣', s: '上传照片，选件衣服，AI 帮你穿好',
    art: tile('a', 'm01.webp') + tile('b', 'c01.webp') + `<i class="fbadge">${HI.plus}</i>` },
  { act: 'head', cls: 'head', t: '换模特头', s: '衣服和姿势不动，只换成另一位模特',
    art: tile('a', 'h03.webp') + tile('b', 'h04.webp') + `<i class="fbadge">${HI.swap}</i>` },
  { act: 'batch', cls: 'batch', t: '批量换装', s: '一张照片，一口气试完整个衣柜',
    art: tile('a', 'm07.webp') + tile('f f1', 'c03.webp') + tile('f f2', 'c04.webp') + tile('f f3', 'c07.webp') + tile('f f4', 'c08.webp') },
  { act: 'sample', cls: 'sample', demo: true, t: '新手示例', s: '用示例照片和衣服，把五步走一遍',
    art: tile('a', 's-person.webp') + tile('b', 's-cloth.webp') + `<span class="fsteps">${[0, 1, 2, 3, 4].map(n => `<i style="--n:${n}"></i>`).join('')}</span>` },
  { act: 'gallery', cls: 'works', t: '我的作品', s: '生成过的每一张，都存在这里',
    art: ['w1', 'w2', 'w3'].map(c => `<span class="tl w ${c}">${HI.spark}</span>`).join('') + '<span class="fcount"></span>' },
].filter(c => ON_SITE || !c.demo);
$('#rowHot').innerHTML = HOT.map((c, i) => `<button class="fcard" data-act="${c.act}" style="--i:${i}"><span class="fart ${c.cls}">${c.art}</span><span class="ftxt"><b>${c.t}</b><small>${c.s}</small></span></button>`).join('');
// 小图取不到时（比如只拿到这一个网页文件、旁边没有 samples 文件夹）：那一格留空，不显示裂图标
$('#rowHot').addEventListener('error', e => { if (e.target.tagName === 'IMG') e.target.remove(); }, true);
const pcard = (kind, attr, i, img, alt, pill, title, sub) => `<button class="pcard ${kind}" ${attr}="${i}" style="--i:${i}"><span class="pimg"><img src="${DEMO_DIR}${img}" alt="" loading="lazy" draggable="false">${alt ? `<img class="alt" data-src="${DEMO_DIR}${alt}" alt="" draggable="false">` : ''}<span class="ppill">${pill}</span><i class="ptick">${HI.check}</i></span><span class="ptxt"><b>${title}</b><small>${sub}</small></span></button>`;
if (ON_SITE) {
  $('#rowClothes').innerHTML = DEMO.clothes.map(([id, name, , label, shots], i) => pcard('c', 'data-cloth', i, id + '.webp', shots.includes('d') ? id + '-detail.webp' : '', '用这件试穿', name, label + (shots.length > 1 ? ' · 白底、细节、上身 3 张' : ' · 1 张'))).join('');
  $('#rowModels').innerHTML = DEMO.models.map((tag, i) => pcard('m', 'data-model', i, `m${pad2(i + 1)}.webp`, '', '用这张照片', modelName(i), tag + '照')).join('');
  $('#rowHeads').innerHTML = Array.from({ length: DEMO.heads }, (_, i) => pcard('h', 'data-head', i, `h${pad2(i + 1)}.webp`, '', '换成这张脸', headName(i), '正脸参考')).join('');
} else $$('#home [data-demo]').forEach(el => el.hidden = true);
// 衣服卡片：鼠标第一次移上去才去取面料细节图，取到后和白底图交叉淡入
$('#rowClothes').addEventListener('pointerover', e => {
  const im = e.target.closest('.pcard') && e.target.closest('.pcard').querySelector('.alt[data-src]');
  if (!im) return;
  im.onload = () => im.classList.add('ok'); im.src = im.dataset.src; im.removeAttribute('data-src');
});

// ---------- 功能卡：跟着鼠标微微倾斜，里面的小图错开一点点（有远近的感觉） ----------
$$('#rowHot .fcard').forEach(c => {
  const a = c.querySelector('.fart'), clamp = v => Math.min(1, Math.max(0, v));
  c.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return;
    const r = a.getBoundingClientRect(), x = clamp((e.clientX - r.left) / r.width), y = clamp((e.clientY - r.top) / r.height);
    c.classList.add('tilting');
    a.style.setProperty('--ry', ((x - .5) * 7).toFixed(2) + 'deg'); a.style.setProperty('--rx', ((.5 - y) * 6).toFixed(2) + 'deg');
    a.style.setProperty('--mx', (x * 100).toFixed(1) + '%'); a.style.setProperty('--my', (y * 100).toFixed(1) + '%');
    a.style.setProperty('--px', ((x - .5) * 2).toFixed(3)); a.style.setProperty('--py', ((y - .5) * 2).toFixed(3));
  });
  c.addEventListener('pointerleave', () => { c.classList.remove('tilting'); ['--rx', '--ry', '--px', '--py'].forEach(p => a.style.removeProperty(p)); });
});

// ---------- 每一排：左右箭头、两头渐隐 ----------
$$('#home .hscroll').forEach(sc => {
  const tr = sc.querySelector('.htrack');
  sc.insertAdjacentHTML('beforeend', `<button class="harrow l" aria-label="向左看">${HI.left}</button><button class="harrow r" aria-label="向右看">${HI.right}</button>`);
  const upd = () => {
    const max = tr.scrollWidth - tr.clientWidth;
    sc.classList.toggle('can-l', tr.scrollLeft > 8); sc.classList.toggle('can-r', tr.scrollLeft < max - 8);
    const pic = tr.querySelector('.fart,.pimg');   // 箭头对着图片的正中间，不算下面的文字
    if (pic) sc.style.setProperty('--ay', (pic.offsetTop + pic.offsetHeight / 2) + 'px');
  };
  tr.addEventListener('scroll', upd, { passive: true });
  new ResizeObserver(upd).observe(tr);
  sc.addEventListener('click', e => { const b = e.target.closest('.harrow'); if (b) tr.scrollBy({ left: (b.classList.contains('l') ? -1 : 1) * tr.clientWidth * .8, behavior: 'smooth' }); });
  sc.upd = upd;
});

// ---------- 分类条：点了滚到那一排；滚动时跟着换 ----------
const hSecs = () => $$('#home .hrow').filter(s => !s.hidden);
function homeTab(name) {
  const tabs = $('#htabs'), b = tabs.querySelector(`[data-tab="${name}"]`); if (!b) return;
  tabs.querySelectorAll('button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', x === b); });
  tabs.style.setProperty('--x', b.offsetLeft + 'px'); tabs.style.setProperty('--w', b.offsetWidth + 'px');
}
function homeJump(name) {
  const s = hEl.querySelector(`.hrow[data-sec="${name}"]`);
  if (s && !s.hidden) s.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function homeScroll() {
  const y = hPage.scrollTop, top = hPage.getBoundingClientRect().top, secs = hSecs();
  hPage.classList.toggle('scrolled', y > 6);
  $('#hero').style.setProperty('--hs', Math.min(1, y / 420).toFixed(3));   // 大标题随滚动轻轻上移、变淡
  let curSec = secs[0];
  for (const s of secs) if (s.getBoundingClientRect().top - top <= 210) curSec = s;
  if (y + hPage.clientHeight >= hPage.scrollHeight - 4) curSec = secs[secs.length - 1];
  if (curSec && curSec.dataset.sec !== HM.tab) { HM.tab = curSec.dataset.sec; homeTab(HM.tab); }
}
hPage.addEventListener('scroll', homeScroll, { passive: true });
new ResizeObserver(() => homeTab(HM.tab || 'hot')).observe($('#htabs'));
// 滚到哪一排，那一排的卡片才依次浮上来
const hSeen = new IntersectionObserver(es => es.forEach(en => {
  if (!en.isIntersecting) return;
  en.target.classList.add('in'); hSeen.unobserve(en.target);
  const sc = en.target.querySelector('.hscroll'); if (sc && sc.upd) sc.upd();
}), { root: hPage, threshold: .12 });
$$('#home .hrow').forEach(s => hSeen.observe(s));

// ---------- 我的作品这一排（读本机浏览器里存的作品） ----------
async function homeWorks() {
  let list = [];
  try { list = await histAll(); } catch (e) { console.warn('读取作品失败', e); }
  HM.urls.forEach(u => URL.revokeObjectURL(u)); HM.urls = [];
  const top = list.slice(0, 14).map(e => { const u = URL.createObjectURL(e.thumb || e.res); HM.urls.push(u); return { e, u }; });
  $('#worksNote').textContent = list.length ? `共 ${list.length} 张` : '';
  $('#worksMore').hidden = !list.length;
  $('#rowWorks').innerHTML = top.length
    ? top.map(({ e, u }, i) => `<button class="pcard w" data-work="${hEsc(e.id)}" style="--i:${i}"><span class="pimg"><img src="${u}" alt="" draggable="false"><span class="ppill">看大图</span></span><span class="ptxt"><b>${hEsc(e.clothName)}</b><small>${fmtT(e.t)}</small></span></button>`).join('')
    : '<div class="wempty"><b>还没有作品</b>生成过的每一张都会自动出现在这里，关掉网页也不会丢。</div>';
  $$('#rowHot .works .w').forEach((t, k) => { t.innerHTML = top[k] ? `<img src="${top[k].u}" alt="" draggable="false">` : HI.spark; });
  const cnt = $('#rowHot .fcount'); if (cnt) cnt.textContent = list.length ? `${list.length} 张` : '';
  const sc = $('#rowWorks').closest('.hscroll'); if (sc.upd) sc.upd();
}

// ---------- 底部悬浮条：已选的照片 + 衣服（或模特头），凑齐两样就能开始 ----------
function homeDock() {
  const head = isHeadMode(), it = cur(), hasItem = !!it && it.items.length > 0, hasPhoto = !!S.orig, unit = head ? '模特头' : '衣服';
  const show = HM.scene === 'home' && (hasPhoto || (HM.picked && hasItem));
  $('#hdock').hidden = !show;
  hEl.style.setProperty('--dockpad', show ? '84px' : '0px');
  if (!show) return;
  const fill = (el, url, icon, title) => {
    el.title = title; el.classList.toggle('full', !!url);
    if (url) { if (!el.firstElementChild || el.firstElementChild.getAttribute('src') !== url) el.innerHTML = `<img src="${url}" alt="">`; }
    else el.innerHTML = icon;
  };
  const cover = hasItem ? (it.items.find(p => p.role === curRoleOrder()[0]) || it.items[0]).url : '';
  fill($('#dockPhoto'), hasPhoto ? $('#photoThumb').src : '', HI.person, hasPhoto ? '换一张人物照片' : '上传人物照片');
  fill($('#dockItem'), cover, HI.hanger, hasItem ? `换一${head ? '个' : '件'}${unit}` : `挑一${head ? '个' : '件'}${unit}`);
  const t = $('#dockT'), s = $('#dockS'), go = $('#dockGo');
  if (hasPhoto && hasItem) { t.textContent = head ? '可以开始换头了' : '可以开始试穿了'; s.textContent = `${S.name} + ${it.name}`; go.textContent = head ? '开始换头' : '开始试穿'; go.dataset.go = 'work'; }
  else if (hasPhoto) { t.textContent = '照片选好了'; s.textContent = `再挑一${head ? '个' : '件'}${unit}，或进工作台上传自己的`; go.textContent = '进入工作台'; go.dataset.go = 'work'; }
  else { t.textContent = `已选“${it.name}”`; s.textContent = '再选一张人物照片'; go.textContent = '上传照片'; go.dataset.go = 'upload'; }
}
// 示例卡片上的“已选”对勾
function homeMarks() {
  const photo = S.orig ? S.name : '', name = curName(), head = isHeadMode();
  $$('#rowModels .pcard').forEach((c, i) => c.classList.toggle('on', photo === modelName(i)));
  $$('#rowClothes .pcard').forEach((c, i) => c.classList.toggle('on', !head && name === DEMO.clothes[i][1]));
  $$('#rowHeads .pcard').forEach((c, i) => c.classList.toggle('on', head && name === headName(i)));
}
function homeRefresh() { homeDock(); homeMarks(); homeWorks(); }

// ---------- 点示例卡片 ----------
async function demoFile(file, name) {
  const r = await fetch(DEMO_DIR + file);
  if (!r.ok) throw new Error(`示例图片下载失败（${r.status}），请刷新页面再试`);
  const b = await r.blob();
  // 登录过期时服务器会把请求转到登录页，拿回来的就不是图片了
  if (!/^image\//.test(b.type)) throw new Error('示例图片没取到，可能是登录过期了，请刷新页面');
  return new File([b], name, { type: b.type });
}
// 选完一样之后：照片和衣服都齐了就进工作台（停半秒，让人看清对勾和底部悬浮条）；还差一样就滚到该选的那一排
function afterPick() {
  HM.picked = true; homeDock(); homeMarks();
  if (S.orig && cur() && S.prods.length) {
    if (S.step < 3) goStep(3);
    setTimeout(() => { if (HM.scene === 'home') setScene('work'); }, 520);
  } else homeJump(S.orig ? (isHeadMode() ? 'heads' : 'clothes') : 'models');
}
async function pickDemo(card, run) {
  if (homeBusy()) return;
  card.classList.add('loading');
  try { await run(); afterPick(); }
  catch (e) { console.error(e); status(e.message || String(e), true); }
  finally { card.classList.remove('loading'); }
}
const pickCloth = (i, card) => pickDemo(card, async () => {
  const [id, name, kind, , shots] = DEMO.clothes[i];
  if (!S.lib.some(x => x.name === name)) {
    const files = await Promise.all([...shots].map(s => SHOTS[s]).map(([k, label]) => demoFile(`${id}-${k}.jpg`, `${name}_${label}.jpg`)));
    if (isHeadMode()) setWorkMode('cloth');
    if (!S.lib.some(x => x.name === name)) {   // 下载期间没被重复点进来
      importGroups([{ name, files }]);
      // 名称里看不出长短的裙子（比如“吊带裙”）会被当成短裙，这里按清单写明类型，第 3 步默认部位才对
      const it = S.lib.find(x => x.name === name);
      if (it) { it.kind = kind; saveLib(); renderLib(); S.partsKey = null; if (S.orig && S.step >= 3) { applyParts(); if (S.step > 3) goStep(3); } }
      return;
    }
  }
  if (isHeadMode()) setWorkMode('cloth');
  selectCloth(S.lib.find(x => x.name === name).id);
});
const pickModel = (i, card) => pickDemo(card, async () => {
  const f = await demoFile(`m${pad2(i + 1)}.jpg`, modelName(i) + '.jpg');
  await openPhoto(f, f.name);
});
const pickHead = (i, card) => pickDemo(card, async () => {
  const name = headName(i);
  if (!S.headLib.some(x => x.name === name)) {
    const f = await demoFile(`h${pad2(i + 1)}.jpg`, `${name}_正脸.jpg`);
    if (!isHeadMode()) setWorkMode('head');
    if (!S.headLib.some(x => x.name === name)) { importGroups([{ name, files: [f] }]); return; }
  }
  if (!isHeadMode()) setWorkMode('head');
  selectCloth(S.headLib.find(x => x.name === name).id);
});
// 自己的照片（点“上传人物照片”或直接拖进首页）：读完就进工作台
async function homeOpenPhoto(f) {
  if (homeBusy()) return;
  try { await openPhoto(f, f.name); HM.picked = true; setScene('work'); }
  catch (e) { console.error(e); status(e.message || String(e), true); }
}
$('#hFile').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) homeOpenPhoto(f); };

// ---------- 首页上的按钮 ----------
const toCloth = () => { if (!isHeadMode()) return true; if (homeBusy()) return false; setWorkMode('cloth'); return true; };
const HACT = {
  top: () => hPage.scrollTo({ top: 0, behavior: 'smooth' }),
  work: enterWork,
  cloth: () => { if (toCloth()) enterWork(); },
  head: () => { if (!isHeadMode()) { if (homeBusy()) return; setWorkMode('head'); } enterWork(); },
  batch: () => {
    if (!toCloth()) return;
    if (!S.multi) $('#libMulti').click();
    if (innerWidth <= 1180) $('#lib').classList.add('open');
    enterWork();
    if (!S.lib.length) status('先把几件衣服拖进右边“我的衣服”，再点选要一起换的');
  },
  gallery: async () => { await openGallery(true); setScene('work'); },
  settings: () => { $('#setModal').hidden = false; },
  upload: () => $('#hFile').click(),
  sample: async () => {
    if (homeBusy()) return;
    await loadSample();
    if (S.orig && S.name === '示例人物') { HM.picked = true; setScene('work'); }
  },
};
function homeMenu(open) {
  const m = $('#hAcctMenu'); if (m.hidden === !open) return;
  m.hidden = !open; $('#hAcctBtn').setAttribute('aria-expanded', open);
}
hEl.addEventListener('click', async e => {
  const t = e.target;
  if (t.closest('#hAcctBtn')) { homeMenu($('#hAcctMenu').hidden); return; }
  if (!t.closest('#hAcctMenu')) homeMenu(false);
  if (t.closest('.harrow')) return;
  let b;
  if ((b = t.closest('[data-cloth]'))) return pickCloth(+b.dataset.cloth, b);
  if ((b = t.closest('[data-model]'))) return pickModel(+b.dataset.model, b);
  if ((b = t.closest('[data-head]'))) return pickHead(+b.dataset.head, b);
  if ((b = t.closest('[data-work]'))) {   // 作品卡片：进“我的作品”并直接打开这一张的大图对比
    await openGallery(true); setScene('work');
    const g = [...document.querySelectorAll('#galGrid [data-gopen]')].find(x => x.dataset.gopen === b.dataset.work);
    if (g) g.click();
    return;
  }
  if ((b = t.closest('[data-tab]'))) return homeJump(b.dataset.tab);
  if ((b = t.closest('[data-jump]'))) return homeJump(b.dataset.jump);
  if ((b = t.closest('[data-act]')) && HACT[b.dataset.act]) return HACT[b.dataset.act]();
  if (t.closest('#dockGo')) return $('#dockGo').dataset.go === 'upload' ? HACT.upload() : enterWork();
  if (t.closest('#dockPhoto')) return HACT.upload();
  if (t.closest('#dockItem')) return homeJump(isHeadMode() ? 'heads' : 'clothes');
});
// 工作台里回首页的入口：左上角的名字，以及“去首页挑示例”的链接（data-home-jump：要滚到的那一排；lib 表示按当前模式选衣服或模特头）
document.querySelectorAll('.app [data-home-jump]').forEach(b => {
  if (b.dataset.homeJump && !ON_SITE) { b.hidden = true; return; }
  b.addEventListener('click', () => {
    const to = b.dataset.homeJump === 'lib' ? (isHeadMode() ? 'heads' : 'clothes') : b.dataset.homeJump;
    setScene('home');
    if (to) { HM.picked = true; homeDock(); requestAnimationFrame(() => homeJump(to)); }
  });
});

// ---------- 把照片拖进首页 ----------
let hDragN = 0;
const hasFiles = e => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');
const hDropOff = () => { hDragN = 0; $('#hdrop').classList.remove('on'); };
hEl.addEventListener('dragenter', e => { if (!hasFiles(e)) return; e.preventDefault(); hDragN++; $('#hdrop').classList.add('on'); });
hEl.addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
hEl.addEventListener('dragleave', () => { if (--hDragN <= 0) hDropOff(); });
hEl.addEventListener('drop', e => {
  if (!hasFiles(e)) return;
  e.preventDefault(); hDropOff();
  const f = [...e.dataTransfer.files].find(isImg);
  if (f) homeOpenPhoto(f); else status('拖进来的不是图片', true);
});

// ---------- 账号 ----------
if (ACCT) {
  $('#hAcct').hidden = false;
  $('#hAcctName').textContent = $('#hAcctUser').textContent = ACCT.user;
  $('#hAcctAdmin').hidden = ACCT.role !== 'admin';
}

// ---------- 开场 ----------
setScene(HM.scene, false);
homeScroll();
// 等第一帧画完再打开转场，免得一打开页面就看到“从首页切到工作台”的动画
requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.classList.add('hready')));
