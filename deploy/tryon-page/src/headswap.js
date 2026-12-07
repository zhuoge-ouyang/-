// ================= 换头模式、模特头库、大头特写预处理与两步角度校准（src/headswap.js） =================

const HEAD_PARTS = [
  ['脸部', ['Face', 'Sunglasses']],
  ['头发', ['Hair']],
  ['帽子', ['Hat']],
  ['围巾', ['Scarf']],
  ['上衣', ['Upper-clothes']],
  ['连衣裙', ['Dress']],
];

const HEAD_ROLE = { front: '正脸图', side: '侧脸/角度图', style: '造型/发型图' };
const HEAD_ROLE_SHORT = { front: '正脸', side: '侧脸', style: '造型' };
const HEAD_ROLE_DESC = {
  front: '目标模特正脸参考图（五官、脸型、肤质、气质的主要身份依据）',
  side: '目标模特侧脸或不同角度参考图（补充鼻梁、下颌线、轮廓与发型的立体依据）',
  style: '目标模特造型或发型参考图（补充发型走向、发色与整体氛围，不取其身体与背景）',
};
const HEAD_ROLE_ORDER = ['front', 'side', 'style'];

const HS = {
  scope: 'full',       // 'full' 换整个头（脸+发型） | 'face' 仅换脸（保留原发型）
  autoCropRef: true,   // 全身/半身参考图自动裁出大头特写
  twoStep: false,      // 可选：先校准角度生成同角度新头，确认后再无缝上身
  calibs: [],          // [{ blob, url }]
  calibSel: -1,
  calibKey: '',
  refCropCache: new WeakMap(), // blob -> { canvas, url, cropped }
};

function isHeadMode() { return S.workMode === 'head'; }
function curPartsList() { return isHeadMode() ? HEAD_PARTS : PARTS; }
function curRoleMap() { return isHeadMode() ? HEAD_ROLE : ROLE; }
function curRoleShortMap() { return isHeadMode() ? HEAD_ROLE_SHORT : { white: '白底', detail: '细节', fit: 'fitting' }; }
function curRoleDescMap() { return isHeadMode() ? HEAD_ROLE_DESC : ROLE_DESC; }
function curRoleOrder() { return isHeadMode() ? HEAD_ROLE_ORDER : ROLE_ORDER; }

function roleFromNameMode(n) {
  const s = n.toLowerCase();
  if (isHeadMode()) {
    if (/正脸|正面|大头|证件|特写|front|face|portrait/.test(s)) return 'front';
    if (/侧脸|侧面|半侧|角度|side|profile|angle/.test(s)) return 'side';
    if (/造型|发型|风格|hair|style|look/.test(s)) return 'style';
    return null;
  }
  return roleFromName(n);
}

function headDefaultParts() {
  return HS.scope === 'face'
    ? ['Face', 'Sunglasses']
    : ['Face', 'Sunglasses', 'Hair', 'Hat'];
}

// 换头模式黄金头肩裁切框：向上留发型空间，左右包住双肩光线，向下带出脖子与领口
function calcHeadRect(b) {
  if (!b) return null;
  const bw = b.x1 - b.x0, bh = b.y1 - b.y0;
  const padPct = +$('#rPad').value / 100;
  const padTop = Math.round(bh * Math.max(0.20, padPct));
  const padSide = Math.round(bw * Math.max(0.32, padPct + 0.12));
  const padBot = Math.round(bh * 0.55);

  const bx0 = b.x0 - padSide, by0 = b.y0 - padTop;
  const bx1 = b.x1 + padSide, by1 = b.y1 + padBot;
  let w = bx1 - bx0, h = by1 - by0;
  const cx = (bx0 + bx1) / 2, cy = (by0 + by1) / 2;
  const r = +$('#selRatio').value;
  if (r) { if (w / h < r) w = h * r; else h = w / r; }
  w = Math.round(w); h = Math.round(h);
  let x = Math.round(cx - w / 2), y = Math.round(cy - h / 2);
  x = w <= S.W ? Math.min(Math.max(0, x), S.W - w) : Math.round((S.W - w) / 2);
  y = h <= S.H ? Math.min(Math.max(0, y), S.H - h) : Math.round((S.H - h) / 2);
  return { x, y, w, h };
}

// 校准头有效键：底图、框、目标模特、换头范围任一变化，自动清空旧校准头防止错用
function headCalibKey() {
  return `${photoId()}|${curId() || ''}|${HS.scope}|${S.rect ? [S.rect.x, S.rect.y, S.rect.w, S.rect.h].join(',') : ''}|${S.prods.length}`;
}

function clearCalibs() {
  HS.calibs.forEach(c => { try { URL.revokeObjectURL(c.url); } catch {} });
  HS.calibs = [];
  HS.calibSel = -1;
  HS.calibKey = '';
  renderCalibBox();
}

function activeCalib() {
  if (!isHeadMode() || !HS.twoStep) return null;
  if (HS.calibKey !== headCalibKey()) return null;
  if (HS.calibSel < 0 || !HS.calibs[HS.calibSel]) return null;
  return HS.calibs[HS.calibSel];
}

// 免费用本地 SegFormer 自动从全身/半身参考图提取头肩大头特写（如果本来就是大头照或识别失败则原样使用）
async function extractHeadRef(blob) {
  if (!HS.autoCropRef || hosted) return { src: blob, cropped: false };
  if (HS.refCropCache.has(blob)) return HS.refCropCache.get(blob);
  try {
    if (!segmenter) await loadModel();
    if (!segmenter) return { src: blob, cropped: false };
    const orig = await blobToCanvas(blob);
    const W = orig.width, H = orig.height;
    const sc = Math.min(1, 1024 / Math.max(W, H));
    const tmp = mk(Math.round(W * sc), Math.round(H * sc));
    tmp.getContext('2d').drawImage(orig, 0, 0, tmp.width, tmp.height);
    const url = URL.createObjectURL(await toBlob(tmp, 'image/png'));
    let out;
    try { out = await segmenter(url); } finally { URL.revokeObjectURL(url); }
    const want = new Set(['Face', 'Hair', 'Hat', 'Sunglasses']);
    let hasFace = false;
    let x0 = tmp.width, y0 = tmp.height, x1 = -1, y1 = -1;
    for (const p of out) {
      if (!want.has(p.label)) continue;
      const m = p.mask, mw = m.width, mh = m.height, ch = m.channels || 1, data = m.data;
      for (let j = 0; j < mh; j++) {
        for (let i = 0; i < mw; i++) {
          if (data[(j * mw + i) * ch] > 127) {
            if (p.label === 'Face') hasFace = true;
            const px = i * tmp.width / mw, py = j * tmp.height / mh;
            if (px < x0) x0 = px; if (px > x1) x1 = px;
            if (py < y0) y0 = py; if (py > y1) y1 = py;
          }
        }
      }
    }
    if (!hasFace || x1 <= x0 || y1 <= y0) {
      const res = { src: blob, cropped: false };
      HS.refCropCache.set(blob, res);
      return res;
    }
    const bx0 = x0 / sc, by0 = y0 / sc, bx1 = x1 / sc, by1 = y1 / sc;
    const bw = bx1 - bx0, bh = by1 - by0;
    const areaRatio = (bw * bh) / Math.max(1, W * H);
    // 头部面积占比已经 >= 42% 说明原本就是特写，直接发原图
    if (areaRatio >= 0.42) {
      const res = { src: blob, cropped: false };
      HS.refCropCache.set(blob, res);
      return res;
    }
    const cx0 = Math.max(0, Math.floor(bx0 - bw * 0.42));
    const cy0 = Math.max(0, Math.floor(by0 - bh * 0.25));
    const cx1 = Math.min(W, Math.ceil(bx1 + bw * 0.42));
    const cy1 = Math.min(H, Math.ceil(by1 + bh * 0.50));
    const cw = Math.max(64, cx1 - cx0), ch = Math.max(64, cy1 - cy0);
    const cropC = mk(cw, ch);
    cropC.getContext('2d').drawImage(orig, cx0, cy0, cw, ch, 0, 0, cw, ch);
    const thumb = mk(240, Math.round(240 * ch / cw));
    thumb.getContext('2d').drawImage(cropC, 0, 0, thumb.width, thumb.height);
    const res = { src: cropC, url: thumb.toDataURL('image/jpeg', 0.85), cropped: true };
    HS.refCropCache.set(blob, res);
    return res;
  } catch (e) {
    console.warn('自动提取参考大头特写失败，改用原参考图', e);
    return { src: blob, cropped: false };
  }
}

// 换头通用提示词模板（支持直换与带校准头第 2 步融合）
function headAutoPrompt(it = cur(), withCalib = !!activeCalib()) {
  const items = it ? it.items : [];
  if (!items.length) return '';
  const name = ((it && it.name) || '').trim() || '目标模特';
  const faceOnly = HS.scope === 'face';
  const lines = [];
  if (withCalib) {
    const rawRefs = items.map((_, i) => `图${i + 3}`).join('、');
    lines.push(
      `以图1人物照片为唯一底图，将图1人物的${faceOnly ? '面部五官与脸型' : '完整头部（面部与发型）'}无缝替换为图2中已校准好角度的${name}` + (rawRefs ? `，并参照${rawRefs}保持五官细节与肤质真实还原` : '') + '。严格保持图1的原始构图、身体姿势、衣领以下全部服装、配饰、背景、整体色调和曝光完全不变。',
      '',
      '参考图分工：',
      '',
      '图1决定唯一底图构图、人物身体、肩颈线条、衣领与全部服装、姿势、背景、光源方向、曝光和画质颗粒。',
      '',
      `图2提供已经与图1对齐角度、比例与光影的新模特${faceOnly ? '面部' : '头部'}结构与神态，作为本次换头的直接对齐基准。`,
      ''
    );
    if (rawRefs) lines.push(`${rawRefs}仅补充目标模特的真实五官特征、肤质与细节质感，不得采用其中的背景、衣着、姿势或棚拍光线。`, '');
  } else {
    const allRefs = items.map((_, i) => `图${i + 2}`).join('、');
    lines.push(
      `以图1人物照片为唯一底图，将图1人物的${faceOnly ? '面部五官与脸型' : '完整头部（面部与发型）'}无缝替换为${allRefs}中的${name}。严格保持图1原始构图、镜头视角、头身比例、头部朝向角度、身体姿势、全部服装、背景、整体色调和曝光不变。`,
      '',
      '参考图分工：',
      '',
      '图1决定画面构图、头部位置与大小比例、头部朝向与仰俯角、颈部连接、衣领及以下全部服装、背景、光源方向和画面质感。',
      '',
      `${allRefs}仅提供目标模特的五官特征、脸型骨相、神态肤质${faceOnly ? '' : '与发型发色'}；不得将${allRefs}的头部朝向强行套入图1，也不得带入其背景、服装或棚拍打光。`,
      ''
    );
  }
  lines.push(
    '头部替换与姿态贴合：',
    '',
    faceOnly
      ? '完整保留图1原有的发型轮廓、发色、发际线与飘落发丝，仅替换面部五官与脸型，确保五官透视严格服从图1原本的转头角度、仰俯角与视线方向。'
      : '将图1人物头部替换为目标模特的面部与发型，头位、头身比例、转头角度、仰俯角和视线方向严格贴合图1原人物，颈部粗细与下颌线自然衔接到图1原有的脖子与肩颈。发丝在肩部与衣领处自然过渡，不生硬抠图。',
    '',
    '光照、肤色与画质融合：',
    '',
    '以图1原始环境光为唯一依据，重新计算面部受光面、鼻影、下颌投影、颈部阴影及头发在衣领和皮肤上的自然接触阴影。面部肤色自然衔接图1脖子与露肤区域的色温明暗，不出现脸白脖子黑或独立补光。匹配图1的景深、清晰度、噪点与胶片颗粒，不让脸部比身体异常锐利或磨皮过度。',
    '',
    '严禁改动的区域：',
    '',
    '衣领以下所有服装款式、面料纹理、颜色、褶皱、图案、纽扣、配饰、双肩、手臂及全部背景保持原样不动。',
    '',
    '输出图1的完整画面，保持原始长宽比、人物大小和画面位置，满版无边框，不裁切、不扩图，不添加文字、水印或白条。'
  );
  return lines.join('\n');
}

// 换头视觉分析提示词指令（供 Gemini 3.8 Flash 倒推）
const HEAD_INFER_SAMPLE = `以图1人物照片为唯一底图，将图1人物的完整头部无缝替换为图2中的亚裔女模特。严格保持图1原始构图、头部朝向、头身比例、颈部以下全部服装、背景、整体色调和曝光不变。

参考图分工：

图1决定唯一底图构图、人物头部位置与大小比例、微向右偏约25度并轻微低头的朝向、肩颈与衣领结构、服装纹理、背景、自然窗光方向和胶片颗粒质感。

图2仅提供目标模特的鹅蛋脸型、柔和眉眼、自然唇形、清透淡妆及黑棕色微卷中长发特征，不采用图2的正面角度、棚拍背景或均匀补光。

头部替换与姿态贴合：

按图1原本向右偏转的半侧面透视重绘目标模特五官，视线自然落在原方向，保持原头身比与下颌高度不变，不把侧头强行转成正脸。黑棕色微卷中长发自然垂落于肩侧，与图1米白色针织领口衔接自然，发际线与耳侧边缘柔和真实。

光照、肤色与画质融合：

严格服从图1左侧来的柔和自然光，面部右侧保留对应暗部过渡，在下颌下方、颈窝与衣领边缘形成自然接触阴影。面部肤色与图1颈部及锁骨肤色一致，保留自然肌肤纹理不假面磨皮，清晰度与轻微颗粒感与图1身体完全匹配。

严禁改动的区域：

米白色针织开衫领口、面料纹理、纽扣、双肩线条、手臂与室内浅灰背景像素级保持不变。

输出图1的完整画面，保持原始长宽比、人物大小和画面位置，满版无边框，不裁切、不扩图，不添加文字、水印或白条。`;

function headInferInstruction(it = cur(), withCalib = !!activeCalib()) {
  const name = ((it && it.name) || '').trim();
  const faceOnly = HS.scope === 'face';
  const roleDesc = withCalib
    ? [`图2 = 已校准角度的新模特头部主参考`, ...(it ? it.items : []).map((p, i) => `图${i + 3} = 目标模特原始${HEAD_ROLE[p.role] || '参考图'}`)].join('；')
    : (it ? it.items : []).map((p, i) => `图${i + 2} = 目标模特${HEAD_ROLE[p.role] || '参考图'}`).join('；');
  return `你是商业人像与服装电商的 AI 换头提示词专家。请仔细观察上面的图片，为图像编辑模型 Nano Banana 写一段中文换头提示词。

图片编号：图1 = 需要换头的底图人物头肩照片；${roleDesc}。${name ? `目标模特名称：${name}。` : ''}
换头范围：${faceOnly ? '【仅换脸】必须完整保留图1原本的发型、发色、发丝走向，仅替换面部五官与脸型。' : '【换整个头】连同目标模特的面部五官、脸型与发型一起替换，自然衔接图1脖子与衣领。'}

写作要求：
1. 仔细观察图1：准确描述原人物的头部朝向（正面/向左或向右偏转约多少度/仰俯角）、视线方向、头部相对肩膀的大小比例、颈部与衣领款式颜色、光源方向与色温、画质颗粒感。
2. 仔细观察目标模特参考图：准确描述其脸型骨相、眉眼鼻唇特征、神态、妆容肤质${faceOnly ? '' : '以及发型发色发质'}，不编造图中没有的配饰。
3. 重点强调：新头必须严格服从图1的朝向角度、大小和光影（绝不把侧脸强行掰成正脸），并保证图1衣领以下服装、配饰与背景绝对不变。
4. 完全按照下面【格式样例】的段落结构和语气来写：开头总述 → 参考图分工 → 头部替换与姿态贴合 → 光照、肤色与画质融合 → 严禁改动的区域 → 输出要求。
5. 图片编号必须与上面一致，只输出提示词正文，不要前言、解释或 Markdown 符号。

【格式样例】（仅供参考结构，内容必须按本次图片重写）
${HEAD_INFER_SAMPLE}`;
}

// 两步精修第 1 步：先生成匹配底图角度、尺寸、光影的新头校准参考图
function headCalibPrompt(it = cur()) {
  const items = it ? it.items : [];
  const name = ((it && it.name) || '').trim() || '目标模特';
  const refsStr = items.map((_, i) => `图${i + 2}`).join('、');
  const faceOnly = HS.scope === 'face';
  return `这是一项「头部角度与光影校准」任务：请根据图1的头部朝向、仰俯角度、头部在画面中的位置大小比例和环境光照，把${refsStr}中的${name}重新绘制成一张角度完全对齐的头肩参考图。

参考图分工：
- 图1仅提供空间与光影模板：严格对齐图1人物的转头角度、仰俯角、头部倾斜度、视线方向、头在画面中的精确位置和尺寸比例，以及主光源方向、明暗反差与色温。
- ${refsStr}提供唯一人物身份：高度还原该模特的真实五官、脸型骨相、神态肤质${faceOnly ? '（保留图1的发型轮廓，仅对齐面部五官）' : '与发型发色质感'}。

要求：
1. 生成人物的五官身份必须与${refsStr}高度一致，不能变脸或脸盲。
2. 头部转角、大小、透视与视线必须与图1严丝合缝，方便下一步直接无缝融合到图1身体上。
3. 背景保持简洁干净（中性纯色或与图1接近的虚化环境），不裁切头顶，满版无边框，不添加文字或水印。`;
}

// 执行两步精修第 1 步：生成同角度校准头
async function runHeadCalib() {
  if (running) return;
  const cfg = apiCfg(), err = $('#genErr');
  if (hosted) { apiHint(); return; }
  if (!cfg.key) { apiHint(); $('#quickKey').focus(); err.hidden = false; err.textContent = '先在上面粘贴 API Key。'; return; }
  if (!S.crop) doCrop();
  if (!S.crop) { status('请先完成第 3 步确认头部区域', true); return; }

  running = true; err.hidden = true;
  const btn = $('#btnGo'); btn.textContent = '取消生成'; btn.classList.remove('pri');
  $('#stages').hidden = false;
  ['infer', 'gen', 'paste'].forEach(k => stage(k, ''));
  stage('infer', 'doing', '准备参考图（提取大头特写）');
  stage('gen', '', '第 1 步：生成同角度校准头');
  stage('paste', '', '等待你挑选校准头');
  $('#liveBox').hidden = false; $('#log').innerHTML = '';
  let tick = 0;
  try {
    const parts = await productParts(true, cur(), S.crop, { skipCalib: true });
    const prompt = headCalibPrompt(cur());
    $('#livePrompt').textContent = prompt;
    parts.push({ text: prompt });
    stage('infer', 'done', '参考图与角度模板已就绪');

    const n = Math.min(2, +segVal('gcount')); // 校准头最多 2 张，帮用户省钱
    const g = genRatio(), size = segVal('gsize') === '4K' ? '2K' : segVal('gsize'), t0 = Date.now();
    const st = Array.from({ length: n }, () => ({ phase: '准备', line: null }));
    const label = () => {
      const sec = Math.round((Date.now() - t0) / 1000);
      const p = (st.find(x => x.phase !== '完成') || st[0]).phase;
      stage('gen', 'doing', `生成校准头 ${n > 1 ? `${st.filter(x => x.phase === '完成').length}/${n} 张 · ` : ''}${p} · ${sec} 秒`);
    };
    stage('gen', 'doing', `第 1 步：生成 ${n} 张同角度校准头`);
    tick = setInterval(label, 1000);
    const one = i => callModel(parts, cfg, g.ratio, size, (ev, d) => {
      const s0 = st[i], tag = n > 1 ? `校准头 ${i + 1}：` : '校准头：';
      if (ev === 'start') s0.phase = '上传中', s0.line = log(`${tag}开始上传（${parts.length / 2 | 0} 张图，${mb(d.size)}，${g.ratio} · ${size}）`);
      if (ev === 'up') { s0.phase = `上传 ${Math.round(d.loaded / d.total * 100)}%`; s0.line.set(`${tag}上传中 ${mb(d.loaded)} / ${mb(d.total)}`); }
      if (ev === 'sent') { s0.phase = 'AI 校准角度中'; s0.line.set(`${tag}上传完成（${d.sec.toFixed(1)} 秒），正在按底图角度重塑新头…`); }
      if (ev === 'headers') { s0.phase = '接收图片'; log(`${tag}生成完成（${d.sec.toFixed(1)} 秒），接收中`); }
      if (ev === 'down') s0.phase = `接收 ${mb(d.loaded)}`;
      if (ev === 'done') { s0.phase = '完成'; log(`${tag}收到校准头（${mb(d.bytes)}），用时 ${d.sec.toFixed(1)} 秒`, 'ok'); }
      label();
    }).catch(e => { if (!e.cancel) log(`校准头失败：${e.message}`, 'warn'); st[i].phase = '完成'; throw e; });

    const out = await Promise.allSettled(Array.from({ length: n }, (_, i) => one(i)));
    clearInterval(tick);
    const ok = out.filter(o => o.status === 'fulfilled').map(o => o.value);
    if (!ok.length) throw out.find(o => o.status === 'rejected').reason;

    const key = headCalibKey();
    if (HS.calibKey !== key) clearCalibs();
    HS.calibKey = key;
    const startIdx = HS.calibs.length;
    ok.forEach(b => HS.calibs.push({ blob: b, url: URL.createObjectURL(b) }));
    HS.calibSel = startIdx;
    // 校准头变化后允许重新分析/更新融合提示词
    promptDirty = false; S.promptKey = '';
    stage('gen', 'done', `已生成 ${ok.length} 张同角度校准头`);
    stage('paste', 'done', '选好最像的一张，点下方按钮直接无缝上头');
    renderCalibBox();
    updateHeadStep4UI();
    status(`第 1 步完成：已生成 ${ok.length} 张同角度校准头，确认满意后点「开始无缝换头」`);
  } catch (e) {
    console.error(e); clearInterval(tick);
    $$('#stages li.doing').forEach(li => { li.className = e.cancel ? '' : 'fail'; });
    err.hidden = false; err.className = 'msg' + (e.cancel ? '' : ' warn');
    err.textContent = e.cancel ? '已取消校准。' : '校准头生成失败：' + (e.message || e);
  } finally {
    running = false; btn.disabled = false;
    updateHeadStep4UI();
    apiHint();
  }
}

function renderCalibBox() {
  const box = $('#calibBox');
  if (!box) return;
  const valid = isHeadMode() && HS.twoStep && HS.calibKey === headCalibKey() && HS.calibs.length > 0;
  box.hidden = !valid;
  if (!valid) return;
  $('#calibGrid').innerHTML = HS.calibs.map((c, i) =>
    `<button class="calib-card${i === HS.calibSel ? ' on' : ''}" data-ci="${i}" title="选择这张校准头用于第 2 步融合"><img src="${c.url}" alt="校准头 ${i + 1}"></button>`
  ).join('');
  $('#calibStatus').textContent = `已选第 ${HS.calibSel + 1} 张，点下方按钮即可无缝换上`;
}

function updateHeadStep4UI() {
  const head = isHeadMode();
  $('#headOptsCard').hidden = !head;
  $('#swHeadCalib').setAttribute('aria-checked', String(HS.twoStep));
  $('#swAutoHeadCrop').setAttribute('aria-checked', String(HS.autoCropRef));
  segSet('headscope', HS.scope);
  renderCalibBox();

  if (!running) {
    const btn = $('#btnGo');
    btn.classList.add('pri');
    if (!head) {
      btn.textContent = '开始生成';
    } else if (HS.twoStep) {
      btn.textContent = activeCalib() ? '第 2 步：用校准头无缝换头' : '第 1 步：先生成同角度校准头';
    } else {
      btn.textContent = '开始 AI 换头';
    }
  }
  $('#btnInfer').textContent = head ? '重新分析头部' : '重新分析衣服';
  genCostInfo();
}

// 切换工作模式（换衣服 <-> 换模特头）
function setWorkMode(mode) {
  if (mode === S.workMode) return;
  if (running || B.running) {
    segSet('workmode', S.workMode);
    status('正在生成中，请等这次完成或先停止再切换模式', true);
    return;
  }
  S.workMode = mode;
  segSet('workmode', mode);
  if (mode === 'head' && S.multi) {
    S.multi = false;
    $('#libMulti').classList.remove('on');
    $('#lib').classList.remove('multi');
    batchBarUI();
  }
  // 切换模式时清空上一次生成结果与缓存，避免衣服结果串到换头页
  Object.assign(S, { manual: null, rect: null, out: null, crop: null, cropURL: '', ai: null, result: null, cm: null, gens: [], genSel: -1, partsKey: null, promptKey: '' });
  promptDirty = false; $('#prompt').value = '';
  RT.showOverlay = false; RT.overlayC = null; RT.origC = null; RT.aiC = null; RT.dirty = false;
  clearCalibs();
  if (S.orig) {
    applyParts();
    if (S.step === 6 || S.step > 3) goStep(cur() && S.prods.length ? 3 : 2);
  }
  applyModeTexts();
  renderLib();
  rtRefreshUI();
  updateHeadStep4UI();
  refresh();
  status(mode === 'head' ? '已切换到「换模特头」：右侧上传目标模特图，生成后自动保护实拍衣服' : '已切换到「换衣服」：试衣后自动保护原图头部防崩脸');
}

function applyModeTexts() {
  const head = isHeadMode();
  $('#step2Nav').textContent = head ? '选模特头' : '选衣服';
  $('#step4Nav').textContent = head ? 'AI 换头' : 'AI 试穿';
  $('#libToggle').textContent = head ? '我的模特头' : '我的衣服';
  $('#libTitle').textContent = head ? '我的模特头' : '我的衣服';
  $('#libMulti').hidden = head;
  $('#libDropTitle').textContent = head ? '拖到这里 = 新建一个模特头' : '拖到这里 = 新建一件衣服';
  $('#libDropSub').textContent = head ? '同一个模特可放正脸+侧脸多张图；拖到下方已有模特上 = 加参考图' : '同一件衣服的几张图请一起拖进来；拖到下面某件衣服上 = 给它加图';

  $('#step2Title').textContent = head ? '选一个目标模特头' : '选一件衣服';
  $('#step2Lead').textContent = head ? '在右边“我的模特头”里点一位模特。还没有？把模特人像拖进右边即可。' : '在右边“我的衣服”里点一件。还没有衣服？把衣服图片或整个文件夹拖进右边。';
  $('#step2Tip').innerHTML = head
    ? '支持传单张照片或同一模特的<b>多角度照片（正脸 + 侧脸）</b>；传全身照也没关系，系统会自动提取清晰大头特写。'
    : '每件衣服最好有三张图：<b>白底图</b>（看款式）、<b>细节图</b>（看面料）、<b>fitting 图</b>（看上身效果）。只有一张白底图也能用。';

  $('#step3Title').textContent = head ? '确认要替换的头部区域' : '确认要换的区域';
  $('#step3Lead').innerHTML = head ? '照片上<b style="color:var(--blue)">蓝色</b>是要换掉的头，白色虚线框会自动向下带出脖子与领口方便自然过渡。' : '照片上<b style="color:var(--blue)">蓝色</b>的部分会被换成新衣服。';
  $('#step3PartsCap').textContent = head ? '要替换的头部部位（已自动选好）' : '要换掉的部位（已按衣服类型自动选好）';
  $('#step3Hint').innerHTML = head
    ? '换头时白色框建议包住<b>头顶到衣领</b>，AI 才能看清领口与光照；生成后第 5 步会自动把实拍衣服回擦锁死。'
    : '不准确？用照片下方的<b>画笔</b>涂上漏掉的地方，用<b>橡皮</b>擦掉多余的地方。蓝色不用很精确，大致盖住就行。';

  $('#step4Title').textContent = head ? 'AI 换头' : 'AI 试穿';
  $('#step4Lead').textContent = head ? '默认一步无缝换头并保护实拍衣服；如果参考头和底图角度差很大，可打开下方「先校准角度」分两步精修。' : '点一下按钮，AI 会自动分析衣服、生成试穿效果，并贴回你的照片。';
  $('#btnOther').textContent = head ? '换个模特头' : '换件衣服';
  $('#galCloth').setAttribute('aria-label', head ? '按素材筛选' : '按衣服筛选');
}

// 绑定换头专属控件事件
$('[data-seg=workmode]').addEventListener('change', () => setWorkMode(segVal('workmode')));
$('[data-seg=headscope]').addEventListener('change', () => {
  HS.scope = segVal('headscope');
  clearCalibs();
  promptDirty = false; S.promptKey = '';
  if (isHeadMode() && S.orig && S.seg) applyParts();
  updateHeadStep4UI();
  status(HS.scope === 'face' ? '已设为「仅换脸」：保留底图原有发型' : '已设为「换整个头」：替换面部与发型');
});
$('#swAutoHeadCrop').onclick = () => {
  HS.autoCropRef = !HS.autoCropRef;
  updateHeadStep4UI();
  updatePair();
};
$('#swHeadCalib').onclick = () => {
  HS.twoStep = !HS.twoStep;
  updateHeadStep4UI();
  status(HS.twoStep ? '已开启「先校准角度（两步精修）」：先出同角度新头确认，再无缝换上' : '已切回「一步无缝换头」（更快省一半费）');
};
$('#calibGrid').addEventListener('click', e => {
  const b = e.target.closest('[data-ci]'); if (!b) return;
  HS.calibSel = +b.dataset.ci;
  promptDirty = false; S.promptKey = '';
  renderCalibBox();
  updateHeadStep4UI();
});
$('#btnRecalib').onclick = () => { if (!running) runHeadCalib(); };
$('#btnClearCalib').onclick = () => { clearCalibs(); promptDirty = false; S.promptKey = ''; updateHeadStep4UI(); status('已清除校准头，可重新校准或关掉开关直接一步换头'); };
$('#btnCalibPreview').onclick = () => {
  const c = activeCalib(); if (!c) return;
  const list = HS.calibs.map((x, idx) => ({
    title: `${curName() || '模特头'} · 校准头 ${idx + 1}`,
    sub: '左图底图局部 · 右图校准后同角度新头',
    resURL: x.url, res: x.blob, patch: null,
    W: S.crop ? S.crop.width : S.W, H: S.crop ? S.crop.height : S.H,
    orig: async () => S.cropURL || curOrigURL(),
  }));
  showViewer(list, HS.calibSel, 'calib');
};
