"""本地整页回归。先生成 enhanced.html，再运行 python tests/studio_ui.py。"""

import json
import runpy
import threading
import unittest
from pathlib import Path
from zipfile import ZipFile

from PIL import Image, ImageChops, ImageStat
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
FILES = ROOT / 'skills/files'


def difference(a, b):
    # 缩小后比对画面，容许浏览器和 Pillow 的缩放与 JPG 编码差异。
    diff = ImageChops.difference(a.resize((40, 56)), b.resize((40, 56)))
    return max(ImageStat.Stat(diff).mean)


class StudioUI(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        server = runpy.run_path(str(ROOT / 'preview.py'))['server']()
        threading.Thread(target=server.serve_forever, daemon=True).start()
        cls.addClassCleanup(server.server_close)
        cls.addClassCleanup(server.shutdown)
        cls.origin = f'http://127.0.0.1:{server.server_port}/'
        pw = sync_playwright().start()
        cls.addClassCleanup(pw.stop)
        cls.browser = pw.chromium.launch(channel='chrome', headless=True,
                                         args=['--disable-background-networking'])
        cls.addClassCleanup(cls.browser.close)

    def setUp(self):
        context = self.browser.new_context(service_workers='block', viewport={'width': 1440, 'height': 900})
        self.addCleanup(context.close)
        self.errors = []

        def local_only(route):
            req = route.request
            if req.method == 'GET' and req.url.startswith((self.origin, 'blob:', 'data:')):
                return route.continue_()
            self.errors.append(f'阻止了非本地预览请求 {req.method} {req.resource_type}')
            route.abort()

        context.route('**/*', local_only)
        self.page = context.new_page()
        self.page.on('pageerror', lambda error: self.errors.append(str(error)))
        self.page.goto(self.origin + 'enhanced.html')

    def tearDown(self):
        self.assertEqual(self.errors, [])

    def download(self, selector):
        with self.page.expect_download() as event:
            self.page.click(selector)
        return event.value

    def test_skills(self):
        page = self.page
        skills = json.loads((ROOT / 'skills/index.json').read_text(encoding='utf8'))['skills']
        cases = set()
        for group in ('tool', 'layout'):
            page.click(f'#studioGroups [data-group="{group}"]')
            row = page.locator(f'[data-skrow="{group}"]')
            expect(row.locator('[data-skill]:visible')).to_have_count(3)
            for skill in (s for s in skills if s['group'] == group):
                row.locator(f'[data-skill="{skill["id"]}"]').click()
                expect(page.locator('#skmT')).to_have_text(skill['name'])
                zipfile = self.download('#skmDl')
                self.assertEqual(zipfile.suggested_filename, skill['file'])
                self.assertTrue(zipfile.path().read_bytes() == (FILES / skill['file']).read_bytes())
                with ZipFile(zipfile.path()) as bundle:
                    self.assertIsNone(bundle.testzip())
                    self.assertIn(skill['folder'] + '/SKILL.md', bundle.namelist())
                thumbs = page.locator('#skmCaseRow [data-case]')
                expect(thumbs).to_have_count(len(skill['cases']))
                for i, case in enumerate(skill['cases']):
                    thumbs.nth(i).click()
                    image = page.locator('dialog.studio .st-hero')
                    expect(image).to_be_visible()
                    self.assertEqual(image.evaluate('async img => {await img.decode(); return img.src}'),
                                     self.origin + 'skills/' + case['image'])
                    cases.add(case['image'])
                    page.click('dialog.studio .st-close')
                page.click('#skmX')
        self.assertEqual(len(skills), 6)
        self.assertEqual(len(cases), 5)

    def test_templates(self):
        page = self.page
        for kind, button, output in (('fidelity', '#fdSource', '#fdOriginal'),
                                     ('casting', '#stOriginal', '.st-raw')):
            page.click(f'#studioRow [data-studio="{kind}"]')
            page.click(button)
            raw = page.locator(output)
            expect(raw).to_be_visible()
            text = raw.input_value() if kind == 'fidelity' else raw.text_content()
            original = (FILES / 'studio' / (kind + '.txt')).read_text(encoding='utf-8-sig')
            self.assertTrue(text.replace('\r\n', '\n') == original, f'{kind} 原模板内容不符')
            if kind == 'fidelity':
                page.click('#fdClose')
            else:
                page.locator('.st-close').last.click()
                expect(raw).to_have_count(0)
                page.click('.st-close')

    def test_gallery(self):
        page = self.page
        page.click('#home [data-act="sample"]')
        expect(page.locator('#next3')).to_be_enabled(timeout=60000)
        page.click('#next3')
        originals = []
        for n, filename in enumerate(('c01-fit.jpg', 'm27.jpg'), 1):
            if n > 1:
                page.click('[data-go="4"]')
            expect(page.locator('label:has(#fileAI)')).to_be_visible()
            page.set_input_files('#fileAI', ROOT / 'samples/demo' / filename)
            expect(page.locator('#galCnt')).to_have_text(str(n), timeout=15000)
            page.click('#btnSet')
            originals.append(self.download('#btnJpg').path().read_bytes())
            page.click('#setClose')

        page.click('#btnGallery')
        entries = page.locator('#galGrid [data-gopen]')
        expect(entries).to_have_count(2)
        # 按与列表相反的顺序下载作品原图，作为画册比对的基准。
        results = []
        for i in (1, 0):
            entries.nth(i).click()
            saved = self.download('#lbDl').path()
            self.assertTrue(saved.read_bytes() == originals[len(results)], '作品与工作台成片不一致')
            with Image.open(saved) as image:
                results.append(image.convert('RGB'))
            page.click('#lbFilm')
            expect(page.locator('.st-photo img')).to_be_visible()
            self.assertTrue(page.evaluate("""async () => {
                const [a, b] = await Promise.all(['#lbRes', '.st-photo img'].map(async selector => {
                    const img = document.querySelector(selector);
                    await img.decode();
                    return new Uint8Array(await (await fetch(img.src)).arrayBuffer());
                }));
                return a.length === b.length && a.every((value, i) => value === b[i]);
            }"""), '视频分镜引用了不同的图片')
            page.click('dialog.studio .st-close')
            page.click('#lbClose')
        self.assertGreater(difference(*results), 5, '两件作品无法区分')

        page.click('#galPick')
        for i, layout in enumerate(('单幅', '双人并排')):
            entries.nth(1 - i).click()
            page.click('#galBook')
            expect(page.locator('#bookThumbs button')).to_have_count(i + 1)
            expect(page.locator('#bookLayouts [aria-pressed=true]')).to_have_text(layout)
            with Image.open(self.download('#bookExport').path()) as book:
                self.assertEqual((book.format, book.size), ('JPEG', (1440, 1920)))
                width = 1320 if i == 0 else 648
                for j, result in enumerate(results[:i + 1]):
                    scale = min(width / result.width, 1800 / result.height)
                    x, y = 60 + j * (width + 24) + width / 2, 960
                    dx, dy = result.width * scale / 2, result.height * scale / 2
                    slot = book.crop((x - dx, y - dy, x + dx, y + dy))
                    self.assertLess(difference(slot, result), 4, f'{layout} 第 {j+1} 张与所选图片不符')
                    self.assertLess(difference(slot, result), difference(slot, results[1 - j]) / 2)
            page.click('#bookClose')


if __name__ == '__main__':
    unittest.main(verbosity=2)
