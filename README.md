# 柴柴网站（造物万象官网 + AI 试衣工作台）

本项目包含同一台阿里云杭州服务器（`115.29.229.53`）上的两块业务：**造物万象课程官网**与**AI 试衣工作台**。

## 目录结构

```text
柴柴网站/
├── AI试衣工作台.html            # 甲方 2026-12-05 原件（当前增强基线）
├── 使用说明.txt                 # 工作台用户说明
├── zaowu-wanxiang-site/        # 造物万象官网源码（部署到 /srv/zaowu/current）
│   ├── index.html              # 单页官网，案例入口为 /#cases
│   ├── app.js、hero.js         # 页面交互与首屏效果
│   └── d/、g/、i/、s/、v/       # 图片、动效素材与视频
└── deploy/                     # 部署配置、后台服务与发布脚本
    ├── nginx.conf              # 线上 Nginx 完整配置（/ 公开，/tryon/ 鉴权）
    ├── first-setup.sh          # 首次启站留档脚本
    ├── tryon-auth/             # 登录鉴权、管理后台、使用统计与 AI 代理计费服务（127.0.0.1:8790）
    │   ├── server.py           # 零依赖 Python 后台服务（SQLite 存 /var/lib/tryon-auth/tryon.db）
    │   ├── login.html          # /tryon/login 登录页成品，字体和图片嵌在里面（服务器上是 /srv/tryon-login/index.html，由 nginx 直接发）
    │   ├── login-src/          # 登录页源码：login.html + 字体 + 两张图，跑 build.py 拼成上面那份成品
    │   ├── admin.html          # /tryon/admin 管理员后台（使用统计 + 账号管理）
    │   ├── users.py            # 本地初始化账号哈希脚本（密钥输出至外部 key 目录）
    │   ├── install.sh          # 服务器安装/更新后台服务脚本
    │   └── tryon-auth.service  # systemd 服务定义
    └── tryon-page/             # AI 试衣工作台线上版源码与发布
        ├── src/                # 独立模块化源码
        │   ├── base.html       #   工作台主体（五步流程、衣柜、我的作品、设置）
        │   ├── features.css    #   增强功能样式
        │   ├── theme.css       #   工作台外观（浮动圆角面板、胶囊按钮、动效），盖在上面两份样式之后
        │   ├── home.html/.css/.js  # 首页（大标题、分类条、横向卡片、底部已选条、拖放照片）
        │   ├── retouch.js / headswap.js  # 回擦修边、换模特头
        │   └── white-studio.js / .css  # 摄影棚的外壳：开关、用学员的 Key 发请求、存进度、存进「我的作品」、首页卡片
        ├── white-studio/       # 摄影棚本体：甲方做的三维白棚，加上我们做的主图场景和成套拍，build.cjs 打包
        ├── assemble.py         # 零依赖拼装脚本：将 src/ 拼装为单文件 enhanced.html，并把 guide/ 拼成单文件 guide.html
        ├── enhanced.html       # 当前待发布页面（上传后重命名为 index.html）
        ├── guide/              # 教程源文件，界面截图都在 img/
        │   ├── guide.html      #   上手教程（网页版）
        │   ├── class.html/.css/.js  # 线下课讲义，A4 八页；class-teacher.html 是老师备课页
        │   ├── make_pdf.py     #   检查后输出教程、讲义、备课页的 PDF
        │   └── shoot_class.py  #   重拍讲义里的网站截图
        ├── guide.html          # 拼装出的上手教程（图片已嵌入的单个文件），发布到 /tryon/guide.html，也可直接发给学员；不进仓库
        ├── skills/             # 首页「创作工具」中的两组卡片
        │   ├── index.json      #   Skill 清单（名称、介绍、口令、所在分组），拼装时嵌进页面
        │   └── files/          #   下载包及私有案例、模板，不进仓库（见 .gitignore）
        ├── make-skill-assets.py # 把甲方给的 Skill 压缩包整理成统一结构，放进 skills/files/
        ├── samples/            # 新手示例人物与服装图
        │   ├── white-studio/   #   摄影棚的成品网页（由上面的 build.cjs 生成）、首页卡片的两张图，和 demo/ 里的一套示例（AI 生成的原创模特，可以公开）
        │   └── demo/           #   首页示例图（10 件衣服、39 位模特、39 位头像），由 make-demo-assets.py 生成；不进仓库（见 .gitignore）
        ├── make-demo-assets.py # 把「AI试衣_测试素材」里的学员练习素材和网络示例图缩小裁切成 samples/demo/（需要 Pillow）
        ├── fetch-vendor.mjs    # 从 npm / HF 拉取并校验本地识别引擎与模型到 vendor/
        ├── vendor/             # 本地化识别模型与 WASM（已由 .gitignore 排除大文件，保留 MANIFEST.txt）
        ├── upload.sh           # 校验 sha256 并上传 vendor 或新版本页面（含教程、示例图、Skill）到服务器
        └── legacy/             # 旧版补丁脚本与产物归档（build.py / enhance.py，切勿误发布）
```

## 日常构建与发布流程（AI 试衣工作台）

1. **下载/核对本地识别模型**（仅首次或换模型版本时需要）：
   ```bash
   cd deploy/tryon-page
   node fetch-vendor.mjs
   ```
2. **重新拼装线上版页面**：
   ```bash
   cd deploy/tryon-page
   python -I -X utf8 assemble.py
   ```
   产出为 `deploy/tryon-page/enhanced.html`（支持换衣保头自动回擦、第 5 步软边修边画笔、换模特头与可选两步角度校准、确认 Key 检测、历史照片、按账号隔离本地数据、国内优先识别模型、新手示例与费用估算、首页创作工具、商品清单导入、精准还原和画册排版、摄影棚、使用次数上报），同时产出上手教程 `deploy/tryon-page/guide.html`。拼装时会检查 Skill 清单和压缩包是否齐全，缺少资料时按下方「Skill 和站内创作工具」补齐。

   页面分两层，是同一个网页、不跳转：**首页**（网址不带 `#work`）和**工作台**（网址带 `#work`），浏览器后退键可来回。首页的示例图在 `samples/demo/`，文件名和 `src/home.js` 开头的清单一一对应；换示例素材时改 `make-demo-assets.py` 里的清单和 `home.js` 里的名称，再运行：
   ```bash
   python -I -X utf8 make-demo-assets.py
   ```
   示例素材有两个来源，都在仓库外的 `AI试衣_测试素材/` 下：`学员练习素材/`（甲方给的 ZARA 连衣裙和全身照）和 `网络示例图/`（免费图库下载的模特、头像、衣服，加 4 张品牌官网的白底模特图）。每张网络图的出处和许可记在 `网络示例图/来源.txt`；其中品牌官网图（ZARA、`u-` 开头的模特图）没有授权，只能内部演示，对外公开前要换掉。

   因为本仓库是公开的，`samples/demo/` 不提交（已写进 `.gitignore`）：换了电脑或重新拉代码后，要先跑一遍上面的命令把它生成出来，再做第 3 步，否则线上首页的示例图会是空的。

   `samples/`（含 `demo/`）、`guide.html` 和 `skills/`（清单 + 压缩包）都会在第 3 步随页面一起上传，逐个文件核对校验值。
3. **上传到服务器新版本目录**（在 Git Bash 中执行，不覆盖旧版，带哈希核对）：
   ```bash
   cd deploy/tryon-page
   bash upload.sh page 20261208-01
   ```
4. **原子切换线上版本**（确认 `/tryon/api/me` 返回 `401` 后在服务器执行）：
   ```bash
   ln -sfn /srv/tryon/releases/20261208-01 /srv/tryon/current.new && mv -Tf /srv/tryon/current.new /srv/tryon/current
   ```

## 上手教程

教学员申请自己的谷歌 API Key、开通付费、填进网站、出第一张图。源文件是 `deploy/tryon-page/guide/guide.html`，截图在旁边的 `img/`；`assemble.py` 把图片嵌进去，生成单个文件 `deploy/tryon-page/guide.html`：

- 随页面一起发布到 `/tryon/guide.html`（要登录才能看），首页导航、设置窗口和第 4 步填 Key 的卡片上都有入口；
- 这个文件也可以直接发给学员，双击就能看、不用联网（此时「打开工作台」指向写在文件里的线上地址，换域名后要改 `guide/guide.html` 里的地址并重新拼装）；页面里的「打印 / 存成 PDF」能存成 PDF，打印版会自动展开所有折叠内容、去掉按钮。

改教程时注意：

- 教程里用「」引的按钮名、「遇到提示怎么办」里引用的提示原话，要和页面上的一字不差；页面改了文案，这里跟着改。
- 费用估算用的单价和页面里的 `PRICE` 是同一组数，改价格两边一起改。
- 界面改版后重拍 `img/` 里对应的截图，文件名不变。首页两张和摄影棚四张（`white-*.jpg`）跑 `python -I -X utf8 guide/shoot_class.py guide` 就能重拍，不花钱；其余的用 1440 宽的窗口、不带真实信息的演示账号手动拍，截图里不要出现真的 Key。拍完要重新拼装。
- 谷歌那两步（申请 Key、开通付费）是手画的示意图，不是截图；谷歌改版后核对一遍步骤和英文按钮名，并更新页脚的「核对于某年某月」。
- 教程不写绕过地区限制的办法，只如实写前提条件。

### 线下课讲义

线下课教学员接 API 用，和网页教程是同样的 5 步、编号一致，每步占一页，可以打印出来跟着做。`guide/class.html` 是学员讲义（A4 八页），`guide/class-teacher.html` 是老师备课页（一页，不发给学员）。

- 网站上的按钮名和提示用 `<q>` 或 `data-ui` 标出来，出 PDF 时会自动和网站源码核对；浏览器、谷歌页面上的词加 `data-other`。
- 网站改版后跑 `python -I -X utf8 guide/shoot_class.py class` 重拍截图。账号、Key 和谷歌的回应都是假的，不花钱。
- 谷歌改版或调价时，讲义、备课页和网页教程三处一起改，并更新各自的「核对于某年某月」。

### 出 PDF

先跑 `assemble.py`，再跑 `python -I -X utf8 guide/make_pdf.py <输出文件夹>`（需要 Playwright、Chrome 和思源黑体）。它先检查图片、版面、页数、纸张大小和引用的按钮名，有一项不对就什么都不输出；通过后得到上手教程（网页和 PDF）、讲义 PDF、备课页 PDF。同名文件会被换掉，要留旧版先复制一份。

发给学员的成品在仓库外的 `AI试衣_上手教程/`，发账号和课前通知的文字模板也在那里。

## Skill 和站内创作工具

首页「创作工具」按「试衣准备」「成片创作」切换。两份原模板从「服装还原」「模特选角」进入，点击「查看原模板」。Skill 下载、安装口令和案例仍在详情中。选角、分镜和大片策划可以本地编辑导出，只有选择 AI 写作并确认才会用已配置的文字模型。官网下载由学员自己的 AI 助手完成，站内导入解压后的清单和图片。作品可多选排画册。

在 `deploy/tryon-page/` 下准备资料和验证本地版本，先准备原版 Skill 压缩包（含找参考图）和解压后的「时尚创作_5个Skill与2份模板」。本地已有完整资料时可以从第 3 步开始。

1. `python -I -X utf8 make-skill-assets.py "原压缩包目录"` 按清单定位每个 `<folder>/SKILL.md`，统一打包并逐文件核对。省略目录时使用原有默认目录。
2. `python -I -X utf8 make-studio-assets.py "解压后的资料目录"` 读取 01 至 05 各目录下的案例 PNG 和「提示词模板」中的两份 TXT。检测到版本冲突时停止，不覆盖已有资料。下载包、图片和模板只放在已忽略的 `skills/files/`，不要提交到公开仓库。
3. `python -I -X utf8 assemble.py` 检查清单、下载包、案例、模板并生成页面。示例图和识别模型按上文准备。
4. `python -I -X utf8 preview.py` 在本机打开工作台。仅提供静态资源，未启用线上登录或统计。用 Ctrl+C 停止。请用预览服务打开，双击 HTML 无法取得原模板、案例和压缩包。
5. `node --test tests/fidelity.test.cjs tests/sku-import.test.cjs tests/studio.test.cjs tests/studio-core.test.mjs` 验证本地规则、摄影棚的换算和模拟接口。已安装 Python Playwright 和 Chrome 时再运行 `python -I -X utf8 tests/lookbook_test.py -v`、`python -I -X utf8 tests/studio_ui.py -v` 和 `python -I -X utf8 tests/white_studio_ui.py -v`。

维护 `skills/index.json` 时，`group` 为 `tool`（试衣准备）或 `layout`（成片创作），`order` 按升序排列，空分组自动隐藏。`folder` 是包内目录，`file` 是下载文件名，`cover` 指定封面，`cases` 引用相对于 `skills/` 的图片。线上使用 HTTP，复制功能还应在 HTTP 非安全上下文中复测。

## 摄影棚

放一张主图，拍出一整套。由两个功能合成：甲方 2026-12-30 给的「白棚摄影室」（原件是仓库外的 `白棚摄影室_完整项目.zip`），和我们原来做的「套图裂变」。

- **在哪拍**：「白棚」是纯白背景。「主图场景」先根据主图和一段描述生成完整场景（文字模型推算房间 → 程序搭白模全景 → 生图模型画成实景），再走进去换机位拍。两边的镜头各存各的。
- **怎么拍**：可以让 AI 排一套（6、9、12 张），每个镜头都能改机位、姿势和文字，再一次拍完；也可以自己挑动作、摆相机，按一次快门出一张。成片可以整张重拍，或者框一小块重画。
- 花钱的请求都只由一次点击发起。失败只提示，不自动重试，也不换模型。同时最多拍 3 张。

源码在 `white-studio/`：

| 文件 | 管什么 |
| --- | --- |
| `scene.js`、`rig.js`、`prompt.js`、`presets.js` | 甲方的三维白模、关节、提示词和预设，一字未改 |
| `app.js`、`index.html` | 甲方的取景、摆姿、单张拍摄和界面，改了和网站、和成套拍相接的地方 |
| `set.js` | 成套的部分：生成场景、排镜头、拍一套、重拍、局部重画、存取、打包、示例 |
| `core.js` | 纯计算，不碰界面：房间、站位、机位、镜子、画面上的左右、发给 AI 的话 |
| `body.js`、`room.js` | 坐、靠、蹲、扶东西的假人；贴了全景的房间、白色方凳和台子 |
| `host.js` | 接头 |

网站这边是 `src/white-studio.js`。点开时才下载 `samples/white-studio/index.html`，装在一个 iframe 里（她的样式是写给整页的，混在一起会打架），两边只通过 `window.WhiteStudioHost` 交接。做到哪一步存在学员浏览器里（IndexedDB 的 `k` 仓，键名以 `studio` 开头，按账号分开），成片另存进「我的作品」。

生图和文字模型都跟着「设置」走，默认 `gemini-nano-banana-2.1`、1K。甲方原版写的 `gemini-3.1-flash-image` 已被谷歌标为弃用（2026-10-06），官方指定的接替型号就是 2.1。界面上的估价在 `src/white-studio.js` 的 `wsQuote`，是按 2026-12-30 真拍的账单定的。

`samples/white-studio/demo/` 是「先看一套示例」：`hero.webp` 主图、`pano.webp` 完整场景、`set.json` 推算结果和镜头表、`c1`…`c12.webp` 成片，文件名就是镜头编号。换示例时要一起换。

改了 `white-studio/` 里的源码要重新打包：把 `package.json`、`package-lock.json` 复制到仓库外的空文件夹，在那里跑 `npm ci --ignore-scripts`，再运行 `node white-studio/build.cjs <那个文件夹>`。`assemble.py` 会核对成品和源码是不是同一版，忘了打包会停下来提醒。改完跑 `tests/studio-core.test.mjs` 和 `tests/white_studio_ui.py`。

甲方发新版时：前四个文件直接换；`app.js`、`index.html` 对着 Git 里 2026-12-30 的原版看改过哪些地方，重做一遍，再重新打包、跑测试。

改提示词之前先看这几条，都是真拍试出来的：

- 发给 AI 的左右一律说「画面左侧、画面右侧」，写模特自己的左右手会画反。界面上仍说模特自己的左右。
- 近景、特写不提画面外的手脚和家具，提了 AI 就会退远拍。
- 主图手里有东西、这张用不到的，要写明不要画出来。
- 照镜子要写明左右不对调，否则镜子里外动作不一样。

## 使用统计

学员用自己的 Key 直连 AI，服务器看不到出图请求，所以数字是页面自己报上来的：每出一张图、每次打开 Skill 详情 / 下载 / 复制口令、Key 检测通过，页面往 `/tryon/gapi/tally` 报一条（只有类型、清晰度或 Skill 编号、张数，不含照片、提示词和 Key）。报不上去（断网、登录过期、后台还没更新）时先存在学员浏览器里，下次打开页面再补报，同一条不会记两次。

管理员在 `/tryon/admin` 的「使用统计」里看：每个账号出了多少张图（换衣服 / 换模特头 / 批量 / 摄影棚）、接没接好自己的 Key、每个 Skill 被打开、下载、复制口令各多少次，可以按今天、近 7 天、本月、全部或自选日期筛选，也能导出表格。这是使用情况，不是账单：学员在别处用同一把 Key、或者把 Skill 装好后在自己的 AI 助手里用了多少次，这里看不到。

这部分在后台服务里。更新后台用 `deploy/tryon-auth/install.sh`：会重启登录服务几秒，并在数据库里新建一张 `events` 表，不动原有的表。后台没更新之前页面照常能用，只是次数先存在学员浏览器里，后台更新后自动补报。

摄影棚上报时沿用最早「套图裂变」的内部编号 `campaign`，所以旧的「套图裂变」「白棚摄影室」出的图，都算在「摄影棚」这一列。生成完整场景和局部重画也各算一张。

例外：往 `server.py` 的 `TALLY_KINDS` 里加新类型时（比如当初的 `campaign`），要先更新后台、再发页面。旧后台遇到不认识的类型会回「收到」但不记，页面以为报上了就不再补报，这段时间的次数就没了。

## 只更新登录页

源码是 `deploy/tryon-auth/login-src/login.html`，改完跑 `python -I -X utf8 deploy/tryon-auth/login-src/build.py`，把字体和两张图嵌进去，得到成品 `deploy/tryon-auth/login.html`（不要直接改成品，下次拼装会盖掉）。改了页面上的字要带 `--assets` 重做一次字体，否则新字会变成系统字体。

成品是一个独立的静态文件，更新时不用重装、也不用重启后台服务：先把服务器上现有的 `/srv/tryon-login/index.html` 复制一份留底（如 `index.html.bak-年月日`），再把新文件传到同目录的临时名字、核对 sha256，最后 `mv -f` 换上去。登录接口、账号、`?next=` 跳转规则都在这个文件的脚本里，改外观时不要动。

## 注意事项

- 密钥与账号明文存放在项目外的 `D:\project\chaichai\key\`，严禁移入本仓库。
- `deploy/tryon-page/legacy/` 仅作历史留档，不要发布里面的 `index.html`。
- 甲方给的 Skill 压缩包、生成的 `skills/files/`、`samples/demo/` 都不进本仓库（仓库是公开的）。
- 2026-12-30 起，摄影棚的源码（`white-studio/`、`samples/white-studio/`，含甲方给的白棚），以及登录页和教程截图里她给的模特图，随代码一起提交。以后再放她给的新资料，先确认能不能公开。
- `/tryon/intro/` 是产品介绍页，源码不在本仓库，在旁边的 `个人网站/tryon-intro/`，服务器上是 `/srv/tryon-intro/`。
- 线上当前 `/tryon/` 页面为「学员自带 API Key + 账号登录隔离」模式（2026-12-09 甲方确认：API 由学员自己到谷歌官网申请，我们只提供教程）；后台 `server.py` 已内置 `/tryon/gapi/` 代理计费能力，如需切换统一代付模式再适配新版页面即可。
