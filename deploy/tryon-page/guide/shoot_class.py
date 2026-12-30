#!/usr/bin/env python3
"""重拍教程里用到的网站截图。网站改版、重新拼装以后跑一遍：

  python -I -X utf8 shoot_class.py            全部重拍
  python -I -X utf8 shoot_class.py class      只拍讲义（class.html）里的 class-*.jpg
  python -I -X utf8 shoot_class.py guide      只拍网页教程（guide.html）里首页和摄影棚的几张：home-gear、home-sample、white-*.jpg

拍的是本机拼好的 enhanced.html。账号、Key 和谷歌的回应都是假的，除了本机文件什么都连不上：不花钱，截图里也不会有真实信息。
摄影棚里的场景和成片用的是网站自带的那套示例（samples/white-studio/demo/）。
红圈按元素的实际位置画，改版后不用手动对。需要 Python 的 playwright、Pillow 和本机的 Chrome。
"""
import json
import mimetypes
import sys
from pathlib import Path
from urllib.parse import unquote, urlsplit

from PIL import Image
from playwright.sync_api import expect, sync_playwright

PAGE_DIR = Path(__file__).resolve().parent.parent
IMG = PAGE_DIR / 'guide' / 'img'
SITE = 'http://localhost/tryon/'
MIME = {'.wasm': 'application/wasm', '.mjs': 'text/javascript', '.js': 'text/javascript', '.webp': 'image/webp'}

RING = """([sel, pad]) => {
  const r = document.querySelector(sel).getBoundingClientRect(), d = document.createElement('div');
  d.className = '__ring';
  d.style.cssText = `position:fixed;z-index:99999;pointer-events:none;border:2.5px solid #ff3b30;border-radius:12px;left:${r.left - pad}px;top:${r.top - pad}px;width:${r.width + pad * 2}px;height:${r.height + pad * 2}px`;
  document.body.append(d);
}"""
BOX = """([sels, pad]) => {
  const q = sels.map(s => document.querySelector(s).getBoundingClientRect());
  const x = Math.min(...q.map(r => r.left)) - pad, y = Math.max(0, Math.min(...q.map(r => r.top)) - pad);
  return { x, y, width: Math.max(...q.map(r => r.right)) + pad - x, height: Math.max(...q.map(r => r.bottom)) + pad - y };
}"""


def serve(route):
    u = urlsplit(route.request.url)
    path = unquote(u.path)
    if u.hostname == 'generativelanguage.googleapis.com':
        return route.fulfill(status=200, headers={'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*'}, content_type='application/json', body='{}')
    if u.hostname != 'localhost':
        return route.abort()
    if path == '/tryon/':
        return route.fulfill(path=str(PAGE_DIR / 'enhanced.html'), content_type='text/html; charset=utf-8')
    if path == '/tryon/api/me':
        return route.fulfill(content_type='application/json', body=json.dumps({'ok': True, 'user': 'demo', 'role': 'user'}))
    f = (PAGE_DIR / path.removeprefix('/tryon/')).resolve()
    if path.startswith(('/tryon/samples/', '/tryon/vendor/')) and f.is_relative_to(PAGE_DIR) and f.is_file():
        return route.fulfill(path=str(f), content_type=MIME.get(f.suffix) or mimetypes.guess_type(f.name)[0] or 'application/octet-stream')
    return route.fulfill(status=404, body='')


def new_page(p, height, scale):
    browser = p.chromium.launch(channel='chrome', args=['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])      # 摄影棚是三维的，没有显卡也要能画
    ctx = browser.new_context(viewport={'width': 1440, 'height': height}, device_scale_factor=scale, service_workers='block')
    ctx.route('**/*', serve)
    ctx.add_init_script("try { sessionStorage.setItem('tryon_tab_authed', '1'); } catch {}")
    pg = ctx.new_page()
    pg.on('pageerror', lambda e: print('页面报错：', e))
    pg.goto(SITE)
    pg.wait_for_function("document.documentElement.classList.contains('hready')")
    pg.wait_for_timeout(1800)
    return browser, pg


# 把示例放进浏览器的存储，打开摄影棚就像自己做到一半。done：要不要带上拍好的成片
HALF_WAY = """async done => {
  const get = async f => (await fetch('samples/white-studio/demo/' + f)).blob(), { hint, survey, white, room } = JSON.parse(await (await get('set.json')).text()), all = [...white.cells, ...room.cells], hero = await get('hero.webp'), { width: W, height: H } = await createImageBitmap(hero);
  for (const c of all) c.first = structuredClone({ s: c.s, name: c.name, action: c.action, mood: c.mood, aim: c.aim, item: c.item });
  const files = { studio: { v: 1, place: 'room', name: '主图', W, H, opt: { count: 6, theme: '', hint }, survey, fit: 1, white, room, seq: 99, stored: true }, 'studio-hero': hero, 'studio-pano': await get('pano.webp') };
  for (const c of all) files['studio-' + c.id] = done ? await get(c.id + '.webp') : null;
  await WhiteStudioHost.store.put(files);
}"""
MARK = """([r, n]) => {
  const add = css => { const d = document.createElement('div'); d.className = '__ring'; d.style.cssText = 'position:fixed;z-index:99999;pointer-events:none;' + css; document.body.append(d); return d; };
  add(`border:3px solid #ff3b30;border-radius:12px;left:${r.x}px;top:${r.y}px;width:${r.width}px;height:${r.height}px`);
  if (n) add(`left:${Math.max(3, r.x - 13)}px;top:${Math.max(3, r.y - 13)}px;width:26px;height:26px;border-radius:50%;background:#ff3b30;color:#fff;font:700 15px/26px system-ui;text-align:center`).textContent = n;
}"""


def guide_shots(p):
    """网页教程里的图，统一 1728 像素宽。marks 是要圈出来的东西，按顺序编号；只圈一个时不编号。左上角就是字的，写成 (选择器, 12) 圈大一点，编号才不会压住第一个字"""
    browser, pg = new_page(p, 1000, 2)

    def snap(name, marks, pad=5, height=1000, where=pg):
        pg.wait_for_timeout(500)
        for n, m in enumerate(marks, 1):
            sels, gap = m if isinstance(m, tuple) else (m, pad)
            r = where.evaluate(BOX, [sels.split(', '), gap])
            pg.evaluate(MARK, [r, n if len(marks) > 1 else 0])
        f = IMG / f'{name}.jpg'
        pg.screenshot(path=str(f), type='jpeg', quality=92, clip={'x': 0, 'y': 0, 'width': 1440, 'height': height})
        pg.evaluate("() => document.querySelectorAll('.__ring').forEach(e => e.remove())")
        im = Image.open(f).convert('RGB')
        im.resize((1728, round(im.height * 1728 / im.width)), Image.LANCZOS).save(f, quality=78, subsampling=0, optimize=True, progressive=True)      # 不压颜色细节，红框才不会发灰
        print(f.name, Image.open(f).size, f.stat().st_size)

    snap('home-gear', ['#hnav .hicon[data-act=settings]'], height=463)
    pg.evaluate("localStorage['ccp-api'] = JSON.stringify({ key: 'EXAMPLE-ONLY' })")
    pg.evaluate(HALF_WAY, False)
    pg.reload()
    pg.wait_for_function("document.documentElement.classList.contains('hready')")
    pg.wait_for_timeout(1800)
    snap('home-sample', ['#hero [data-act=sample]'], 3, 405)

    def studio():
        pg.wait_for_selector('.ws.on.ok', timeout=30000)
        fr = next(f for f in pg.frames if f != pg.main_frame)
        fr.wait_for_selector('.cell', timeout=30000)
        pg.wait_for_timeout(1500)
        return fr

    pg.click('#rowHot [data-act=white]')
    st = studio()
    st.click('.cell >> nth=0')
    snap('white-view', ['#sourceBtn', '#place', '#cells', '[data-do=shoot]'], where=st)
    st.click('[data-do=room]')
    snap('white-room', ['#pano', ('label:has(#hint2)', 12), '#remake'], where=st)
    st.click('#roomDlg .close')
    st.click('#place [data-v=white]')
    st.click('.cell >> nth=0')
    st.click('#poseMode')
    snap('white-pose', ['#poseMode', '#ptrW', '#undo', '#stash'], where=st)
    pg.evaluate(HALF_WAY, True)
    pg.reload()
    st = studio()
    st.wait_for_selector('.cell img', timeout=30000)
    st.click('.cell >> nth=2')
    st.wait_for_selector('#shot:not([hidden])')
    b = st.evaluate(BOX, [['#shot'], 0])
    at = lambda x, y: (b['x'] + b['width'] * x, b['y'] + b['height'] * y)
    pg.mouse.move(*at(.33, .5))
    pg.mouse.down()
    pg.mouse.move(*at(.56, .66), steps=6)
    pg.mouse.up()
    st.fill('#want', '外套下摆再平整一点')
    snap('white-result', ['#keep', ('label:has(#againText), #retake', 12), ('label:has(#want), #fix', 12)], where=st)
    browser.close()


def class_shots(p):
    browser, pg = new_page(p, 900, 3)

    def snap(name, sels, pad=14, rings=(), clip=None, width=None):
        for sel, gap in rings:
            pg.evaluate(RING, [sel, gap])
        f = IMG / f'class-{name}.jpg'
        pg.screenshot(path=str(f), type='jpeg', quality=88, clip=clip or pg.evaluate(BOX, [sels, pad]))
        pg.evaluate("() => document.querySelectorAll('.__ring').forEach(e => e.remove())")
        im = Image.open(f)
        if width and im.width > width:
            im = im.convert('RGB').resize((width, round(im.height * width / im.width)), Image.LANCZOS)
            im.save(f, quality=86, optimize=True)
        print(f.name, im.size, f.stat().st_size)

    gear, guide = '#hnav .hicon[data-act=settings]', '#hnav .hlinks [data-guide]'
    snap('nav', ['#hnav .hlinks [data-act=gallery]', '#hnav .hcta'], 16, [(guide, 5), (gear, 3)], width=1700)
    snap('gear', [guide, '#hnav .hcta'], 16, [(gear, 3)], width=1300)
    cta = pg.evaluate(BOX, [['#heroT', '#hero .hero-cta'], 0])       # 大标题占满整行，只取中间有字的一段
    snap('sample', None, clip={'x': 720 - 330, 'y': cta['y'] - 4, 'width': 660, 'height': cta['height'] + 22}, rings=[('#hero [data-act=sample]', 4)], width=1700)

    pg.click(gear)
    pg.fill('#apiKey', 'EXAMPLE-ONLY-000000000000000000000000000')
    pg.wait_for_timeout(700)
    top = pg.evaluate(BOX, [['#setModal h3', '#setClose', '#apiKey', '#apiOk'], 0])
    sheet = pg.evaluate(BOX, [['#setModal .sheet .card'], 12])
    area = {'x': sheet['x'], 'y': top['y'] - 14, 'width': sheet['width'], 'height': top['height'] + 14 + 18}
    snap('settings', None, clip=area, rings=[('#apiKey', 3), ('#apiOk', 4)], width=1500)
    pg.click('#apiOk')
    expect(pg.locator('#apiMsg')).to_contain_text('Key 可以用')
    pg.wait_for_timeout(300)
    row = pg.evaluate(BOX, [['#apiMsg', '#apiOk'], 11])
    snap('ok', None, clip={**row, 'x': area['x'], 'width': area['width']}, width=1500)
    pg.click('#setClose')

    pg.click('#hero [data-act=sample]')
    pg.wait_for_function("document.documentElement.dataset.scene === 'work'")
    expect(pg.locator('#detMsg')).to_contain_text('已自动识别', timeout=180000)
    pg.wait_for_timeout(1500)
    side = pg.evaluate("() => { const r = [...document.querySelectorAll('h2, h3, b')].find(e => e.offsetParent && e.textContent.trim() === '我的衣服').getBoundingClientRect(); return r.left; }")
    snap('area', None, clip={'x': 0, 'y': 56, 'width': side - 26, 'height': 844}, rings=[('#next3', 5)], width=1700)

    pg.click('#next3')
    expect(pg.locator('[data-pane="4"]')).to_be_visible()
    pg.click('[data-seg=gcount] [data-v="1"]')
    pg.click('[data-seg=gsize] [data-v="1K"]')
    pg.wait_for_timeout(700)
    for name, sel, ring, gap in (('count', '.r.col:has(> [data-seg=gcount])', '[data-seg=gcount] [data-v="1"]', 2), ('size', '.r.col:has(> [data-seg=gsize])', '[data-seg=gsize] [data-v="1K"]', 2), ('go', '#btnGo', '#btnGo', 3)):
        pg.evaluate("s => document.querySelector(s).scrollIntoView({ block: 'center' })", sel)
        pg.wait_for_timeout(400)
        snap(name, [sel], 8 if name == 'go' else 0, [(ring, gap)], width=1000)
    browser.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        for part, shots in (('class', class_shots), ('guide', guide_shots)):
            if part in (sys.argv[1:] or [part]):
                shots(pw)
