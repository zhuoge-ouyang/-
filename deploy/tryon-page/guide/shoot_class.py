#!/usr/bin/env python3
"""重拍讲义（class.html）里用到的网站截图 img/class-*.jpg。网站改版、重新拼装以后跑一遍：

  python -I -X utf8 shoot_class.py

拍的是本机拼好的 enhanced.html。账号、Key 和谷歌的回应都是假的，除了本机文件什么都连不上：不花钱，截图里也不会有真实信息。
红圈按元素的实际位置画，改版后不用手动对。需要 Python 的 playwright、Pillow 和本机的 Chrome。
"""
import json
import mimetypes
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


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(channel='chrome')
        ctx = browser.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=3, service_workers='block')
        ctx.route('**/*', serve)
        ctx.add_init_script("try { sessionStorage.setItem('tryon_tab_authed', '1'); } catch {}")
        pg = ctx.new_page()
        pg.on('pageerror', lambda e: print('页面报错：', e))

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

        pg.goto(SITE)
        pg.wait_for_function("document.documentElement.classList.contains('hready')")
        pg.wait_for_timeout(1800)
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
    main()
