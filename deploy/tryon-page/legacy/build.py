#!/usr/bin/env python3
"""从甲方原件生成“服务器版”试衣工作台页面（原件一个字不改）。

  python -I build.py [原件路径] [输出路径]
  默认：D:\\project\\chaichai\\工作台\\AI试衣工作台.html → 本目录 index.html

服务器版和原件的区别只有这几处：
1. AI 请求改发本站后台 /tryon/gapi/...，模型写别名 image / text（实际模型由后台设置决定）。
   浏览器里不填、不存、不发任何钥匙；后台按登录 cookie 认人、查权限、记账。
2. 设置里隐藏“AI 接口”那组输入框（节点保留，原脚本还要读它们），说明改成“由服务器统一提供”。
3. 连不上时的提示改成“连不上服务器”（原文是教人换中转地址、开代理）。
4. 顶栏右上角加一个账号按钮：显示账号名，点开看今天出了几张图、后台入口（管理员）、退出登录。

每一处替换都核对出现次数，原件改版后对不上会直接报错停下，不会悄悄生成一个半成品。
"""
import hashlib
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = sys.argv[1] if len(sys.argv) > 1 else r'D:\project\chaichai\工作台\AI试衣工作台.html'
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, 'index.html')
KNOWN_SRC_SHA256 = '7d2740c989216be0634b06f9a5a82ffe8352907b19aff00aeac5b11832a01ef2'   # 2026-12-04 甲方给的版本

ACCT_CSS = """
/* 服务器版：右上角账号菜单（build.py 加的） */
.acct{position:relative;display:flex}
.acct svg{width:15px;height:15px}
.acct-menu{position:absolute;right:0;top:calc(100% + 6px);min-width:210px;background:var(--card);border-radius:12px;box-shadow:var(--shadow);padding:6px;z-index:30;font-size:13px}
.acct-menu .info{padding:8px 10px 10px;color:var(--ink2);line-height:1.7;border-bottom:1px solid var(--sep);margin-bottom:4px}
.acct-menu .info b{color:var(--ink);font-size:14px}
.acct-menu .info .warn{color:var(--red)}
.acct-menu a{display:block;padding:8px 10px;border-radius:8px;color:var(--ink);text-decoration:none}
.acct-menu a:hover{background:var(--fill)}
@media(max-width:760px){.acct .nm{display:none}}
"""

ACCT_HTML = """
    <div class="acct">
      <button class="btn sm" id="acctBtn" aria-haspopup="true" aria-expanded="false" title="账号"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/></svg><span class="nm" id="acctName">账号</span></button>
      <div class="acct-menu" id="acctMenu" hidden>
        <div class="info" id="acctInfo">读取中…</div>
        <a href="/tryon/admin" id="acctAdmin" hidden>后台</a>
        <a href="/tryon/logout">退出登录</a>
      </div>
    </div>"""

ACCT_JS = """
<script>
/* 服务器版：账号菜单。账号名启动时读一次；用量每次点开菜单时现查。 */
(function () {
  var btn = document.getElementById('acctBtn'), menu = document.getElementById('acctMenu'), info = document.getElementById('acctInfo');
  function line(text, cls) { var d = document.createElement('div'); d.textContent = text; if (cls) d.className = cls; return d; }
  function me(fill) {
    return fetch('/tryon/api/me', { credentials: 'same-origin', cache: 'no-store' }).then(function (r) {
      if (r.status === 401) { if (fill) { info.textContent = ''; info.appendChild(line('登录已过期，请刷新页面重新登录', 'warn')); } return null; }
      return r.ok ? r.json() : null;
    }).then(function (j) {
      if (!j) return;
      document.getElementById('acctName').textContent = j.user;
      document.getElementById('acctAdmin').hidden = j.role !== 'admin';
      if (!fill) return;
      info.textContent = '';
      var b = document.createElement('b'); b.textContent = j.user; info.appendChild(b);
      info.appendChild(line('今天已出图 ' + j.today_images + ' 张'));
      if (j.daily_limit != null) info.appendChild(line('每天上限 ' + j.daily_limit + ' 张'));
      if (!j.api_ok) info.appendChild(line('AI 生成已被管理员关闭', 'warn'));
      else if (!j.gen_enabled) info.appendChild(line('管理员暂停了 AI 生成', 'warn'));
    }).catch(function () { if (fill) info.textContent = '读取失败，请检查网络'; });
  }
  function close() { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); }
  btn.addEventListener('click', function (e) {
    e.stopPropagation();
    if (!menu.hidden) return close();
    menu.hidden = false; btn.setAttribute('aria-expanded', 'true'); me(true);
  });
  document.addEventListener('click', function (e) { if (!menu.hidden && !menu.contains(e.target)) close(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
  me(false);
})();
</script>
"""

NET_ERR_OLD = "'连不上接口地址。国内直连谷歌通常会失败，请在“接口设置”里换成中转地址，或开代理。'"

# (原文, 新文, 原文应出现的次数)
REPLACEMENTS = [
    ('<!DOCTYPE html>\n',
     '<!DOCTYPE html>\n<!-- 服务器版：AI 请求走本站后台 /tryon/gapi。由 柴柴网站/deploy/tryon-page/build.py 从甲方原件生成，别直接改这个文件，改 build.py 后重新生成。 -->\n', 1),
    ('</style>\n</head>', ACCT_CSS.lstrip('\n') + '</style>\n</head>', 1),
    ('设置</button>\n  </div>\n</header>', '设置</button>' + ACCT_HTML + '\n  </div>\n</header>', 1),
    ('<h4>AI 接口（Nano Banana 2.1）</h4>\n    <div class="card"><details id="apiBox"',
     '<h4>AI 接口</h4>\n    <div class="card" hidden><details id="apiBox"', 1),
    ('国内无法直连谷歌时，填支持 Gemini 原生格式（/v1beta/models/…:generateContent）的中转地址。<span id="modelTag" hidden></span>',
     'AI 由服务器统一提供，不用填 Key；用量按账号记录。<span id="modelTag" hidden></span>', 1),
    ("function apiCfg() {\n  return { base: $('#apiBase').value.trim() || API_DEF.base, key: $('#apiKey').value.trim(), model: $('#apiModel').value.trim() || API_DEF.model, text: $('#apiText').value.trim() || API_DEF.text, auth: $('#apiAuth').value };\n}",
     "// 服务器版：AI 请求发给本站后台，由后台核对账号和权限、用服务器上的钥匙转发并按账号记账。\n"
     "// key 只是“服务器已配置”的标记，不会发出去；model / text 是别名，实际用哪个模型由后台设置决定。\n"
     "function apiCfg() {\n  return { base: '/tryon/gapi', key: 'server', model: 'image', text: 'text', auth: 'server' };\n}", 1),
    ("  try { localStorage.setItem('ccp-api', JSON.stringify(apiCfg())); } catch {}\n",
     "  // 服务器版：不把接口设置写进浏览器（以前存过的个人 Key 原样留着，不覆盖）\n", 1),
    ("  if (cfg.auth === 'bearer') headers.Authorization = 'Bearer ' + cfg.key; else headers['x-goog-api-key'] = cfg.key;\n",
     "  // 服务器版：不带钥匙，同源请求会自动带上登录 cookie\n", 2),
    (NET_ERR_OLD, "'连不上服务器，请检查网络后重试。'", 2),
    ('</script>\n</body>', '</script>' + ACCT_JS + '</body>', 1),
]


def main():
    with open(SRC, 'rb') as f:
        raw = f.read()
    sha = hashlib.sha256(raw).hexdigest()
    html = raw.decode('utf-8')
    if '\r\n' in html:
        sys.exit('原件是 CRLF 换行，替换规则按 LF 写的，请先确认原件')
    if sha != KNOWN_SRC_SHA256:
        print(f'注意：原件和 2026-12-04 的版本不同（sha256 {sha}），下面逐条核对替换点')
    for old, new, n in REPLACEMENTS:
        got = html.count(old)
        if got != n:
            sys.exit(f'替换点对不上（应出现 {n} 次，实际 {got} 次）：{old[:80]!r}')
        html = html.replace(old, new)
    # 生成结果里不应再有任何直连谷歌、带钥匙的痕迹
    for bad in ("headers['x-goog-api-key']", "localStorage.setItem('ccp-api'", '开代理'):
        if bad in html:
            sys.exit(f'生成结果里还有不该有的内容：{bad}')
    tmp = OUT + '.tmp'
    with open(tmp, 'w', encoding='utf-8', newline='\n') as f:
        f.write(html)
    os.replace(tmp, OUT)
    out_sha = hashlib.sha256(html.encode('utf-8')).hexdigest()
    print(f'原件 sha256 {sha}\n已生成 {OUT}\n大小 {len(html.encode("utf-8"))} 字节，sha256 {out_sha}')


if __name__ == '__main__':
    main()
