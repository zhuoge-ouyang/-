// ===== 以下由 src/home.js 注入：首页 =====

// ---------- 首页：先选“做什么”，再进工作台 ----------
// 首页盖在工作台上面，是同一个网页、不跳转：网址带 #work 是工作台，不带是首页，浏览器的后退键能在两者之间来回。
// 示例图在本站 samples/demo/（deploy/tryon-page/make-demo-assets.py 生成，文件名和这里的清单对应）。
// 双击打开本地文件时浏览器不让网页读取旁边的图片文件，所以示例那几排只在本站显示（和原来的“用示例试一下”一样）。
const DEMO_DIR = 'samples/demo/';
const DEMO = {
  // [文件名前缀, 名称, 类型（决定第 3 步默认换哪些部位：dress 短裙不含腿，dress-long 长裙含腿）, 卡片上写的品类, 有哪几张图（w 白底 d 细节 f 上身）]
  // 全部为「ZARA_10款女装素材_2026-11-11」的 10 款，每款均含白底、细节、上身 3 张图
  clothes: [
    ['c01', '巧克力色丝绒蕾丝吊带裙', 'dress-long', '长裙', 'wdf'],
    ['c02', '黑色挂脖蕾丝短裙', 'dress', '短裙', 'wdf'],
    ['c03', '焦糖色蕾丝拼接长裙', 'dress-long', '长裙', 'wdf'],
    ['c04', '午夜蓝不对称领缎面裙', 'dress-long', '长裙', 'wdf'],
    ['c05', '蓝色挂脖蕾丝短裙', 'dress', '短裙', 'wdf'],
    ['c06', '金色交叉吊带长裙', 'dress-long', '长裙', 'wdf'],
    ['c07', '黑色长袖系带中长裙', 'dress-long', '中长裙', 'wdf'],
    ['c08', '酒红色亮面中长裙', 'dress-long', '中长裙', 'wdf'],
    ['c09', '暗粉色褶皱长裙', 'dress-long', '长裙', 'wdf'],
    ['c10', '砖红色抹胸短裙', 'dress', '短裙', 'wdf'],
  ],
  // m01…m39：全部为「模特全身照素材1」里的棚拍全身照
  models: Array(39).fill('全身'),
  heads: 39,    // h01…h39：全部为「头像素材5」三视图模卡（正脸 + 半侧脸 + 侧脸 3 张）
};
const SHOTS = { w: ['white', '白底图'], d: ['detail', '细节图'], f: ['fit', 'fitting图'] };
const HEAD_SHOTS = [['front', '01_正脸'], ['half', '02_半侧脸'], ['side', '03_侧脸']];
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
  if (name === 'home') { if (changed) hToast.classList.remove('show'); homeRefresh(); } else { homeMenu(false); skillClose(); }   // 工作台里还没消失的旧提示不带到首页
}
addEventListener('popstate', () => setScene(location.hash === '#work' ? 'work' : 'home', false));
function enterWork() { if (S.gallery) openGallery(false); setScene('work'); }
const homeBusy = () => { if (running || B.running) { status('正在生成，请等这次完成或先停止', true); return true; } return false; };
// 工作台的快捷键（B 画笔、撤销等）绑在整个窗口上；在首页时拦下来，免得在首页按键改到工作台里的东西。设置弹窗开着时不拦（Esc 要能关它）。
addEventListener('keydown', e => {
  if (document.querySelector('dialog[open]') || HM.scene !== 'home' || !$('#setModal').hidden) return;
  if (e.key === 'Escape') { if (!$('#skm').hidden) skillClose(); else homeMenu(false); }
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
  { act: 'white', cls: 'white', demo: true, t: '白棚摄影室', s: '给白模摆姿势、架相机，按快门拍成真人照',
    art: ['pose', 'photo'].map((f, k) => `<span class="tl ${'ab'[k]}"><img src="samples/white-studio/card-${f}.webp" alt="" draggable="false"></span>`).join('') + '<i class="wshot"></i>' },
  { act: 'batch', cls: 'batch', t: '批量换装', s: '一张照片，一口气试完整个衣柜',
    art: tile('a', 'm07.webp') + tile('f f1', 'c03.webp') + tile('f f2', 'c04.webp') + tile('f f3', 'c07.webp') + tile('f f4', 'c08.webp') },
  { act: 'sample', cls: 'sample', demo: true, t: '新手示例', s: '用示例照片和衣服，把五步走一遍',
    art: tile('a', 's-person.webp') + tile('b', 's-cloth.webp') + `<span class="fsteps">${[0, 1, 2, 3, 4].map(n => `<i style="--n:${n}"></i>`).join('')}</span>` },
  { act: 'gallery', cls: 'works', t: '我的作品', s: '生成过的每一张，都存在这里',
    art: ['w1', 'w2', 'w3'].map(c => `<span class="tl w ${c}">${HI.spark}</span>`).join('') + '<span class="fcount"></span>' },
].filter(c => HAS_ASSETS || !c.demo);
$('#rowHot').innerHTML = HOT.map((c, i) => `<button class="fcard" data-act="${c.act}" style="--i:${i}"><span class="fart ${c.cls}">${c.art}</span><span class="ftxt"><b>${c.t}</b></span></button>`).join('');
// 小图取不到时（比如只拿到这一个网页文件、旁边没有 samples 文件夹）：那一格留空，不显示裂图标
$('#rowHot').addEventListener('error', e => { if (e.target.tagName === 'IMG') e.target.remove(); }, true);
const pcard = (kind, attr, i, img, alt, pill, title, sub = '') => `<button class="pcard ${kind}" ${attr}="${i}" style="--i:${i}"><span class="pimg"><img src="${DEMO_DIR}${img}" alt="" loading="lazy" draggable="false">${alt ? `<img class="alt" data-src="${DEMO_DIR}${alt}" alt="" draggable="false">` : ''}<span class="ppill">${pill}</span><i class="ptick">${HI.check}</i></span><span class="ptxt"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span></button>`;
if (HAS_ASSETS) {
  $('#rowClothes').innerHTML = DEMO.clothes.map(([id, name, , , shots], i) => pcard('c', 'data-cloth', i, id + '.webp', shots.includes('d') ? id + '-detail.webp' : '', '用这件试穿', name)).join('');
  $('#rowModels').innerHTML = DEMO.models.map((_, i) => pcard('m', 'data-model', i, `m${pad2(i + 1)}.webp`, '', '用这张照片', modelName(i))).join('');
  $('#rowHeads').innerHTML = Array.from({ length: DEMO.heads }, (_, i) => {
    const id = `h${pad2(i + 1)}`;
    return pcard('h', 'data-head', i, `${id}.webp`, `${id}-half.webp`, '换成这张脸', headName(i));
  }).join('');
} else $$('#home [data-demo]').forEach(el => el.hidden = true);
// 衣服与头像卡片：鼠标第一次移上去才去取副图（衣服面料细节 / 模特 45° 半侧颜），取到后交叉淡入
['#rowClothes', '#rowHeads'].forEach(sel => $(sel).addEventListener('pointerover', e => {
  const im = e.target.closest('.pcard') && e.target.closest('.pcard').querySelector('.alt[data-src]');
  if (!im) return;
  im.onload = () => im.classList.add('ok'); im.src = im.dataset.src; im.removeAttribute('data-src');
}));

// 站内工具与 Skill 共用卡片。下载包和介绍图留在受保护的静态资源目录。
const SK_DATA = __SKILLS_JSON__;
const SK_DIR = 'skills/';
const SK_LIST = SK_DATA && Array.isArray(SK_DATA.skills) ? SK_DATA.skills : [];
const SK_GROUP = { tool: '试衣准备', layout: '成片创作' };
const SK_RUN = {
  'fashion-product-fidelity': {kind:'fidelity', label:'精准还原'},
  'official-sku-images': {kind:'sku', label:'导入商品清单'},
  'brand-film-storyboard': {kind:'film', label:'写视频分镜'},
  'fashion-editorial-soul': {kind:'editorial', label:'策划大片'},
  'fashion-lookbook-layout': {kind:'lookbook', label:'排画册'}
};
const skById = id => SK_LIST.find(s => s.id === id);
const skImg = file => `<img src="${DEMO_DIR}${file}" alt="" draggable="false">`;
const SK_SEARCH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6"/><path d="M15.2 15.2L20 20"/></svg>';
// 封面：用首页本来就要加载的示例小图拼出来（服务器带宽小，不另外放大图）。清单里给了 image 就直接用那张图。
const SK_ART = {
  // 找参考图：五列瀑布流（[文件名, 宽高比]），每列起点高低不同
  gallery: () => `<span class="skw" aria-hidden="true">${[
    [['m10', '2/3'], ['c03', '4/5'], ['m06', '2/3']], [['c08', '1/1'], ['m02', '2/3'], ['h03', '5/6'], ['c04', '2/3']], [['m13', '2/3'], ['c07', '3/4'], ['m09', '2/3']],
    [['h04', '5/6'], ['m15', '2/3'], ['c01', '4/5'], ['m08', '2/3']], [['m12', '2/3'], ['s-cloth', '3/4'], ['m07', '2/3']],
  ].map((col, k) => `<span style="--y0:${[0, -7, 4, -11, -3][k]}cqw">${col.map(([f, ar]) => `<i style="aspect-ratio:${ar}">${skImg(f + '.webp')}</i>`).join('')}</span>`).join('')}</span><i class="fbadge">${SK_SEARCH}</i>`,
  // 时尚大片：后面一页策划稿（标题、几行字、一排色卡），前面把一张图切成九格
  editorial: () => `<span class="skp" aria-hidden="true"><b></b><u></u><u></u><em>${['#c9a27e', '#7d5a45', '#e9dccb', '#2f2a27'].map(c => `<i style="--c:${c}"></i>`).join('')}</em><u></u><u></u><u></u><u></u></span>`
    + `<span class="skg" aria-hidden="true">${Array.from({ length: 9 }, (_, k) => `<i style="background-image:url(${DEMO_DIR}m04.webp);background-position:${k % 3 * 50}% ${Math.floor(k / 3) * 50}%"></i>`).join('')}</span>`,
  // 品牌短片分镜：同一张图的远景、中景、特写三张分镜卡
  film: () => ['A1', 'A2', 'A3'].map((n, k) => `<span class="skf f${k + 1}" style="--n:${k}" aria-hidden="true"><span>${skImg('m01.webp')}</span><b>${n}<em>5s</em></b><u></u><u></u></span>`).join(''),
  // 女装画册排版：后方折页 + 前方“一大三小”3:4 画册整页
  lookbook: () => `<span class="skl-back" aria-hidden="true">${['m09', 'm10', 'm12', 'm13'].map(f => `<i>${skImg(f + '.webp')}</i>`).join('')}</span>`
    + `<span class="skl-page" aria-hidden="true"><span class="skl-hero">${skImg('m03.webp')}</span><span class="skl-side">${['m05', 'm06', 'm08'].map((f, k) => `<i style="--n:${k}">${skImg(f + '.webp')}</i>`).join('')}</span></span>`,
  // 服装还原提示词：左侧白底图 + 局部面料放大镜，右侧按款结构化提示词卡
  fidelity: () => `<span class="skd-gar" aria-hidden="true">${skImg('c01.webp')}</span>`
    + `<span class="skd-loupe" aria-hidden="true">${skImg('c01-detail.webp')}</span>`
    + `<span class="skd-spec" aria-hidden="true"><b>LOOK 01<i></i></b><u></u><u class="s"></u><u class="hi"></u><u></u><u class="s"></u><u></u></span>`,
  // 官网 SKU 采集：同款同色三类图（白底、细节、上身）+ 核对通过标记
  sku: () => [['01', '白底', 'c06'], ['02', '细节', 'c06-detail'], ['03', '上身', 'c06-fit']].map(([n, t, f], k) => `<span class="skq q${k + 1}" style="--n:${k}" aria-hidden="true"><span>${skImg(f + (k === 2 ? '.jpg' : '.webp'))}<i class="skq-ok">${HI.check}</i></span><b>${n}<em>${t}</em></b></span>`).join(''),
};
const skCover = s => SK_ART[s.cover] ? s.cover : 'gallery';
const skArt = s => s.image ? `<img class="skimg" src="${SK_DIR}${hEsc(s.image)}" alt="" draggable="false">` : SK_ART[skCover(s)]();
const skTags = s => (s.tags || []).map(t => `<i>${hEsc(t)}</i>`).join('');
const skCard = (s, i) => `<button class="fcard scard" data-skill="${hEsc(s.id)}" style="--i:${i}"><span class="fart sk-${skCover(s)}">${skArt(s)}<span class="ppill">${SK_RUN[s.id]?.label || '查看 Skill'} ›</span></span><span class="ftxt"><b>${hEsc(s.name)}</b><small>${hEsc(s.summary)}</small></span></button>`;
function chooseStudioGroup(group) {
  $$('#studioGroups button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.group === group)));
  $$('#studioRow [data-skrow]').forEach(sc => {
    sc.hidden = sc.dataset.skrow !== group;
    if (!sc.hidden) {
      sc.querySelector('.htrack').scrollLeft = 0;
      sc.upd?.();
    }
  });
}
for (const sc of $$('#studioRow [data-skrow]')) {
  const group = sc.dataset.skrow, list = SK_LIST.filter(s => s.group === group).sort((a,b) => a.order - b.order);
  $('#studioGroups [data-group="' + group + '"]').hidden = !list.length;
  sc.querySelector('.htrack').innerHTML = list.map(skCard).join('');
  sc.addEventListener('error', e => { if (e.target.tagName === 'IMG') e.target.remove(); }, true);
}
if (SK_LIST.length) chooseStudioGroup($('#studioGroups button:not([hidden])').dataset.group);
$('#studioGroups').addEventListener('click', e => {
  const b = e.target.closest('[data-group]');
  if (b) chooseStudioGroup(b.dataset.group);
});

// ---------- 功能卡、Skill 卡：跟着鼠标微微倾斜，里面的小图错开一点点（有远近的感觉） ----------
$$('#home .fcard').forEach(c => {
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
    ? top.map(({ e, u }, i) => `<button class="pcard w" data-work="${hEsc(e.id)}" style="--i:${i}"><span class="pimg"><img src="${u}" alt="" draggable="false"><span class="ppill">看大图</span></span><span class="ptxt"><b>${hEsc(e.clothName)}</b></span></button>`).join('')
    : '<div class="wempty"><b>还没有作品</b></div>';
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
// 大标题下面那行“第一次用？先看上手教程”：只给还没填 Key 的人看（教程在本站，单独打开这个网页文件时不显示）
const heroGuide = () => { $('#heroGuide').hidden = !HAS_ASSETS || !!apiCfg().key; };
new MutationObserver(heroGuide).observe($('#setModal'), { attributes: true, attributeFilter: ['hidden'] });   // 在设置里填好 Key、关掉弹窗后马上收起
function homeRefresh() { homeDock(); homeMarks(); homeWorks(); heroGuide(); }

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
  const id = `h${pad2(i + 1)}`, name = headName(i);
  const existing = S.headLib.find(x => x.name === name);
  // 未添加或本地还是旧版单张示例头像时，拉取新版三视角（正脸 + 半侧脸 + 侧脸）
  if (!existing || existing.items.length < 3) {
    const files = await Promise.all(HEAD_SHOTS.map(([k, label]) => demoFile(`${id}-${k}.jpg`, `${name}_${label}.jpg`)));
    if (!isHeadMode()) setWorkMode('head');
    const nowExist = S.headLib.find(x => x.name === name);
    if (!nowExist) { importGroups([{ name, files }]); return; }
    if (nowExist.items.length < 3) {
      nowExist.items.forEach(p => { try { URL.revokeObjectURL(p.url); } catch {} });
      nowExist.items = makeItems(files);
      saveLib(); selectCloth(nowExist.id);
      return;
    }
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
  white: () => openWhiteStudio(),
  upload: () => $('#hFile').click(),
  sample: async () => {
    if (homeBusy()) return;
    if (sampleLoading) { status('正在载入示例照片和衣服，请稍候…'); return; }
    const triggers = $$('#home [data-act="sample"]');
    const saved = triggers.map(el => {
      const isBtn = el.classList.contains('hbtn');
      const html = isBtn ? el.innerHTML : null;
      el.classList.add('loading');
      if (isBtn) { el.disabled = true; el.innerHTML = '<i class="hspin" aria-hidden="true"></i>正在载入示例…'; }
      return { el, isBtn, html };
    });
    let ok = false;
    try { ok = await loadSample(); }
    finally {
      saved.forEach(({ el, isBtn, html }) => {
        el.classList.remove('loading');
        if (isBtn) { el.disabled = false; el.innerHTML = html; }
      });
    }
    if (ok) { HM.picked = true; enterWork(); }
  },
};
function homeMenu(open) {
  const m = $('#hAcctMenu'); if (m.hidden === !open) return;
  m.hidden = !open; $('#hAcctBtn').setAttribute('aria-expanded', open);
}

// ---------- Skill 详情：下载、安装口令、使用口令 ----------
// Skill 在学员自己的 AI 助手里运行，网站看不到它在那边用了几次；这里记的是网站上能看到的三样：打开详情、下载、复制口令（tally 报给管理后台的“使用统计”）。
const skm = $('#skm');
let skCur = null, skFrom = null;
const skInstall = s => `请帮我安装一个 Skill。我已经把「${s.file}」下载到电脑的“下载”文件夹里。请把它解压，把里面的「${s.folder}」文件夹整个放进你的 skills 目录（Codex 一般是 ~/.codex/skills/，Claude Code 一般是 ~/.claude/skills/），然后读一下里面的 SKILL.md，告诉我装好了没有、应该怎么用。`;
const skLi = list => (list || []).map(x => `<li>${hEsc(x)}</li>`).join('');
function skillOpen(id, from) {
  const s = skById(id); if (!s) return;
  skCur = s; skFrom = from || null;
  const art = $('#skmArt');
  art.className = 'fart sk-' + skCover(s); art.innerHTML = skArt(s);
  $('#skmG').textContent = SK_GROUP[s.group] || 'Skill';
  $('#skmT').textContent = s.name; $('#skmS').textContent = s.tagline;
  $('#skmTags').innerHTML = skTags(s);
  $('#skmIntro').textContent = s.intro;
  $('#skmOut').innerHTML = skLi(s.outputs); $('#skmNeed').innerHTML = skLi(s.needs);
  $('#skmFile').textContent = s.file;
  $('#skmInstall').textContent = skInstall(s); $('#skmUse').textContent = s.use;
  $('#skmHint').textContent = s.hint || ''; $('#skmHint').hidden = !s.hint;
  $('#skmEx').innerHTML = (s.examples || []).map((x, k) => `<button data-skex="${k}">${hEsc(x)}</button>`).join('');
  const cases = HAS_ASSETS ? s.cases : [];
  $('#skmCases').hidden = !cases.length;
  $('#skmCaseRow').innerHTML = cases.map((c, i) => `<button class="case-thumb" data-case="${i}"><img src="${SK_DIR}${hEsc(c.image)}" alt=""><span>${hEsc(c.title || '查看案例')} ›</span></button>`).join('');
  $('#skmRun').hidden = !SK_RUN[s.id]?.label;
  $('#skmRun').textContent = SK_RUN[s.id]?.label || '';
  $('#skmDl').hidden = $('#skmSteps').hidden = !HAS_ASSETS;
  $('#skmDl').className = SK_RUN[s.id]?.label ? 'skm-b' : 'hbtn pri sm';
  $('#skmSteps').previousElementSibling.style.gridColumn = HAS_ASSETS ? '' : '1 / -1';
  skm.hidden = false; skm.scrollTop = 0;
  hPage.inert = true; $('#hdock').inert = true;   // 弹窗开着时，后面的首页不接收点击和键盘
  skm.querySelector('.skm-sheet').focus({ preventScroll: true });
  tally('skill', 'view', s.id);
}
function skillClose() {
  if (skm.hidden) return;
  skm.hidden = true; hPage.inert = false; $('#hdock').inert = false;
  if (skFrom && skFrom.isConnected && HM.scene === 'home') skFrom.focus({ preventScroll: true });
  skCur = skFrom = null;
}
$('#skmArt').addEventListener('error', e => { if (e.target.tagName === 'IMG') e.target.remove(); }, true);
// 复制：本站目前还是 http，浏览器只在 https 下才给新的剪贴板接口，所以用老办法（选中一个看不见的文本框再执行复制）兜底
async function hCopy(text) {
  try { if (isSecureContext && navigator.clipboard) { await navigator.clipboard.writeText(text); return true; } } catch (e) { console.warn('剪贴板接口不可用，改用老办法复制', e); }
  const ta = document.createElement('textarea'), back = document.activeElement;
  ta.value = text; ta.readOnly = true; ta.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0';
  (back?.closest('dialog[open]') || document.querySelector('dialog[open]') || (skm.hidden ? document.body : skm)).appendChild(ta); ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (e) { console.warn('复制失败', e); }
  ta.remove(); if (back && back.focus) back.focus({ preventScroll: true });
  return ok;
}
async function skillCopy(text, btn, what) {
  const s = skCur;
  if (!(await hCopy(text))) { status('复制没成功，请用鼠标选中这段文字再复制', true); return; }
  tally('skill', 'copy', s.id);
  status(`已复制${what}，发给你的 AI 助手就行`);
  if (btn.dataset.skex !== undefined) return;   // 例句按钮上写的就是例句本身，不改字
  btn.dataset.t ??= btn.textContent;
  btn.textContent = '已复制 ✓'; btn.classList.add('done');
  clearTimeout(btn.tm); btn.tm = setTimeout(() => { btn.textContent = btn.dataset.t; btn.classList.remove('done'); }, 1800);
}
// 下载：先把压缩包取回来、确认真的是压缩包，再交给浏览器保存。这样登录过期时能说清楚原因（不然会存下一个打不开的文件），统计也只记真正下载成功的。
async function skillDownload(s, btn) {
  if (btn.disabled) return;
  const lab = btn.querySelector('span'), old = lab.textContent;
  btn.disabled = true; lab.textContent = '正在下载…';
  try {
    const r = await fetch(`${SK_DIR}files/${encodeURIComponent(s.file)}`, { cache: 'no-cache' });
    if (!r.ok) throw new Error(`下载没成功（${r.status}），请刷新页面再试`);
    const buf = await r.arrayBuffer(), head = new Uint8Array(buf.slice(0, 2));
    // 登录过期时服务器会把请求转到登录页，拿回来的就不是压缩包了（压缩包开头两个字节是 PK）
    if (head[0] !== 0x50 || head[1] !== 0x4b) throw new Error('没有取到压缩包，可能是登录过期了，请刷新页面重新登录');
    const url = URL.createObjectURL(new Blob([buf], { type: 'application/zip' })), a = document.createElement('a');
    a.href = url; a.download = s.file; a.hidden = true;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    tally('skill', 'download', s.id);
    status(`已下载 ${s.file}，在浏览器的“下载”里能找到`);
  } catch (e) { console.error(e); status(e.message || String(e), true); }
  finally { btn.disabled = false; lab.textContent = old; }
}
function skillClick(t) {
  if (t === skm || t.closest('#skmX')) return skillClose();   // 点弹窗外面的暗处或右上角的叉：关闭
  if (!skCur) return;
  let b;
  if ((b = t.closest('[data-case]'))) return showCase(skCur.cases[+b.dataset.case]);
  if (t.closest('#skmRun')) {
    const tool = SK_RUN[skCur.id];
    if (!tool) return;
    skillClose();
    return runStudio(tool.kind);
  }
  if ((b = t.closest('#skmDl'))) return skillDownload(skCur, b);
  if ((b = t.closest('[data-skcopy]'))) return b.dataset.skcopy === 'install' ? skillCopy(skInstall(skCur), b, '安装口令') : skillCopy(skCur.use, b, '使用口令');
  if ((b = t.closest('[data-skex]'))) return skillCopy(skCur.examples[+b.dataset.skex], b, '这句话');
}
hEl.addEventListener('click', async e => {
  const t = e.target;
  if (t.closest('#hAcctBtn')) { homeMenu($('#hAcctMenu').hidden); return; }
  if (!t.closest('#hAcctMenu')) homeMenu(false);
  if (t.closest('.harrow')) return;
  if (t.closest('#skm')) return skillClick(t);
  let b;
  if ((b = t.closest('[data-skill]'))) return skillOpen(b.dataset.skill, b);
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
  if ((b = t.closest('[data-act]')) && HACT[b.dataset.act]) return HACT[b.dataset.act](b);
  if (t.closest('#dockGo')) return $('#dockGo').dataset.go === 'upload' ? HACT.upload() : enterWork();
  if (t.closest('#dockPhoto')) return HACT.upload();
  if (t.closest('#dockItem')) return homeJump(isHeadMode() ? 'heads' : 'clothes');
});
// 工作台里回首页的入口：左上角的名字，以及“去首页挑示例”的链接（data-home-jump：要滚到的那一排；lib 表示按当前模式选衣服或模特头）
document.querySelectorAll('.app [data-home-jump]').forEach(b => {
  if (b.dataset.homeJump && !HAS_ASSETS) { b.hidden = true; return; }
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
