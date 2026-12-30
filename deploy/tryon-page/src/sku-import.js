// 商品清单只读取用户选择的本地素材，不向来源链接发请求。
// 沿用衣柜的存储结构。sku 只记录来源与原始编号，不保存临时预览 URL。
function serializeSkuCloth(it) {
  const items = it.items.map(p => ({ blob: p.blob, role: p.role, ...(p.sku && { sku: p.sku }) }));
  return { id: it.id, name: it.name, kind: it.kind || 'auto', items, ...(it.sku && { sku: it.sku }) };
}

function openSkuImport() { skuImport.open(); }

const skuImport = (() => {
  const columns = ['LOOK', '单品', '品牌', '款号', '颜色', '图种', '商品页', '图片来源', '文件', '状态', '备注'];
  const roles = new Map([['白底图', 'white'], ['细节图', 'detail'], ['上身图', 'fit'], ['试穿图', 'fit']]);
  // UTF-8 CSV 支持 Excel 的 BOM、CRLF、字段内换行、逗号与双引号。
  function parseCSV(text) {
    const rows = [];
    let row = [], field = '', quoted = false, ended = false;
    text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    for (let i = 0; i <= text.length; i++) {
      const c = text[i] ?? '\n';
      if (quoted) {
        if (c !== '"') field += c;
        else if (text[i + 1] === '"') { field += '"'; i++; }
        else { quoted = false; ended = true; }
      } else if (c === ',' || c === '\n') {
        row.push(field.trim()); field = ''; ended = false;
        if (c === '\n') {
          if (row.some(Boolean)) rows.push(row);
          row = [];
        }
      } else if (c === '"' && !field && !ended) quoted = true;
      else if (c === '"' || ended) throw new Error('清单第 ' + (rows.length + 1) + ' 条记录引号格式有误。');
      else field += c;
    }
    if (quoted) throw new Error('清单里有未闭合的双引号。');
    const header = rows.shift() || [], missing = columns.filter(k => !header.includes(k));
    if (missing.length) throw new Error('清单缺少列「' + missing.join('、') + '」。请使用 UTF-8 的逗号分隔文件。');
    if (new Set(header).size !== header.length) throw new Error('清单里有重名列，请检查表头。');
    if (!rows.length) throw new Error('只有表头，没有商品记录。');
    return rows.map((r, i) => {
      const at = '清单第 ' + (i + 2) + ' 条记录';
      if (r.length !== header.length) throw new Error(at + '的列数与表头不符。');
      const [look, part, brand, style, color, type, page, source, file, state, note] = columns.map(k => r[header.indexOf(k)]);
      if (!look || !part || !type) throw new Error(at + '缺少 LOOK、单品或图种。');
      if (state !== '已收' && state !== '缺失') throw new Error(at + '状态需填写「已收」或「缺失」。');
      if ([look, part, brand, style, color, type].some(x => x.length > 100 || /[\n\t]/.test(x)))
        throw new Error(at + '的商品信息过长或包含换行，请核对列顺序。');
      return { look, part, brand, style, color, type, page, source, file, state, note };
    });
  }

  function relativePath(path) {
    const clean = path.replace(/\\/g, '/').normalize('NFC').replace(/^(\.\/)+/, '');
    if (clean.includes(':') || clean.split('/').some(p => !p || p === '..' || p === '.')) return '';
    return clean;
  }
  function sourceHost(value) {
    if (!/^https?:\/\//i.test(value)) return '';
    try {
      const u = new URL(value);
      return u.username || u.password ? '' : u.hostname;
    } catch { return ''; }
  }
  function partLabel(r) { return [r.part, r.brand, r.style, r.color].filter(Boolean).join(' '); }
  function importedLook(g) {
    // 整个单品缺图时，缺项依然记录在清单里，但不据此扩大试衣区域或给模型描述这件单品。
    const parts = [...new Set(g.photos.map(p => p.sku.part))];
    return {
      name: [g.look, ...parts.map(part => partLabel(g.parts.get(part)))].join(' · '),
      sku: { key: g.key, look: g.look, parts, missing: g.issues }
    };
  }
  function slot(r) { return r.part + ' · ' + r.type; }
  function explain(r) {
    return slot(r) + '　' + (r.reason || r.file) + (r.note ? '　' + r.note : '')
      + (!sourceHost(r.page) || !sourceHost(r.source) ? '　来源待核对' : '');
  }
  async function sameContent(a, b) {
    if (a === b) return true;
    if (a.size !== b.size) return false;
    const x = new Uint8Array(await a.arrayBuffer()), y = new Uint8Array(await b.arrayBuffer());
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
    return true;
  }

  async function readFolder(files) {
    const byPath = new Map();
    for (const f of files) {
      const path = relativePath(f.webkitRelativePath || f.name);
      if (!path) continue;
      if (byPath.has(path)) throw new Error('有重名路径，请核对文件夹里的「' + path + '」。');
      byPath.set(path, f);
    }
    const manifests = [...byPath.keys()].filter(path => /(^|\/)清单\.csv$/i.test(path));
    if (!manifests.length) throw new Error('没有找到「清单.csv」。请选择已解压、含清单和原图的整个文件夹。');
    if (manifests.length > 1) throw new Error('选到了多份清单，请单独选择一个商品包的文件夹。');
    const path = manifests[0], root = path.slice(0, path.lastIndexOf('/') + 1);
    let csv;
    try { csv = new TextDecoder('utf-8', { fatal: true }).decode(await byPath.get(path).arrayBuffer()); }
    catch { throw new Error('无法读取清单.csv，请重新选择文件夹并确认清单编码为 UTF-8。'); }
    const groups = new Map();
    for (const r of parseCSV(csv)) {
      if (!groups.has(r.look)) groups.set(r.look, { look: r.look, rows: [], parts: new Map(), photos: [], issues: [] });
      const g = groups.get(r.look);
      g.rows.push(r);
      if (!g.parts.has(r.part)) g.parts.set(r.part, { part: r.part });
      const part = g.parts.get(r.part);
      for (const key of ['brand', 'style', 'color']) {
        if (r[key] && part[key] && r[key] !== part[key])
          throw new Error(r.look + ' 的「' + r.part + '」存在不同品牌、款号或颜色，请核实后分开编号。');
        if (r[key]) part[key] = r[key];
      }
    }
    for (const g of groups.values()) {
      g.name = [g.look, ...[...g.parts.values()].map(partLabel)].join(' · ');
      g.key = JSON.stringify([g.look, [...g.parts.values()].map(p => [p.part, p.brand, p.style, p.color]).sort()]);
      g.already = S.lib.some(it => it.sku?.key === g.key);
    }
    return { groups: [...groups.values()], byPath, root };
  }

  // 逐图核验。只有实际解码成功的文件计入已收，重复图按备注中明确的“共用”处理。
  async function verifyFolder(folder, task) {
    const filesBySize = new Map();
    for (const g of folder.groups) {
      for (const r of g.rows) {
        if (task !== current) return;
        const path = relativePath(r.file), file = folder.byPath.get(folder.root + path), role = roles.get(r.type);
        if (r.state === '缺失') r.reason = '清单标记缺失';
        else if (!role) r.reason = '不支持的图种';
        else if (!path) r.reason = '缺少有效的相对路径';
        else if (!file) r.reason = '没找到 ' + path;
        else if (!/\.(jpe?g|png|webp|gif|avif|bmp)$/i.test(path)) r.reason = '不支持的图片格式';
        else {
          const seen = filesBySize.get(file.size) || [];
          for (const prev of seen) {
            if (!await sameContent(file, prev.blob)) continue;
            const other = prev.sku;
            if (other.look === r.look && other.part === r.part && other.type === r.type)
              r.reason = '同一图位重复，已忽略';
            else if (!/共用/.test(r.note)) r.reason = '与 ' + other.look + ' ' + slot(other) + ' 图片重复，确需复用请在备注写“共用”';
            break;
          }
          if (task !== current) return;
          if (!r.reason) {
            const url = URL.createObjectURL(file);
            task.urls.push(url);
            try {
              const img = await loadImg(url);
              if (!img.naturalWidth || !img.naturalHeight) throw new Error('图片没有有效尺寸');
              const photo = { blob: file, role, url, sku: r };
              seen.push(photo); filesBySize.set(file.size, seen); g.photos.push(photo);
            } catch { r.reason = '图片打不开，请检查 ' + path; }
          }
        }
        if (r.reason) g.issues.push(r);
      }
    }
  }

  const launch = document.createElement('button');
  launch.type = 'button'; launch.id = 'skuLaunch'; launch.className = 'btn link';
  launch.textContent = '导入商品清单';
  const libLinks = $('#fileLibDir').closest('.row2');
  libLinks.classList.add('sku-links');
  libLinks.insertBefore(launch, libLinks.querySelector('[data-home-jump]'));
  const dialog = document.createElement('dialog');
  dialog.id = 'skuDialog'; dialog.setAttribute('aria-labelledby', 'skuTitle');
  dialog.innerHTML = `
    <div class="sku-head"><button type="button" class="btn" id="skuClose" aria-label="关闭商品清单">×</button>
      <h2 id="skuTitle">导入商品清单</h2><p>按 LOOK 编号整理款图，同一套的上装和下装放在一起。</p></div>
    <div class="sku-scroll">
      <div id="skuPicker">
        <button class="sku-pick" id="skuPick"><svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M3 5h7l2 2h9v13H3z"/><path d="M12 10v7m-3-4 3-3 3 3"/></svg>
          <b>选择素材文件夹</b><span>请先解压，文件夹内需含清单.csv 和对应原图</span></button>
        <input type="file" id="skuFiles" webkitdirectory multiple hidden>
        <div class="sku-tools"><button class="btn link" id="skuSample">下载清单示例</button>
          <button class="btn link" id="skuHelp" aria-expanded="false" aria-controls="skuAsk">只有商品链接？</button></div>
        <div id="skuAsk" hidden>
          <label>品牌官网或商品页链接<input id="skuSite" type="url" class="tx" placeholder="https://…" maxlength="1500"></label>
          <textarea id="skuPrompt" rows="5" aria-label="官网采集需求" readonly></textarea>
          <div class="sku-tools"><span>交给装有官网采集 Skill 的助手执行。本站不会访问链接。</span><button id="skuCopy" class="btn sm">复制需求</button></div>
        </div>
      </div>
      <div id="skuResults"></div>
    </div>
    <div class="sku-foot"><span role="status" id="skuSummary"></span>
      <button class="btn link" id="skuReport" hidden>导出核对报告</button>
      <button class="btn" id="skuReset" hidden>重新选择</button><button class="btn pri" id="skuCommit" hidden>确认导入</button>
    </div>`;
  document.body.append(dialog);

  const pick = $('#skuFiles'), commit = $('#skuCommit'), results = $('#skuResults'), summary = $('#skuSummary');
  let current = null, saving = false;
  const ready = g => !g.already && g.photos.length;
  function message(text, error = false) {
    summary.textContent = text; summary.classList.toggle('sku-error', error);
  }
  function release() {
    if (current) current.urls.forEach(url => URL.revokeObjectURL(url));
    current = null; results.replaceChildren(); pick.value = '';
  }
  function open() {
    if (dialog.open) return;
    release();
    $('#skuTitle').textContent = '导入商品清单';
    $('#skuPicker').hidden = false;
    $('#skuHelp').setAttribute('aria-expanded', 'false');
    $('#skuAsk').hidden = $('#skuReset').hidden = $('#skuReport').hidden = commit.hidden = true;
    $('#skuSite').value = ''; $('#skuPrompt').value = '';
    message('照片只在本机读取，确认后加入「我的衣服」。');
    dialog.showModal(); $('#skuPick').focus();
  }
  launch.onclick = open;
  function close() {
    if (saving) return;
    release(); dialog.close();
  }
  $('#skuClose').onclick = close;
  dialog.oncancel = e => { e.preventDefault(); close(); };
  dialog.onkeydown = e => e.stopPropagation();
  dialog.onclick = e => { if (e.target === dialog) close(); };
  $('#skuPick').onclick = $('#skuReset').onclick = () => pick.click();

  function append(parent, tag, text, cls = '') {
    const el = document.createElement(tag);
    el.className = cls;
    if (text) el.textContent = text;
    parent.append(el);
    return el;
  }
  function preview(g) {
    const box = append(results, 'article', '', 'sku-group');
    append(box, 'h3', g.name);
    if (g.already) append(box, 'p', '衣柜中已有这套商品，本次跳过，不覆盖原图。', 'sku-warn');
    const thumbs = append(box, 'div', '', 'sku-photos');
    for (const p of g.photos) {
      const card = append(thumbs, 'figure'), img = append(card, 'img');
      img.src = p.url; img.alt = slot(p.sku); img.loading = 'lazy';
      append(card, 'figcaption', slot(p.sku));
    }
    for (const r of g.issues) append(box, 'p', explain(r), 'sku-warn');
    const rows = g.photos.map(p => p.sku).concat(g.issues);
    const sources = append(box, 'details');
    append(sources, 'summary', rows.some(r => !sourceHost(r.page) || !sourceHost(r.source))
      ? '查看来源 · 部分链接待核对' : '查看款号与来源');
    for (const r of rows) {
      const item = append(sources, 'div', '', 'sku-source');
      append(item, 'b', partLabel(r) + ' · ' + r.type);
      if (r.file) append(item, 'span', r.file);
      if (r.note) append(item, 'span', r.note);
      for (const [label, href] of [['商品页', r.page], ['图片来源', r.source]]) {
        const host = sourceHost(href);
        const ref = append(item, host ? 'a' : 'span', label + ' · ' + (host || '无有效链接'));
        if (host) { ref.href = href; ref.title = href; ref.target = '_blank'; ref.rel = 'noopener noreferrer'; }
      }
    }
  }

  // 保留原始清单资料供后续核对，切换衣服时只为当前商品添加一个文字入口。
  function sourceButton() {
    const it = cur(), body = $('#libList .item.on .body');
    if (!body || isHeadMode() || !it?.sku || body.querySelector('.sku-origin')) return;
    const button = append(body, 'button', '查看商品来源', 'btn link sku-origin');
    button.onclick = () => {
      open(); $('#skuTitle').textContent = '商品来源';
      $('#skuPicker').hidden = true;
      const photos = it.items.filter(p => p.sku);
      preview({ name: it.name, photos, issues: it.sku.missing });
      message('原始清单 · ' + it.sku.look + ' · ' + photos.length + ' 张有来源记录');
      $('#skuClose').focus();
    };
  }
  new MutationObserver(sourceButton).observe($('#libList'), { childList: true });
  sourceButton();

  pick.onchange = async () => {
    const files = [...pick.files];
    if (!files.length || saving) return;
    release(); const task = current = { urls: [] };
    $('#skuPicker').hidden = commit.hidden = $('#skuReport').hidden = true;
    $('#skuReset').hidden = false;
    message('正在核对清单和原图…');
    try {
      const folder = await readFolder(files);
      if (current !== task) return;
      await verifyFolder(folder, task);
      if (current !== task) return;
      const groups = task.groups = folder.groups, valid = groups.filter(ready);
      groups.forEach(preview);
      const skipped = groups.filter(g => g.already).length;
      const issues = groups.reduce((n, g) => n + g.issues.length, 0);
      const count = valid.reduce((n, g) => n + g.photos.length, 0);
      task.summary = '共 ' + groups.length + ' 套 · 可导入 ' + valid.length + ' 套 ' + count + ' 张'
        + (skipped ? ' · 已有 ' + skipped + ' 套' : '') + (issues ? ' · ' + issues + ' 项待核对' : '');
      message(task.summary, !count);
      $('#skuReport').hidden = false; commit.hidden = !count;
      commit.textContent = issues ? '仅导入可用图片' : '确认导入';
      dialog.querySelector('.sku-scroll').scrollTop = 0;
    } catch (e) {
      if (task !== current) return;
      release(); $('#skuPicker').hidden = false; $('#skuReset').hidden = true;
      message(e.message || '清单无法读取，请重新选择。', true);
    }
  };

  $('#skuReport').onclick = () => {
    const lines = [current.summary];
    for (const g of current.groups) {
      lines.push('', g.name + (g.already ? '（已有，跳过）' : ''));
      for (const r of g.rows) lines.push(explain(r), ...[r.page, r.source].filter(sourceHost));
    }
    return download(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }), '商品清单核对报告.txt');
  };

  // 复用现有 k/lib 项。仅提交可用图片，不改已有衣物；事务成功后才更新内存列表。
  async function persist(incoming, selection) {
    const db = await idb();
    try {
      await new Promise((resolve, reject) => {
        const tx = db.transaction('k', 'readwrite'), store = tx.objectStore('k');
        const req = store.get('lib');
        let failure;
        tx.oncomplete = resolve;
        tx.onabort = () => reject(failure || tx.error || new Error('浏览器没有保存素材。'));
        req.onsuccess = () => {
          const stored = req.result;
          if (stored && (stored.items.length !== S.lib.length || stored.items.some((x, i) => x.id !== S.lib[i].id))) {
            failure = new Error('衣柜已发生变化，请刷新页面后重新导入。'); tx.abort(); return;
          }
          const old = stored ? stored.items : S.lib.map(serializeSkuCloth);
          store.put({ sel: selection, items: incoming.map(serializeSkuCloth).concat(old) }, 'lib');
        };
      });
    } finally { db.close(); }
  }
  commit.onclick = async () => {
    if (saving || !current?.groups) return;
    if (running || B.running) { message('正在生成，请等完成后再导入。', true); return; }
    const valid = current.groups.filter(ready);
    if (!valid.length || valid.some(g => S.lib.some(it => it.sku?.key === g.key))) {
      message('衣柜已有这套商品，请重新选择并核对清单。', true); return;
    }
    const incoming = valid.map(g => ({ id: uid(), kind: 'auto', items: g.photos, ...importedLook(g) }));
    const selectFirst = !S.libSel, selection = S.libSel || incoming[0].id;
    saving = commit.disabled = $('#skuReset').disabled = $('#skuClose').disabled = true;
    message('正在保存…');
    try {
      await persist(incoming, selection);
    } catch (e) {
      message(e.name === 'QuotaExceededError' ? '浏览器存储空间不足，本次未导入。' : '未导入。' + e.message, true);
      return;
    } finally {
      saving = commit.disabled = $('#skuReset').disabled = $('#skuClose').disabled = false;
    }
    const retained = new Set(incoming.flatMap(it => it.items.map(p => p.url)));
    current.urls = current.urls.filter(u => !retained.has(u));
    S.lib.unshift(...incoming); S.libSel = selection;
    close(); renderLib();
    if (selectFirst && !isHeadMode() && !promptDirty) onClothChange();
    if (typeof homeRefresh === 'function') homeRefresh();
    status('已加入「我的衣服」 · ' + incoming.length + ' 套 ' + retained.size + ' 张');
  };

  $('#skuSample').onclick = () => {
    const rows = [columns.join(','), 'LOOK01,连衣裙,示例品牌,D001,白色,白底图,,,LOOK01/连衣裙/01_白底图.jpg,已收,',
      'LOOK01,连衣裙,示例品牌,D001,白色,细节图,,,,缺失,待补充'];
    return download(new Blob(['\uFEFF', rows.join('\r\n')], { type: 'text/csv;charset=utf-8' }), '清单.csv');
  };
  const site = $('#skuSite'), prompt = $('#skuPrompt'), copy = $('#skuCopy');
  function requestText() {
    const url = site.value.trim();
    const valid = !!sourceHost(url);
    copy.disabled = !valid;
    prompt.value = valid ? ['请使用 official-sku-images，按以下品牌官网或商品页收集同款同色的商品图。', url,
      '每款分别核实白底图、细节图和真人上身图。保留原比例，记录商品页与原图出处。缺图留行，注明原因。上下装按同一 LOOK、不同单品归档。',
      '请把 UTF-8 清单.csv 和原图放入同一文件夹，文件栏填写相对路径，状态填写已收或缺失。表头如下。', columns.join(',')].join('\n') : '';
    prompt.placeholder = url ? '请填写有效的公开 http 或 https 链接，不要带登录信息。' : '输入链接后，在这里预览采集需求。';
    copy.textContent = '复制需求';
  }
  site.oninput = requestText;
  $('#skuHelp').onclick = () => {
    const panel = $('#skuAsk'); panel.hidden = !panel.hidden;
    $('#skuHelp').setAttribute('aria-expanded', String(!panel.hidden));
    if (!panel.hidden) { requestText(); site.focus(); }
  };
  copy.onclick = async () => {
    if (!prompt.value) return;
    prompt.select();
    try {
      if (!document.execCommand('copy')) throw new Error('当前浏览器限制复制');
      copy.textContent = '已复制';
    } catch { message('请长按已选文字或按 Ctrl+C 复制。', true); }
  };
  return { open };
})();
