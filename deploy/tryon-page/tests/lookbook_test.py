"""本地画册浏览器回归。仅测试使用 Python Playwright、Pillow 和本机 Chrome。"""

import io
import unittest
from pathlib import Path

from PIL import Image
from playwright.sync_api import expect, sync_playwright


SRC = Path(__file__).resolve().parent.parent / 'src'


def fixture():
    # 只加载真实画册、项目样式和读图、保存函数。作品数据在这个临时页面内生成。
    base = (SRC / 'base.html').read_text(encoding='utf8')
    css = base.split('<style>', 1)[1].split('</style>', 1)[0]
    css += (SRC / 'theme.css').read_text(encoding='utf8')
    css += (SRC / 'lookbook.css').read_text(encoding='utf8')
    js = '\n'.join(line for line in base.splitlines()
                   if line.startswith(('const $ = ', 'const mk = ', 'const loadImg = ')))
    js += '\nconst hosted = false;\n' + base[base.index('let dlNS = '):base.index('const blobToDataURL')]
    js += '\nconst G = {all: [], sel: new Set(), picking: false};\n'
    js += (SRC / 'lookbook.js').read_text(encoding='utf8')
    return f'''<!doctype html><meta charset="utf-8"><style>{css}</style>
    <div id="gallery"><button id="galPick">多选</button></div><script>{js}</script>'''


def photo(index, color):
    content = io.BytesIO()
    Image.new("RGB", (240, 360), color).save(content, "PNG")
    return {"name": f"look{index}.png", "mimeType": "image/png", "buffer": content.getvalue()}


class LookbookTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.driver = sync_playwright().start()
        cls.addClassCleanup(cls.driver.stop)
        cls.browser = cls.driver.chromium.launch(channel="chrome", headless=True)
        cls.addClassCleanup(cls.browser.close)
        cls.files = [photo(i, color) for i, color in enumerate(
            ['red', 'lime', 'blue', 'yellow', 'orange', 'purple', 'violet', 'gray', 'green', 'cyan'])]

    def setUp(self):
        self.page = page = self.browser.new_page(viewport={"width": 1280, "height": 720})
        self.addCleanup(page.close)
        self.errors = []
        page.on('pageerror', lambda error: self.errors.append(str(error)))
        page.set_default_timeout(3500)
        page.set_content(fixture())

    def tearDown(self):
        self.assertEqual(self.errors, [])

    def test_local_and_download(self):
        page = self.page
        page.click('#galBook')
        expect(page.locator('#bookExport')).to_be_disabled()
        page.set_input_files('#bookFiles', self.files[:4])
        expect(page.locator('#bookLayouts [aria-pressed=true]')).to_have_text('一大三小')
        page.locator('#bookThumbs button').nth(1).click()
        page.click('#bookMain')
        page.click('#bookNext')
        page.click('#bookPrev')
        page.click('#bookFill')
        expect(page.locator('#bookFocus')).to_be_visible()
        page.click('#bookFit')
        with page.expect_download() as result:
            page.click('#bookExport')
        with Image.open(result.value.path()) as jpg:
            self.assertEqual((jpg.format, jpg.size), ('JPEG', (1440, 1920)))
            for x, y, color in [(0, 0, (245, 244, 242)), (492, 960, (0, 255, 0)),
                                (1160, 352, (255, 0, 0)), (1160, 960, (0, 0, 255)),
                                (1160, 1568, (255, 255, 0))]:
                self.assertLess(max(abs(a-b) for a, b in zip(jpg.getpixel((x, y)), color)), 6)
        page.click('#bookLayouts [value=two]')
        expect(page.locator('#bookLayouts [aria-pressed=true]')).to_have_text('双排陈列')
        page.click('#bookRemove')
        expect(page.locator('#bookThumbs button')).to_have_count(3)
        page.keyboard.press('Escape')
        expect(page.locator('#lookbook')).to_have_count(0)

    def test_gallery_and_breakpoints(self):
        page = self.page
        page.evaluate("""async () => {
          G.picking = true;
          for (const [id, clothName] of [[1, '甲'], [2, '<b>乙</b>']])
            G.all.push({ id, clothName, res: await toBlob(mk(60, 90)) });
          G.sel = new Set([2, 1]);
          syncLookbookSelection();
        }""")
        page.click('#galBook')
        expect(page.locator('#bookCaption')).to_have_text('第 1 张 · <b>乙</b>')
        expect(page.locator('#bookLayouts')).to_have_text('双人并排')
        for w, h in [(1280, 720), (390, 844), (320, 568), (844, 390)]:
            page.set_viewport_size({'width': w, 'height': h})
            self.assertTrue(page.evaluate("""() => {
              const b = el => document.querySelector(el).getBoundingClientRect();
              const p = b('#bookCanvas'), s = b('.bk-stage'), c = document.querySelector('.bk-controls');
              return p.height > 0 && p.width > 0 && p.top >= s.top && p.left >= s.left &&
                p.bottom <= s.bottom && p.right <= s.right && Math.abs(p.width / p.height - .75) < .001 &&
                c.scrollWidth <= c.clientWidth && b('#bookClose').right <= innerWidth;
            }"""), (w, h))
        page.click('#bookClose')
        expect(page.locator('#lookbook')).to_have_count(0)
        self.assertTrue(page.evaluate("G.all.length === 2 && G.sel.size === 2"))

    def test_invalid_images_and_limits(self):
        page = self.page
        page.evaluate('openLookbook()')
        page.set_input_files('#bookFiles', self.files[:9])
        expect(page.locator('#bookLayouts [aria-pressed=true]')).to_have_text('九宫格')
        page.set_input_files('#bookFiles', self.files[:2])
        expect(page.locator('#bookMsg')).to_contain_text('最多 10 张')
        page.set_input_files('#bookFiles', [dict(self.files[-1], buffer=b'invalid image')])
        expect(page.locator('#bookMsg')).to_contain_text('图片读取失败')
        expect(page.locator('#bookThumbs button')).to_have_count(9)
        page.set_input_files('#bookFiles', self.files[-1:])
        expect(page.locator('#bookLayouts [aria-pressed=true]')).to_have_text('双排陈列')
        expect(page.locator('#bookAdd')).to_be_disabled()
        page.click('#bookLayouts [value=fold]')
        expect(page.locator('#bookLayouts [aria-pressed=true]')).to_have_text('双排折页')
        # 两排各五个画格，检查每格中心是否仍是原始顺序对应的颜色。
        pixels = page.locator('#bookCanvas').evaluate("""canvas => {
          const ctx = canvas.getContext('2d');
          return Array.from({length: 10}, (_, i) =>
            Array.from(ctx.getImageData(192 + i % 5 * 264, i < 5 ? 732 : 1188, 1, 1).data.slice(0, 3)));
        }""")
        for pixel, item in zip(pixels, self.files):
            with Image.open(io.BytesIO(item['buffer'])) as photo_image:
                self.assertEqual(tuple(pixel), photo_image.getpixel((0, 0)))
        page.click('#bookClose')
        expect(page.locator('#lookbook')).to_have_count(0)

    def test_close_during_decode_and_reopen(self):
        page = self.page
        page.evaluate("""async () => {
          const photo = await toBlob(mk(100, 100));
          const pending = openLookbook([photo, photo, photo, photo]);
          document.querySelector('#bookClose').click();
          await openLookbook([photo, photo]);
          await openLookbook([photo]);
          await pending;
        }""")
        expect(page.locator('#lookbook[open]')).to_have_count(1)
        expect(page.locator('#bookThumbs button')).to_have_count(2)
        expect(page.locator('#bookExport')).to_be_enabled()
        page.keyboard.press('Escape')
        expect(page.locator('#lookbook')).to_have_count(0)


if __name__ == '__main__':
    unittest.main()
