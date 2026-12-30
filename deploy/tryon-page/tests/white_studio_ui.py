"""摄影棚的整页测试。先生成 enhanced.html，再运行 python tests/white_studio_ui.py。

AI 接口是本机假的：生图返回 samples/white-studio/ 里的示例成片，推算场景和排镜头返回下面写死的内容，不联网、不花钱。
"""

import base64
import io
import json
import re
import runpy
import threading
import time
import unittest
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from PIL import Image
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SAMPLE = ROOT / 'samples/white-studio'
PHOTO = SAMPLE / 'card-photo.webp'
STUDIO = '**/samples/white-studio/index.html'


def frame(name, size, start, height, lens, aim, model, action, **more):
    return {'name': name, 'idea': f'{name}的理由', 'size': size, 'from': start, 'height': height, 'lens': lens, 'aim': aim, 'place': 0, 'item': '', 'model': model, 'frame': '干净', 'action': action, 'mood': '嘴唇放松', 'touch': '呢料的绒毛', 'show': '版型', **more}


WHITE = {'concept': '利落与松弛', 'shots': [
    frame('全身正面', 'full', 0, 1, 70, 'body', {'turn': 0, 'pose': 'stand', 'left': 'pocket', 'right': 'down', 'look': 'camera'}, '左手插进裤袋，右手自然垂下'),
    frame('低机位迈步', 'full', 330, .35, 30, 'body', {'turn': 330, 'pose': 'walk'}, '向前迈一大步'),
    frame('方凳侧坐', 'full', 25, 1.1, 60, 'body', {'turn': 60, 'pose': 'sit', 'legs': 'cross', 'left': 'knee', 'right': 'thigh'}, '侧坐在白色方凳上，二郎腿'),
    frame('背影', 'mid', 180, 1.4, 85, 'waist', {'turn': 0, 'pose': 'stand', 'left': 'waist', 'right': 'down'}, '背对镜头，左手叉腰'),
    frame('靠台', 'half', 15, 1.5, 85, 'chest', {'turn': 10, 'pose': 'lean', 'left': 'fold', 'right': 'fold'}, '背靠着白色高台，双臂抱在胸前'),
    frame('领口', 'detail', 350, 1.45, 105, 'neck', {'turn': 0, 'pose': 'stand', 'left': 'collar', 'right': 'down'}, '左手捉住翻领，右腿微曲')]}
ROOM = {'concept': '安静的午后', 'shots': [
    frame('远景', 'far', 330, 1.3, 28, 'body', {'x': .5, 'y': -.6, 'turn': 0, 'pose': 'walk'}, '往窗边走'),
    frame('坐木凳', 'full', 340, 1, 50, 'body', {'x': 1.6, 'y': .8, 'turn': 340, 'pose': 'sit', 'left': 'knee', 'right': 'thigh'}, '坐在木凳上'),
    frame('扶着长桌', 'mid', 0, 1.3, 50, 'waist', {'x': .55, 'y': -2, 'turn': 0, 'pose': 'stand', 'left': '长桌', 'right': 'pocket'}, '左手扶着长桌'),
    frame('背影', 'mid', 180, 1.4, 50, 'waist', {'x': 0, 'y': -1.5, 'turn': 0, 'pose': 'stand'}, '背对镜头站着'),
    frame('一只凳子', 'half', 0, 1, 50, 'item', {'x': -1, 'y': 0, 'turn': 0, 'pose': 'stand'}, '没有人', item='木凳'),
    frame('侧脸', 'close', 80, 1.55, 85, 'face', {'x': 0, 'y': -1, 'turn': 40, 'pose': 'stand', 'left': 'collar', 'look': 60}, '左手捉着领口')]}
wall = lambda name, color: {'name': name, 'color': color}
SURVEY = {
    'title': '白色影棚', 'kind': 'studio', 'room': {'width': 6, 'depth': 7, 'height': 3, 'toLeft': 3, 'toBack': 1.5}, 'floor': wall('水泥地', '#8a8a88'), 'ceiling': wall('白顶', '#f0f0f0'),
    'walls': {'back': wall('白墙', '#e8e6e1'), 'front': wall('灰砖墙', '#7a7672'), 'left': wall('木板墙', '#a07850'), 'right': wall('白墙', '#e0ded8')},
    'openings': [{'wall': 'left', 'kind': 'window', 'name': '落地窗', 'center': 0, 'width': 2, 'height': 2.4, 'bottom': 0, 'light': True, 'color': '#ffffff'}],
    'items': [{'name': '木凳', 'look': '实木圆凳', 'shape': 'round', 'x': 1.6, 'y': .8, 'width': .4, 'depth': .4, 'height': .45, 'bottom': 0, 'rotate': 0, 'color': '#996633', 'seen': True},
              {'name': '长桌', 'look': '胡桃木长桌', 'shape': 'box', 'x': 1.6, 'y': -2, 'width': 1.6, 'depth': .7, 'height': .8, 'bottom': 0, 'rotate': 0, 'color': '#704830', 'seen': False}],
    'light': {'azimuth': 270, 'elevation': 30, 'quality': 'soft', 'name': '左侧落地窗的天光'}, 'camera': {'distance': 3, 'height': 1.3, 'lens': 50, 'azimuth': 0},
    'subject': {'person': '二十多岁女性，黑色短发', 'height': 1.72, 'facing': 0, 'pose': '站立', 'garments': [{'name': '灰色西装', 'detail': '双排六粒扣'}, {'name': '黑皮鞋', 'detail': ''}], 'props': ''},
    'look': {'mood': '安静', 'grade': '低对比', 'palette': ['#111111']}, 'boxes': {'face': [100, 450, 200, 550], 'person': [80, 300, 950, 700]}, 'guess': '凭影子推的'}


class FakeAI:
    """reply(第几次) 返回 (状态码, 回应内容)；None 就照常回答。most 是同时在跑的请求最多有几个。"""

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
                parts = body['contents'][0]['parts']
                outer.calls.append({'path': self.path, 'key': self.headers.get('x-goog-api-key'), 'body': body, 'text': parts[-1].get('text', ''), 'pics': [p['inline_data']['mime_type'] for p in parts if 'inline_data' in p]})
                n = len(outer.calls); outer.now += 1; outer.most = max(outer.most, outer.now)
                time.sleep(outer.delay); outer.now -= 1
                special = outer.reply(n)
                if special:
                    return self.send(special[0], json.dumps(special[1]).encode())
                self.send(200, json.dumps({'candidates': [{'content': {'parts': [outer.answer(body, parts)]}}]}).encode())

        self.server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.base = f'http://127.0.0.1:{self.server.server_port}'

    def reset(self):
        self.calls, self.delay, self.reply, self.now, self.most = [], .02, lambda n: None, 0, 0

    @staticmethod
    def answer(body, parts):
        cfg, text = body.get('generationConfig', {}), parts[-1].get('text', '')
        if cfg.get('responseMimeType') == 'application/json':
            return {'text': json.dumps(SURVEY if 'toLeft' in text else WHITE if '纯白无缝影棚' in text else ROOM, ensure_ascii=False)}
        if cfg.get('imageConfig', {}).get('aspectRatio') == '21:9':                      # 画实景：把送来的白模原样还回去，就是完全照着房间结构画的
            white = next(p['inline_data'] for p in parts if 'inline_data' in p)
            return {'inlineData': {'mimeType': white['mime_type'], 'data': white['data']}}
        return {'inlineData': {'mimeType': 'image/webp', 'data': base64.b64encode(PHOTO.read_bytes()).decode()}}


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
        expect(self.st.locator('#strip button')).to_have_count(14)

    def upload(self, file=PHOTO):
        self.st.locator('#file').set_input_files(str(file))
        expect(self.st.locator('#sourceImage')).to_be_visible()

    def shoot(self):
        self.st.locator('#shoot').click()

    def result(self):
        expect(self.st.locator('#result')).to_be_visible(timeout=20000)

    def do(self, name):
        self.st.locator(f'[data-do={name}]').click()

    def go(self, place):
        self.st.locator(f'#place [data-v={place}]').click()

    def direct(self, n=6):
        self.do('direct'); expect(self.st.locator('.cell')).to_have_count(n, timeout=20000)

    def shoot_all(self, n=6):
        self.do('shoot'); expect(self.st.locator('.cell img')).to_have_count(n, timeout=30000); expect(self.st.locator('[data-do=stop]')).to_have_count(0)

    def build(self):
        self.go('room'); self.do('build'); expect(self.st.locator('#roomDlg')).to_be_visible(timeout=40000)

    def toast(self, text):
        expect(self.st.locator('#toast')).to_have_text(text, timeout=20000)

    # ---- 用例 ----
    def test_shoot_and_save(self):
        page, st, ai = self.page, self.st, self.ai
        self.open()
        expect(st.locator('#status')).to_have_text('Nano Banana 2.1 已连接')
        expect(st.locator('#policy')).to_have_text('拍摄时发送两张图至 127.0.0.1，约 0.4 元')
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
        st.locator('#home').click(); expect(page.locator('#htoast')).to_contain_text('摄影棚还在拍')
        page.evaluate("document.querySelector('#batchStop').click()")                   # 工作台里点停止，不能掐断白棚这一张
        expect(page.locator('#htoast')).to_have_text('摄影棚拍好一张，已放进「我的作品」', timeout=20000); expect(page.locator('#galCnt')).to_have_text('1')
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
        self.ready(); expect(st.locator('#status')).to_have_text('my-image-model 已连接'); expect(st.locator('#policy')).to_contain_text('按你的接口计费')      # 换了模型就不敢报价

    def test_errors(self):
        st, ai = self.st, self.ai
        self.open(); self.upload(); said = st.locator('#resultStatus')
        google = lambda code, text: (code, {'error': {'message': text}})
        cases = [
            (google(429, 'You exceeded your current quota'), '接口返回 429。额度不足或请求频繁，稍后再试。'),
            (google(400, 'API key not valid. Please pass a valid API key.'), '接口返回 400。API Key 不对，请到「设置」里检查。'),
            (google(400, 'User location is not supported for the API use.'), '谷歌不支持现在网络所在的地区，要换个网络，或者在「设置」里换中转地址。'),
            (google(503, 'The model is overloaded.'), '接口返回 503。模型繁忙，请稍后再试。'),
            ((200, {'candidates': [{'finishReason': 'NO_IMAGE', 'content': {'parts': []}}]}), '模型没有返回图片（NO_IMAGE）。请检查主图与姿势，或稍后再试。'),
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
        page.click('#rowHot [data-act=white]'); expect(say).to_have_text('摄影棚没下载下来（503），请稍后再试。')
        page.unroute(STUDIO); again.click(); self.ready()
        page.reload(); self.ready()
        page.route(STUDIO, lambda route: route.fulfill(status=200, content_type='text/html', body='<title>登录</title>'))
        page.reload(); expect(say).to_have_text('登录过期了，请重新登录。'); expect(again).to_have_text('重新登录')
        self.box.locator('[data-ws=close]').click(); expect(self.box).to_be_hidden(); expect(page.locator('#rowHot')).to_be_visible()

    # ---- 成套拍 ----
    def test_white_set(self):
        page, st, ai = self.page, self.st, self.ai
        self.open(); self.upload(); st.locator('#theme').fill('周末听唱片'); self.direct()
        self.assertEqual(len(ai.calls), 1); ask = ai.calls[0]
        self.assertIn('gemini-3.8-flash', ask['path']); self.assertIn('客户给的主题：周末听唱片', ask['text']); self.assertEqual(ask['pics'], ['image/jpeg'])
        expect(st.locator('#nowName')).to_have_text('全身正面'); expect(st.locator('#action')).to_have_value('左手插进裤袋，右手自然垂下')      # 界面上说的是模特自己的左右
        ai.delay = .3; self.shoot_all(); shots = ai.calls[1:]
        self.assertEqual((len(shots), ai.most), (6, 3), '同时最多拍 3 张'); self.assertTrue(all(len(c['pics']) == 2 for c in shots)); expect(page.locator('#galCnt')).to_have_text('6')
        text = lambda word: next(c['text'] for c in shots if word in c['text'])
        self.assertIn('画面右侧的手插进裤袋，画面左侧的手自然垂下', text('插进裤袋')); self.assertIn('画面左侧的手叉腰', text('背对镜头'))        # 发出去换成画面上的左右，背影正好反过来
        self.assertIn('除了人坐着的那只白色方凳', text('二郎腿')); self.assertRegex(text('捉住翻领'), r'特写，画面从上到下只有 \d+ 厘米'); self.assertNotIn('右腿', text('捉住翻领')); self.assertNotIn('腿微曲', text('捉住翻领'))

        with page.expect_download() as event:
            self.do('zip')
        self.assertEqual(event.value.suggested_filename, '白棚_6张.zip')
        with zipfile.ZipFile(event.value.path()) as z:
            self.assertEqual(sorted(z.namelist()), sorted([f'成片/{i + 1:02d}_{s["name"]}.webp' for i, s in enumerate(WHITE['shots'])] + ['分镜表.txt']))
            sheet = z.read('分镜表.txt').decode('utf-8-sig'); self.assertIn('白棚｜利落与松弛', sheet); self.assertNotRegex(sheet, 'undefined|NaN')
        self.do('album'); expect(page.locator('dialog[open]')).to_be_visible(); page.keyboard.press('Escape'); expect(page.locator('dialog[open]')).to_have_count(0)
        page.reload(); self.ready(); expect(st.locator('.cell img')).to_have_count(6, timeout=20000); expect(st.locator('#sourceImage')).to_be_visible(); self.assertEqual(len(ai.calls), 7, '刷新不能再花钱')

    def test_room_set(self):
        page, st, ai = self.page, self.st, self.ai
        self.open(); self.upload(); self.go('room'); expect(st.locator('#heroView')).to_be_visible(); expect(st.locator('[data-do=direct]')).to_have_count(0)      # 场景还没有，先生成
        st.locator('#scene').fill('左边是落地窗'); self.build()
        survey, pano = ai.calls; self.assertIn('左边是落地窗', survey['text']); self.assertIn('左边是落地窗', pano['text'], '写的描述两步都要带上')
        self.assertEqual(pano['body']['generationConfig']['imageConfig'], {'aspectRatio': '21:9', 'imageSize': '2K'}); self.assertEqual(pano['pics'], ['image/png', 'image/jpeg'])
        expect(st.locator('#roomName')).to_have_text('白色影棚'); expect(st.locator('#roomBad')).to_be_hidden(); expect(st.locator('#wear')).to_have_value('灰色西装：双排六粒扣\n黑皮鞋')
        st.locator('#wear').fill('灰色西装：双排六粒扣\n黑皮鞋\n银色项链'); st.locator('#roomDlg .close').click()
        self.direct(); self.assertEqual(ai.calls[2]['pics'], ['image/jpeg'] * 2); self.assertIn('长桌（胡桃木长桌）', ai.calls[2]['text'])
        expect(st.locator('#plan [data-cam]')).to_have_count(6); self.shoot_all(); shots = ai.calls[3:]; self.assertEqual(len(shots), 6)
        for c in shots:
            self.assertNotRegex(c['text'], 'undefined|NaN|\\[object'); self.assertGreaterEqual(len(c['pics']), 4); self.assertIn('银色项链', c['text'], '改过的衣服要马上生效')
        text = lambda word: next(c['text'] for c in shots if word in c['text'])
        self.assertIn('画面右侧的手扶着长桌', text('扶着长桌')); self.assertIn('画面里没有人', text('画面对准木凳')); self.assertRegex(text('近景，'), r'只有 \d+ 厘米')
        with page.expect_download() as event:
            self.do('zip')
        with zipfile.ZipFile(event.value.path()) as z:
            self.assertTrue({'场景/平面图.png', '场景/完整场景.png', '分镜表.txt'} <= set(z.namelist()), z.namelist()); self.assertGreater(Image.open(io.BytesIO(z.read('场景/平面图.png'))).width, 1000)

        self.go('white'); expect(st.locator('.cell')).to_have_count(0); self.go('room'); expect(st.locator('.cell img')).to_have_count(6)          # 两处各存各的
        page.reload(); self.ready(); expect(st.locator('.cell img')).to_have_count(6, timeout=30000); expect(st.locator('.place b')).to_have_text('白色影棚'); self.assertEqual(len(ai.calls), 9)

    def test_room_not_matching(self):
        st, ai = self.st, self.ai; plain = io.BytesIO(); Image.new('RGB', (1536, 658), (200, 198, 190)).save(plain, 'PNG')
        ai.reply = lambda n: (200, {'candidates': [{'content': {'parts': [{'inlineData': {'mimeType': 'image/png', 'data': base64.b64encode(plain.getvalue()).decode()}}]}}]}) if n == 2 else None
        self.open(); self.upload(); self.build(); expect(st.locator('#roomBad')).to_be_visible()                          # 实景没照着白模画：要说出来，不能闷头往下拍
        st.locator('#repaint').click(); expect(st.locator('#roomBad')).to_be_hidden(); expect(st.locator('#roomDlg')).to_be_visible(timeout=40000)
        expect(st.locator('#roomBad')).to_be_hidden(); self.assertEqual(len(ai.calls), 3, '只重画实景，房间不重新推算')

    def test_set_errors(self):
        st, ai = self.st, self.ai
        few = (200, {'candidates': [{'content': {'parts': [{'text': json.dumps({'shots': WHITE['shots'][:2]}, ensure_ascii=False)}]}}]})
        ai.reply = lambda n: few if n == 1 else (503, {'error': {'message': 'overloaded'}}) if n == 5 else None
        self.open(); self.upload(); self.do('direct'); expect(st.locator('.bad')).to_have_text('AI 只排出 2 个镜头，少于要求的 6 个，请重新排一次。'); expect(st.locator('.cell')).to_have_count(0); self.assertEqual(len(ai.calls), 1)
        self.direct(); self.do('shoot'); expect(st.locator('.cell img')).to_have_count(5, timeout=30000); expect(st.locator('.cell.fail')).to_have_count(1); expect(st.locator('#toast')).to_contain_text('张没拍成：接口返回 503')
        self.assertEqual(len(ai.calls), 8, '失败了不能自己重试'); expect(st.locator('[data-do=shoot]')).to_have_text('拍完剩下 1 张'); self.shoot_all(); self.assertEqual(len(ai.calls), 9)

    def test_set_stop(self):
        page, st, ai = self.page, self.st, self.ai
        self.open(); self.upload(); self.direct(); ai.delay = 2; self.do('shoot'); expect(st.locator('.cell.doing')).to_have_count(3); expect(st.locator('.cell.wait')).to_have_count(3)
        self.do('stop'); expect(st.locator('.cell.doing, .cell.wait')).to_have_count(0); page.wait_for_timeout(2500)
        self.assertEqual(len(ai.calls), 4, '点过停止，排队的不能再发'); expect(st.locator('.cell img')).to_have_count(0); expect(st.locator('[data-do=shoot]')).to_have_text('拍这 6 张')

    def test_retake_and_fix(self):
        page, st, ai = self.page, self.st, self.ai
        self.open(); self.upload(); self.direct(); self.shoot_all(); st.locator('.cell').nth(3).click(); expect(st.locator('#shot')).to_be_visible(); expect(st.locator('#fix')).to_be_disabled()
        top = lambda: st.locator('#shown').evaluate("async i => { await i.decode(); const c = Object.assign(document.createElement('canvas'), { width: 60, height: 80 }), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(i, 0, 0, 60, 80); return [...x.getImageData(0, 0, 60, 12).data]; }")
        before, box = top(), st.locator('#shot').bounding_box(); at = lambda x, y: (box['x'] + box['width'] * x, box['y'] + box['height'] * y)
        page.mouse.move(*at(.4, .4)); page.mouse.down(); page.mouse.move(*at(.6, .55), steps=5); page.mouse.up(); st.locator('#want').fill('手指画自然一点'); st.locator('#fix').click()
        self.toast('重画好了，框外的画面没有动'); self.assertIn('按这个要求精修图1：手指画自然一点', ai.calls[-1]['text']); self.assertEqual(len(ai.calls[-1]['pics']), 2)
        self.assertLess(max(abs(a - b) for a, b in zip(before, top())), 8, '框外的画面变了'); expect(page.locator('#galCnt')).to_have_text('7')
        st.locator('#unfix').click(); expect(st.locator('#unfix')).to_be_hidden()
        st.locator('#againText').fill('手放低一点'); n = len(ai.calls); st.locator('#retake').click(); expect(page.locator('#galCnt')).to_have_text('8', timeout=20000); self.assertEqual(len(ai.calls), n + 1); self.assertIn('上一张不满意的地方：手放低一点', ai.calls[-1]['text'])

    def test_edit_and_restore(self):
        page, st = self.page, self.st
        self.open(); self.upload(); self.direct(); st.locator('#action').fill('双手背到身后'); expect(st.locator('#undoAI')).to_be_visible(); st.locator('.cell').nth(1).click(); expect(st.locator('#nowName')).to_have_text('低机位迈步')
        st.locator('.cell').nth(0).click(); expect(st.locator('#action')).to_have_value('双手背到身后'); self.do('restore'); expect(st.locator('#action')).to_have_value('左手插进裤袋，右手自然垂下')
        st.locator('#strip button').nth(12).click(); st.locator('.cell').nth(1).click(); st.locator('.cell').nth(0).click(); expect(st.locator('#action')).to_have_value(re.compile('^(坐|靠|背靠|蹲)'))      # 换了姿势，AI 原来写的动作对不上了，要跟着改
        self.do('copy'); expect(st.locator('.cell')).to_have_count(7); self.do('drop'); expect(st.locator('.cell')).to_have_count(6); self.do('add'); expect(st.locator('.cell')).to_have_count(7); self.assertEqual(len(self.ai.calls), 1)

    def test_new_hero_asks_first(self):
        page, st = self.page, self.st
        self.open(); self.upload(); self.direct(); st.locator('#file').set_input_files(str(SAMPLE / 'card-photo.webp')); expect(st.locator('#ask')).to_be_visible(); st.locator('#ask .close').click(); expect(st.locator('.cell')).to_have_count(6)
        st.locator('#file').set_input_files(str(SAMPLE / 'card-photo.webp')); st.locator('#askYes').click(); expect(st.locator('.cell')).to_have_count(0)
        page.reload(); self.ready(); page.wait_for_timeout(600); expect(st.locator('.cell')).to_have_count(0)

    def test_set_needs_key(self):
        page, st, ai = self.page, self.st, self.ai
        page.evaluate("localStorage['ccp-api'] = JSON.stringify({ key: '', base: '" + ai.base + "' })"); page.reload(); self.open()
        with page.expect_file_chooser():
            self.do('direct')
        self.upload(); self.do('direct'); expect(page.locator('#setModal')).to_be_visible(); self.assertEqual(ai.calls, [])

    def test_demo(self):
        page, st, ai = self.page, self.st, self.ai; words = '这是示例，换成自己的主图就能拍'
        page.evaluate("localStorage['ccp-api'] = JSON.stringify({ key: '', base: '" + ai.base + "' })"); page.reload()                        # 没填 Key 也能看
        self.open(); self.do('demo'); expect(st.locator('.cell img')).to_have_count(6, timeout=30000); expect(st.locator('.place b')).to_have_text('复古黑胶音乐室'); expect(st.locator('#shot')).to_be_visible()
        for place in ('white', 'room'):
            self.go(place); expect(st.locator('.cell img')).to_have_count(6); expect(st.locator('.head small')).to_have_text('示例，都是 AI 拍的')
            self.assertTrue(st.locator('#cells').evaluate('async b => { const all = [...b.querySelectorAll("img")]; await Promise.all(all.map(i => i.decode())); return all.every(i => i.naturalWidth > 500); }'))
            st.locator('.cell').nth(2).click(); st.locator('#cmp').click(); expect(st.locator('#hint')).to_have_text('左右拖动，对照取景和成片'); expect(st.locator('#retakeBox')).to_be_hidden()
            st.locator('#back').click(); expect(st.locator('#policy')).to_have_text(words); self.shoot(); self.toast(words)              # 按快门也不能花钱
        self.do('room'); expect(st.locator('#roomDlg')).to_be_visible(); expect(st.locator('#roomBad')).to_be_hidden(); expect(st.locator('#roomRedo')).to_be_hidden()
        expect(st.locator('#hint2')).to_be_visible(); expect(st.locator('#hint2')).to_have_value(re.compile('落地窗.*大镜子.*长木桌')); expect(st.locator('#hint2')).to_have_attribute('readonly', ''); st.locator('#roomDlg .close').click()      # 场景是照哪句描述生成的，要看得到
        with page.expect_download() as event:
            self.do('zip')
        self.assertEqual(event.value.suggested_filename, '复古黑胶音乐室_6张.zip')
        self.do('leave'); expect(st.locator('.cell')).to_have_count(0); expect(st.locator('#sourceImage')).to_be_hidden(); expect(st.locator('[data-do=demo]')).to_have_count(1)
        self.do('demo'); expect(st.locator('.cell img')).to_have_count(6, timeout=30000); page.reload(); self.ready(); page.wait_for_timeout(600); expect(st.locator('.cell')).to_have_count(0)      # 不往浏览器里存
        self.do('demo'); expect(st.locator('.cell img')).to_have_count(6, timeout=30000); self.upload(); expect(st.locator('.cell')).to_have_count(0); expect(st.locator('[data-do=direct]')).to_have_count(1)      # 换成自己的主图，直接换，不用问
        self.assertEqual(ai.calls, []); expect(page.locator('#galCnt')).to_have_text('')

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
