"""白棚摄影室接进工作台以后的整页测试。先生成 enhanced.html，再运行 python tests/white_studio_ui.py。

AI 接口是本机假的，返回 samples/white-studio/ 里的示例成片，不联网、不花钱。
"""

import base64
import io
import json
import re
import runpy
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from PIL import Image
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SAMPLE = ROOT / 'samples/white-studio'
PHOTO = SAMPLE / 'card-photo.webp'
STUDIO = '**/samples/white-studio/index.html'


class FakeAI:
    """reply(第几次) 返回 (状态码, 回应内容)；None 就照常回一张图。"""

    def __init__(self):
        self.reset()
        outer = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def send(self, code, body=b''):
                try:
                    self.send_response(code)
                    self.send_header('Access-Control-Allow-Origin', '*')
                    self.send_header('Access-Control-Allow-Headers', 'content-type, x-goog-api-key')
                    self.send_header('Content-Type', 'application/json')
                    self.send_header('Content-Length', str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)
                except OSError:
                    pass

            def do_OPTIONS(self):
                self.send(204)

            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
                outer.calls.append({'path': self.path, 'key': self.headers.get('x-goog-api-key'), 'body': body})
                time.sleep(outer.delay)
                special = outer.reply(len(outer.calls))
                if special:
                    return self.send(special[0], json.dumps(special[1]).encode())
                part = {'inlineData': {'mimeType': 'image/webp', 'data': base64.b64encode(PHOTO.read_bytes()).decode()}}
                self.send(200, json.dumps({'candidates': [{'content': {'parts': [part]}}]}).encode())

        self.server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.base = f'http://127.0.0.1:{self.server.server_port}'

    def reset(self):
        self.calls, self.delay, self.reply = [], .02, lambda n: None


class WhiteStudioUI(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        server = runpy.run_path(str(ROOT / 'preview.py'))['server']()
        threading.Thread(target=server.serve_forever, daemon=True).start()
        cls.addClassCleanup(server.server_close)
        cls.addClassCleanup(server.shutdown)
        cls.origin = f'http://127.0.0.1:{server.server_port}/'
        cls.ai = FakeAI()
        cls.addClassCleanup(cls.ai.server.server_close)
        cls.addClassCleanup(cls.ai.server.shutdown)
        pw = sync_playwright().start()
        cls.addClassCleanup(pw.stop)
        cls.browser = pw.chromium.launch(channel='chrome', headless=True, args=['--disable-background-networking', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        cls.addClassCleanup(cls.browser.close)

    def setUp(self):
        self.ai.reset()
        self.errors = []
        self.context = self.browser.new_context(service_workers='block', viewport={'width': 1440, 'height': 900})
        self.addCleanup(self.context.close)

        def local_only(route):
            url = route.request.url
            if url.startswith((self.origin, self.ai.base + '/', 'blob:', 'data:')):
                return route.continue_()
            self.errors.append(f'阻止了非本地请求 {route.request.method} {url[:80]}')
            route.abort()

        self.context.route('**/*', local_only)
        self.context.add_init_script("if (!localStorage['ccp-api']) localStorage['ccp-api'] = JSON.stringify({ key: 'test-key', base: '" + self.ai.base + "' })")
        self.page = self.context.new_page()
        self.page.on('pageerror', lambda error: self.errors.append(str(error)))
        self.page.goto(self.origin + 'enhanced.html')
        self.box, self.st = self.page.locator('.ws'), self.page.frame_locator('.ws iframe')

    def tearDown(self):
        self.assertEqual(self.errors, [])

    # ---- 小步骤 ----
    def open(self, by='#rowHot [data-act=white]'):
        self.page.click(by)
        self.ready()

    def ready(self):
        expect(self.page.locator('.ws.on.ok')).to_be_visible(timeout=20000)
        expect(self.st.locator('#strip button')).to_have_count(10)

    def upload(self, file=PHOTO):
        self.st.locator('#file').set_input_files(str(file))
        expect(self.st.locator('#sourceImage')).to_be_visible()

    def shoot(self):
        self.st.locator('#shoot').click()

    def result(self):
        expect(self.st.locator('#result')).to_be_visible(timeout=20000)

    # ---- 用例 ----
    def test_shoot_and_save(self):
        page, st, ai = self.page, self.st, self.ai
        self.open()
        expect(st.locator('#status')).to_have_text('Nano Banana 2.1 已连接')
        expect(st.locator('#policy')).to_have_text('拍摄时发送两张图至 127.0.0.1，约 0.3 元')
        with page.expect_file_chooser():                                                # 没放底图就按快门：先让人选图，不发请求
            self.shoot()
        self.assertEqual(ai.calls, [])
        self.upload(); st.locator('#strip button').nth(2).click(); st.locator('#ratio').select_option('4:5')
        self.shoot(); self.result()

        self.assertEqual(len(ai.calls), 1); call = ai.calls[0]
        self.assertEqual((call['path'], call['key']), ('/v1beta/models/gemini-nano-banana-2.1:generateContent', 'test-key'))
        self.assertEqual(call['body']['generationConfig']['imageConfig'], {'aspectRatio': '4:5', 'imageSize': '1K'})
        parts = call['body']['contents'][0]['parts']
        self.assertEqual([p.get('text', p.get('inline_data', {}).get('mime_type')) for p in parts[:4]], ['图一：主视觉真人底图，仅以此图确定人物身份和服装细节。', 'image/jpeg', '图二：白模构图，严格遵循此图姿势、透视、留白及取景范围。', 'image/png'])
        self.assertTrue(parts[4]['text'].startswith('沿用图一主视觉中的模特身份'), parts[4]['text'][:60])
        self.assertTrue(parts[4]['text'].endswith('\n只输出一张满版真实时装摄影照片，不要拼图、三维白模、参考图边框、标题或水印。'))
        self.assertIn('4:5 画幅，全身照', parts[4]['text'])
        source, guide = (Image.open(io.BytesIO(base64.b64decode(parts[i]['inline_data']['data']))) for i in (1, 3))
        with Image.open(PHOTO) as want:
            self.assertEqual(source.size, want.size)
        self.assertEqual(guide.size, (1280, 1600)); self.assertGreater(len(guide.convert('L').resize((40, 50)).getcolors(2000)), 30, '白模构图是空的')

        expect(st.locator('#fileInfo')).to_contain_text('已存进「我的作品」'); expect(st.locator('#resultStatus')).to_have_text('已存进「我的作品」')
        self.assertGreater(st.locator('#displayPhoto').evaluate('async i => { await i.decode(); return i.naturalWidth; }'), 100)
        with page.expect_download() as event:
            st.locator('#dlPhoto').click()
        self.assertRegex(event.value.suggested_filename, r'^白棚_\d{8}_\d{6}\.webp$'); self.assertEqual(Path(event.value.path()).read_bytes(), PHOTO.read_bytes())
        st.locator('#result .close').click(); expect(st.locator('.sample')).to_have_text(['01 全身照 · 成片'])

        st.locator('#home').click(); expect(self.box).to_be_hidden(); expect(page.locator('#rowWorks [data-work]')).to_have_count(1)
        expect(page.locator('#rowWorks [data-work]')).to_contain_text('白棚 01 全身照')
        page.click('#rowWorks [data-work]'); expect(page.locator('#lb')).to_be_visible(); expect(page.locator('#galGrid .badge')).to_have_text('白棚')
        page.wait_for_function("() => { const i = document.querySelector('#lbOrig'); return i.complete && i.naturalWidth > 100; }")      # 大图对比里的原图就是底图
        page.click('#lbWhite'); self.ready(); expect(st.locator('#sourceBtn')).to_have_attribute('title', '白棚 01 全身照')                # 作品能直接拿去当底图
        expect(st.locator('.sample')).to_have_count(1)
        st.locator('#home').click(); expect(self.box).to_be_hidden(); expect(page.locator('#lb')).to_be_visible(); self.assertTrue(page.url.endswith('#work'))

    def test_free_preview(self):
        page, st = self.page, self.st
        self.open('.hlinks [data-act=white]')
        st.locator('#ai').uncheck(); expect(st.locator('#shoot')).to_have_text('试拍'); expect(st.locator('#policy')).to_have_text('只保存构图与提示词，不发送图片')
        self.shoot(); expect(st.locator('#review')).to_be_visible(); expect(st.locator('#words')).to_contain_text('3:4 画幅，全身照')
        st.locator('#variants button').nth(1).click(); expect(st.locator('#words')).to_contain_text('拍下一瞬间')
        st.locator('#copy').click(); expect(st.locator('#toast')).to_have_text('提示词已复制')
        for button, name in (('#save', '01 全身照 构图.png'), ('#text', '01 全身照 提示词.txt')):
            with page.expect_download() as event:
                st.locator(button).click()
            self.assertEqual(event.value.suggested_filename, name); self.assertGreater(Path(event.value.path()).stat().st_size, 500)
        self.assertEqual(self.ai.calls, []); expect(page.locator('#galCnt')).to_have_text('')

    def test_pose_undo_and_library(self):
        page, st = self.page, self.st
        self.open(); st.locator('#poseMode').click(); expect(st.locator('.handle')).to_have_count(13)
        spot = lambda: st.locator('#ptlW').evaluate('b => b.style.left + b.style.top')
        page.wait_for_timeout(300); before, hand = spot(), st.locator('#ptlW').bounding_box(); x, y = hand['x'] + hand['width'] / 2, hand['y'] + hand['height'] / 2
        page.mouse.move(x, y); page.mouse.down(); page.mouse.move(x + 60, y - 120, steps=6); page.mouse.up(); page.wait_for_timeout(200)
        self.assertNotEqual(spot(), before)
        page.keyboard.press('Control+z'); page.wait_for_timeout(200); self.assertEqual(spot(), before)           # 按键要能送进白棚里
        st.locator('#redo').click(); st.locator('#stash').click(); expect(st.locator('#toast')).to_have_text('已收藏到姿势库')
        page.reload(); self.ready()                                                                              # 刷新后自动回到白棚
        st.locator('#poseMode').click(); st.locator('#saved').click(); expect(st.locator('#storage .row')).to_have_count(1)
        st.locator('#storage .row button').first.click(); page.wait_for_timeout(200); self.assertNotEqual(spot(), before)

    def test_back_keeps_everything(self):
        page, st = self.page, self.st
        self.open(); self.upload(); st.locator('#ai').uncheck(); self.shoot(); expect(st.locator('.sample')).to_have_count(1)
        page.go_back(); expect(self.box).to_be_hidden()
        self.assertEqual(page.evaluate("[document.querySelector('#home').inert, document.querySelector('.app').inert, document.querySelector('.ws').inert]"), [False, True, True])
        page.go_forward(); self.ready(); expect(st.locator('#sourceImage')).to_be_visible(); expect(st.locator('.sample')).to_have_count(1)
        self.assertEqual(page.evaluate("[document.querySelector('#home').inert, document.querySelector('.app').inert, document.querySelector('.ws').inert]"), [True, True, False])
        st.locator('#home').click(); expect(self.box).to_be_hidden(); page.click('.hcta'); expect(page.locator('html')).to_have_attribute('data-scene', 'work')
        page.go_back(); expect(page.locator('html')).to_have_attribute('data-scene', 'home'); expect(self.box).to_be_hidden()

    def test_shoot_in_background(self):
        page, st, ai = self.page, self.st, self.ai
        self.open(); self.upload(); ai.delay = 1.5; self.shoot(); expect(st.locator('#shoot')).to_have_text('生成中')
        st.locator('#home').click(); expect(page.locator('#htoast')).to_contain_text('白棚还在拍')
        page.evaluate("document.querySelector('#batchStop').click()")                   # 工作台里点停止，不能掐断白棚这一张
        expect(page.locator('#htoast')).to_have_text('白棚拍好一张，已放进「我的作品」', timeout=20000); expect(page.locator('#galCnt')).to_have_text('1')
        self.open(); self.result()                                                      # 回到白棚，成片已经在等着

    def test_no_key(self):
        page, st, ai = self.page, self.st, self.ai
        page.evaluate("localStorage['ccp-api'] = JSON.stringify({ key: '', base: '" + ai.base + "' })"); page.reload()
        self.open(); expect(st.locator('#status')).to_have_text('还没填 API Key'); self.upload(); self.shoot()
        expect(page.locator('#setModal')).to_be_visible(); self.assertEqual(ai.calls, [])
        top = page.evaluate("() => { const r = document.querySelector('#setModal .sheet').getBoundingClientRect(); return !!document.elementFromPoint(r.x + r.width / 2, r.y + 40).closest('#setModal'); }")
        self.assertTrue(top, '设置窗口被白棚挡住了')
        page.fill('#apiKey', 'new-key'); page.click('#setClose'); expect(st.locator('#status')).to_have_text('Nano Banana 2.1 已连接')
        expect(st.locator('#sourceImage')).to_be_visible(); self.shoot(); self.result(); self.assertEqual(ai.calls[0]['key'], 'new-key')
        st.locator('#result .close').click(); st.locator('#status').click(); expect(page.locator('#setModal')).to_be_visible()
        page.fill('#apiModel', 'my-image-model'); page.keyboard.press('Escape'); expect(page.locator('#setModal')).to_be_hidden()
        self.ready(); expect(st.locator('#status')).to_have_text('my-image-model 已连接'); expect(st.locator('#policy')).to_contain_text('可能计费')      # 换了模型就不敢报价

    def test_errors(self):
        st, ai = self.st, self.ai
        self.open(); self.upload(); said = st.locator('#resultStatus')
        google = lambda code, text: (code, {'error': {'message': text}})
        cases = [
            (google(429, 'You exceeded your current quota'), '接口返回 429。额度不足或请求频繁，稍后再试。'),
            (google(400, 'API key not valid. Please pass a valid API key.'), '接口返回 400。API Key 不对，请到「设置」里检查。'),
            (google(400, 'User location is not supported for the API use.'), '谷歌不支持现在网络所在的地区，要换个网络，或者在「设置」里换中转地址。'),
            (google(503, 'The model is overloaded.'), '接口返回 503。模型繁忙，请稍后再试。'),
            ((200, {'candidates': [{'finishReason': 'NO_IMAGE', 'content': {'parts': []}}]}), '模型没有返回图片（NO_IMAGE）。请检查底图与姿势，或稍后再试。'),
        ]
        for n, (answer, text) in enumerate(cases, 1):
            ai.reply = lambda _, answer=answer: answer
            self.shoot(); expect(said).to_have_text(text); expect(st.locator('#toast')).to_have_text(text + ' 构图已保留。')
            self.assertEqual(len(ai.calls), n, '失败了不能自己重试'); expect(st.locator('.sample')).to_have_count(n); expect(st.locator('.sample').first).to_contain_text('构图图')
        ai.reply = lambda n: None; self.shoot(); self.result(); expect(st.locator('.sample').first).to_contain_text('06 全身照 · 成片')

    def test_cannot_open(self):
        page = self.page
        say, again = self.box.locator('p'), self.box.locator('[data-ws=retry]')
        page.route(STUDIO, lambda route: route.fulfill(status=503, body='busy'))
        page.click('#rowHot [data-act=white]'); expect(say).to_have_text('白棚没下载下来（503），请稍后再试。')
        page.unroute(STUDIO); again.click(); self.ready()
        page.reload(); self.ready()
        page.route(STUDIO, lambda route: route.fulfill(status=200, content_type='text/html', body='<title>登录</title>'))
        page.reload(); expect(say).to_have_text('登录过期了，请重新登录。'); expect(again).to_have_text('重新登录')
        self.box.locator('[data-ws=close]').click(); expect(self.box).to_be_hidden(); expect(page.locator('#rowHot')).to_be_visible()

    def test_no_webgl(self):
        page = self.page
        self.context.add_init_script("const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...a) { return /webgl/.test(kind) ? null : get.call(this, kind, ...a); };")
        page.reload(); page.click('#rowHot [data-act=white]'); expect(self.box.locator('p')).to_contain_text('打不开三维画面')
        self.box.locator('[data-ws=close]').click(); expect(self.box).to_be_hidden()

    def test_sizes(self):
        page, st = self.page, self.st
        self.open(); self.upload()
        for w, h in ((1920, 1080), (1366, 768), (1180, 720), (1024, 768), (820, 1180), (390, 844), (360, 740)):
            page.set_viewport_size({'width': w, 'height': h}); page.wait_for_timeout(250)
            over = st.locator('body').evaluate("b => { const h = document.querySelector('header'), last = h.lastElementChild.getBoundingClientRect(); return [document.documentElement.scrollWidth - innerWidth, Math.round(last.right - h.getBoundingClientRect().right), h.scrollHeight - h.clientHeight]; }")
            self.assertLessEqual(max(over), 1, (w, h, over)); expect(st.locator('#home')).to_be_visible(); expect(st.locator('#shoot')).to_be_in_viewport()


if __name__ == '__main__':
    unittest.main(verbosity=2)
