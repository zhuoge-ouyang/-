// 服装还原。图 1 固定为试衣底图，其余图片保留 productParts 的实际顺序。
function fidelityDraft(it) {
  return {
    name: it?.name || '', shape: '', texture: '', accessories: '',
    fit: it ? it.items.some(p => p.role === 'fit') : false,
    detail: it ? it.items.some(p => p.role === 'detail') : true,
    shoes: it?.items.some(p => p.role === 'fit') ? 'fit' : 'original',
    parts: it ? it.items.map(p => p.sku?.part || '') : []
  };
}

function fidelityText(it, draft) {
  const labels = { white: '白底图', detail: '细节图', fit: '试穿图' };
  const items = it ? it.items : [
    { role: 'white' }, ...(draft.detail ? [{ role: 'detail' }] : []), ...(draft.fit ? [{ role: 'fit' }] : [])
  ];
  const images = items.map((p, j) => ({
    role: p.role, n: '图' + (j + 2), part: draft.parts[j] || ''
  }));
  const mapping = ['图1 模特底图', ...images.map(p => `${p.n} ${p.part}${labels[p.role]}`)].join('  ·  ');
  const by = (group, role) => group.filter(p => p.role === role).map(p => p.n).join('、');
  const fit = by(images, 'fit'), checks = [], gaps = [];
  const body = [
    '以图1为底图，仅替换可见服装。固定人物身份、体态、表情、姿势、景别、裁切、光线与背景，保留手指、发丝和衣物的遮挡关系。'
  ];
  const name = draft.name.trim();
  if (name) body.push('本款为' + name + '。');
  const parts = [...new Set(images.map(p => p.part))];
  for (const part of parts) {
    const group = images.filter(p => p.part === part);
    const main = by(group, 'white'), texture = by(group, 'detail'), wear = by(group, 'fit');
    const desc = [];
    if (main) desc.push(`按${main}保留颜色、廓形、衣长、接缝及开合位置。印花、字样和装饰的大小与排列以整件衣物为准。`);
    else gaps.push(`${part}缺白底图，轮廓与图案比例待核对。`);
    if (texture) desc.push(`${texture}只补充织纹、光泽、绣线和扣具质感，局部特写不改变图案比例。`);
    else gaps.push(`${part}缺细节图，按现有图片可见的纹理处理。`);
    if (wear) desc.push(`参考${wear}的松量、袖口、腰线和下摆落点，按图1的动作重建受力与垂坠，不带入试穿者身形、动作和环境。`);
    else {
      desc.push('按可见比例推定穿着松量，顺着图1的体态形成自然褶皱。');
      gaps.push(`${part}缺试穿图，实际长度和松量待确认。`);
    }
    body.push((part ? part + '　' : '') + desc.join(''));
  }
  if (parts.includes('上装') && parts.includes('下装')) body.push('上衣和下装分别取材，保留上衣下摆与腰头的叠压关系，纹理不可混用。');
  const shape = draft.shape.trim(), texture = draft.texture.trim();
  if (shape) body.push('版型与结构　' + shape);
  if (texture) body.push('面料与工艺　' + texture);
  const policy = {
    original: '保留图1可见的鞋与配饰。',
    fit: `鞋与配饰沿用${fit}中实际可见的搭配，保持佩戴位置和比例。`,
    style: '按本款颜色、轮廓与使用场合另搭一双鞋和一至两件低调配饰，避免遮挡服装。'
  };
  if (draft.shoes === 'fit' && !fit) throw new Error('暂时没有试穿图，请调整鞋饰来源。');
  body.push(policy[draft.shoes] + draft.accessories.trim() + '仅处理画面可见部分，未拍到脚时不补鞋，不扩大画幅。');
  body.push('保持原图的色温、曝光与清晰度。只重建衣物及必要的接触阴影，不添加文字、边框或水印。');
  checks.push(shape || (parts.includes('上装') && parts.includes('下装') ? '腰头与衣摆的覆盖关系是否正确？' : '接缝位置、轮廓与衣摆落点是否一致？'));
  checks.push(texture || '纹样的方向、大小和手部遮挡是否自然？');
  if (it?.sku?.missing?.length) gaps.push('商品清单中有缺项，请对照原清单复核。');
  const review = '① ' + checks[0] + '\n② ' + checks[1] + '\n' +
    (gaps.length ? '资料缺口　' + gaps.join('') : '三类图已备齐，仍需核实同款同色与隐藏结构。');
  return { mapping, body: mapping + '\n\n' + body.join('\n\n'), review };
}

const openFidelity = (() => {
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'btnFidelity';
  button.className = 'btn sm';
  button.textContent = '精准还原';
  $('#btnTpl').parentElement.classList.add('fd-tools');
  $('#btnTpl').after(button);
  const sync = () => { button.hidden = isHeadMode(); };
  new MutationObserver(sync).observe($('#step4Lead'), { attributes: true, attributeFilter: ['hidden'] });
  sync();

  const dialog = document.createElement('dialog');
  dialog.id = 'fidelity';
  dialog.setAttribute('aria-labelledby', 'fdTitle');
  dialog.innerHTML = `
    <div class="fd-head">
      <div><h2 id="fdTitle">服装还原</h2><p>按图号整理提示词，保留底图人物和构图。仅在本机写词。</p></div>
      <button class="btn link" id="fdSource">查看原模板</button>
      <button class="btn" id="fdClose" aria-label="关闭服装还原">×</button>
    </div>
    <div class="fd-content">
      <div class="fd-main" id="fdMain">
        <div class="fd-form">
          <label>选择款式<select id="fdLook"></select></label>
          <div id="fdManual">
            <select id="fdVersion" aria-label="试穿图版本">
              <option value="A">A　无试穿图</option><option value="B">B　有试穿图</option>
            </select>
            <label><input type="checkbox" id="fdDetail" checked>有细节图</label>
          </div>
          <p class="fd-hint" id="fdHint"></p>
          <div id="fdImages"></div>
          <label id="fdNameField">款号与名称<input id="fdName" class="tx" placeholder="例如 LOOK 03 · 贴花吊带裙"></label>
          <label>版型与结构<input id="fdShape" class="tx" placeholder="例如 低腰接缝、细肩带"></label>
          <label>面料与工艺<input id="fdTexture" class="tx" placeholder="例如 左上方的立体花瓣"></label>
          <label>鞋与配饰<select id="fdShoes">
            <option value="original">沿用底图</option><option value="fit">沿用试穿图</option><option value="style">另搭鞋饰</option>
          </select></label>
          <input class="tx" aria-label="鞋饰补充" id="fdAccessories" placeholder="可选，补充鞋饰款式或颜色">
        </div>
        <div class="fd-preview">
          <div><b>换装提示词</b><span id="fdBadge"></span></div>
          <textarea readonly id="fdText" aria-label="换装提示词正文"></textarea>
          <details open><summary>出图后核对 · 不写入生图提示词</summary><p id="fdReview"></p></details>
        </div>
      </div>
      <textarea id="fdOriginal" aria-label="服装还原原模板" readonly hidden></textarea>
    </div>
    <div class="fd-foot">
      <span id="fdMessage" role="status"></span>
      <div class="fd-actions">
        <button class="btn" id="fdAll" hidden></button>
        <button class="btn" id="fdSave">导出 TXT</button>
        <button class="btn" id="fdCopy">复制正文</button>
        <button class="btn pri" id="fdApply">应用到第 4 步</button>
      </div>
    </div>`;
  document.body.appendChild(dialog);
  const el = id => dialog.querySelector('#fd' + id);
  const fields = { Name: 'name', Shape: 'shape', Texture: 'texture', Accessories: 'accessories', Shoes: 'shoes' };
  const drafts = new WeakMap(), assigned = new WeakMap();
  const manual = fidelityDraft(null);
  const draftFor = it => {
    if (!it) return manual;
    if (!drafts.has(it)) drafts.set(it, fidelityDraft(it));
    const d = drafts.get(it);
    d.name = it.name;
    const fit = it.items.some(p => p.role === 'fit');
    if (fit !== d.fit && d.shoes !== 'style') d.shoes = fit ? 'fit' : 'original';
    d.fit = fit;
    d.parts = it.items.map(p => assigned.get(p) ?? p.sku?.part ?? '');
    return d;
  };
  let selected, list, draft, source, overwrite, pending;
  function message(text, error = false) {
    el('Message').textContent = text;
    el('Message').classList.toggle('fd-error', error);
  }
  function canApply() {
    return selected && selected === cur() && !isHeadMode() && S.step === 4 &&
      document.documentElement.dataset.scene === 'work' && !running && !B.running && !$('#btnInfer').disabled;
  }
  function refreshFooter() {
    overwrite = null;
    el('Apply').textContent = '应用到第 4 步';
    el('Apply').hidden = source || !canApply();
    el('Copy').textContent = source ? '复制模板' : '复制正文';
    el('Copy').classList.toggle('pri', el('Apply').hidden);
    el('All').hidden = source || !selected || list.length < 2;
    el('All').textContent = `导出全部 ${list.length} 款`;
    message(source ? '原模板含填写说明与示例。' : '复制只含正文，TXT 另附核对项。');
  }
  function update() {
    const text = fidelityText(selected, draft);
    el('Text').value = text.body;
    el('Review').textContent = text.review;
    el('Badge').textContent = draft.fit ? 'B · 有试穿图' : 'A · 无试穿图';
    el('Shoes').querySelector('[value="fit"]').disabled = !draft.fit;
    el('Hint').textContent = selected ? '图1 留给模特底图。下方可标记各图对应的单品。' : '预设图序　' + text.mapping;
    refreshFooter();
  }
  function viewSource(on) {
    source = on;
    el('Source').textContent = on ? '返回写词' : '查看原模板';
    el('Main').hidden = on;
    el('Original').hidden = !on;
    if (on) { el('Original').value = FIDELITY_TEMPLATE; el('Original').scrollTop = 0; }
    refreshFooter();
  }
  function showItem(it) {
    selected = it;
    draft = draftFor(it);
    el('Look').value = it ? it.id : '';
    el('Manual').hidden = el('NameField').hidden = !!it;
    el('Version').value = draft.fit ? 'B' : 'A';
    el('Detail').checked = draft.detail;
    el('Images').hidden = !it;
    el('Images').replaceChildren();
    for (const [i, p] of (it?.items || []).entries()) {
      const row = document.createElement('div'), img = document.createElement('img');
      img.src = p.url; img.alt = '';
      const label = document.createElement('span');
      label.textContent = '图' + (i + 2) + ' ' + ({white:'白底', detail:'细节', fit:'试穿'})[p.role];
      const part = document.createElement('select');
      part.setAttribute('aria-label', label.textContent + '的单品');
      const choices = new Set(['', '上装', '下装', '连衣裙', p.sku?.part || '']);
      for (const name of choices) part.add(new Option(name || '整款', name));
      part.value = draft.parts[i];
      part.onchange = () => { assigned.set(p, part.value); draft.parts[i] = part.value; update(); };
      row.append(img, label, part); el('Images').append(row);
    }
    for (const [id, key] of Object.entries(fields)) el(id).value = draft[key];
    update();
  }
  for (const [id, key] of Object.entries(fields)) el(id).oninput = () => { draft[key] = el(id).value; update(); };
  el('Look').onchange = () => showItem(list.find(it => it.id === el('Look').value) || null);
  el('Version').onchange = () => {
    draft.fit = el('Version').value === 'B';
    if (draft.shoes !== 'style') draft.shoes = el('Shoes').value = draft.fit ? 'fit' : 'original';
    update();
  };
  el('Detail').onchange = () => { draft.detail = el('Detail').checked; update(); };
  el('Source').onclick = async () => {
    if (source) { viewSource(false); return; }
    const request = pending = {};
    el('Source').disabled = true;
    message('正在读取模板…');
    try {
      const text = FIDELITY_TEMPLATE || await readStudioTemplate('fidelity');
      if (request !== pending) return;
      if (!text?.trim()) throw new Error('模板为空');
      FIDELITY_TEMPLATE = text;
      viewSource(true);
    } catch (err) {
      if (request === pending) message('原模板读取失败，' + err.message, true);
    } finally {
      if (request === pending) el('Source').disabled = false;
    }
  };
  el('Copy').onclick = async () => {
    const area = source ? el('Original') : el('Text');
    if (await hCopy(area.value)) message(source ? '已复制原模板' : '已复制正文，不含核对项');
    else { area.select(); message('复制未成功，请手动复制选中的内容。', true); }
  };
  async function exportLines(all) {
    const entries = all ? list : [selected];
    const text = source ? FIDELITY_TEMPLATE : entries.map(it => {
      const d = draftFor(it), result = fidelityText(it, d);
      return [d.name.trim(), result.body, '出图后核对（不粘入生图工具）\n' + result.review].filter(Boolean).join('\n\n');
    }).join('\n\n────────────────────\n\n');
    const name = source ? '服装还原模板' : all ? '服装还原_' + list.length + '款' : '服装还原_' + baseName(draft.name || '本款').slice(0, 80);
    try {
      const ok = await download(new Blob([text], { type: 'text/plain;charset=utf-8' }), name + '.txt');
      message(ok ? '已导出 ' + name + '.txt' : '文件没有保存。', !ok);
    } catch (err) { message('导出失败，' + err.message, true); }
  }
  el('Save').onclick = () => exportLines(false);
  el('All').onclick = () => exportLines(true);
  el('Apply').onclick = () => {
    if (!canApply()) { message('当前款式或生成状态已变化，请重新打开。', true); return; }
    const prompt = $('#prompt');
    if (prompt.value.trim() && prompt.value !== el('Text').value && prompt.value !== overwrite) {
      overwrite = prompt.value;
      el('Apply').textContent = '确认替换正文';
      message('已有提示词。再次点击将替换原内容。', true);
      return;
    }
    prompt.value = el('Text').value;
    prompt.dispatchEvent(new Event('input', { bubbles: true }));
    dialog.close();
    status('已应用精准还原，可在提示词框继续编辑。');
  };
  el('Close').onclick = () => dialog.close();
  dialog.addEventListener('keydown', e => e.stopPropagation());
  dialog.addEventListener('close', () => {
    pending = null; el('Source').disabled = false;
    selected = draft = list = null;
    el('Images').replaceChildren();
  });
  function open() {
    if (dialog.open) return;
    list = S.lib.filter(it => it.items.length);
    const it = list.find(item => item.id === S.libSel);
    el('Look').replaceChildren(...list.map(item => new Option(item.name, item.id)), new Option('自行填写 · 预设图序', ''));
    showItem(it || null);
    viewSource(false);
    dialog.showModal();
    dialog.querySelector('.fd-content').scrollTop = 0;
  }
  button.onclick = open;
  return open;
})();
