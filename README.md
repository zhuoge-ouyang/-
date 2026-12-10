# 柴柴网站（造物万象官网 + AI 试衣工作台）

本项目包含同一台阿里云杭州服务器（`115.29.229.53`）上的两块业务：**造物万象课程官网**与**AI 试衣工作台**。

## 目录结构

```text
柴柴网站/
├── AI试衣工作台.html            # 甲方 2026-12-05 原件（当前增强基线）
├── 使用说明.txt                 # 工作台用户说明
├── zaowu-wanxiang-site/        # 造物万象官网源码（部署到 /srv/zaowu/current）
│   ├── index.html              # 课程首页
│   ├── cases.html              # 案例画廊
│   └── assets/                 # 图片与视频素材
└── deploy/                     # 部署配置、后台服务与发布脚本
    ├── nginx.conf              # 线上 Nginx 完整配置（/ 公开，/tryon/ 鉴权）
    ├── first-setup.sh          # 首次启站留档脚本
    ├── tryon-auth/             # 登录鉴权、管理后台、使用统计与 AI 代理计费服务（127.0.0.1:8790）
    │   ├── server.py           # 零依赖 Python 后台服务（SQLite 存 /var/lib/tryon-auth/tryon.db）
    │   ├── login.html          # /tryon/login 登录页（外观和首页一致；服务器上是 /srv/tryon-login/index.html，由 nginx 直接发）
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
        │   └── retouch.js / headswap.js  # 回擦修边、换模特头
        ├── assemble.py         # 零依赖拼装脚本：将 src/ 拼装为单文件 enhanced.html，并把 guide/ 拼成单文件 guide.html
        ├── enhanced.html       # 当前待发布页面（上传后重命名为 index.html）
        ├── guide/              # 上手教程源文件：guide.html + img/（9 张界面截图）
        ├── guide.html          # 拼装出的上手教程（图片已嵌入的单个文件），发布到 /tryon/guide.html，也可直接发给学员；不进仓库
        ├── skills/             # 首页「工具 Skill」「排版 Skill」两排
        │   ├── index.json      #   Skill 清单（名称、介绍、口令、分在哪一排），拼装时嵌进页面
        │   └── files/          #   供下载的压缩包，由 make-skill-assets.py 生成；不进仓库（见 .gitignore）
        ├── make-skill-assets.py # 把甲方给的 Skill 压缩包整理成统一结构，放进 skills/files/
        ├── samples/            # 新手示例人物与服装图
        │   └── demo/           #   首页示例图（13 件衣服、16 位模特、12 张头像），由 make-demo-assets.py 生成；不进仓库（见 .gitignore）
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
   产出为 `deploy/tryon-page/enhanced.html`（支持换衣保头自动回擦、第 5 步软边修边画笔、换模特头与可选两步角度校准、确认 Key 检测、历史照片、按账号隔离本地数据、国内优先识别模型、新手示例与费用估算、首页两排 Skill、使用次数上报），同时产出上手教程 `deploy/tryon-page/guide.html`。拼装时会检查 Skill 清单和压缩包是否齐全，缺了会停下并提示先跑 `make-skill-assets.py`（见下面「Skill」一节）。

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
- 界面改版后重拍 `img/` 里对应的截图，文件名不变（用 1440 宽的窗口、不带真实信息的演示账号，截图里不要出现真的 Key）。
- 谷歌那两步（申请 Key、开通付费）是手画的示意图，不是截图；谷歌改版后核对一遍步骤和英文按钮名，并更新页脚的「核对于某年某月」。
- 教程不写绕过地区限制的办法，只如实写前提条件。

## Skill（首页的「工具 Skill」「排版 Skill」两排）

Skill 是给学员自己的 AI 助手（Codex、Claude 等）用的技能包，网站只负责展示、下载和复制口令。

加一个或换一个 Skill：

1. 把甲方给的压缩包放进仓库外的 `D:\project\chaichai\skill\`；
2. 在 `deploy/tryon-page/skills/index.json` 里加一项：`group` 写 `tool` 放上面一排、写 `layout` 放下面一排；`folder` 是压缩包里 Skill 文件夹的名字，`file` 是整理后给学员下载的压缩包名；`cover` 选封面样式（`gallery` / `editorial` / `film`）；
3. 运行 `python -I -X utf8 make-skill-assets.py`（按清单到甲方的压缩包里找 `<folder>/SKILL.md`，重新打成统一结构，去掉系统杂项，Skill 里的文件逐个和原件比对、一个字节都不改），再运行 `python -I -X utf8 assemble.py`；
4. 照常上传、切换。

压缩包是甲方的资料，而本仓库是公开的，所以 `skills/files/` 不提交（已写进 `.gitignore`）；清单 `index.json`（名称、介绍、口令）会提交，并嵌在 `enhanced.html` 里。换了电脑或重新拉代码后，先跑一遍第 3 步再上传，否则拼装和 `upload.sh` 都会报缺压缩包。

某一排还没有 Skill 时，页面上那一排显示「正在准备中」。网站是 http，浏览器的新复制接口用不了，复制口令走的是老办法（`document.execCommand('copy')`），改复制相关的代码时要在 http 下实测。

## 使用统计

学员用自己的 Key 直连 AI，服务器看不到出图请求，所以数字是页面自己报上来的：每出一张图、每次打开 Skill 详情 / 下载 / 复制口令、Key 检测通过，页面往 `/tryon/gapi/tally` 报一条（只有类型、清晰度或 Skill 编号、张数，不含照片、提示词和 Key）。报不上去（断网、登录过期、后台还没更新）时先存在学员浏览器里，下次打开页面再补报，同一条不会记两次。

管理员在 `/tryon/admin` 的「使用统计」里看：每个账号出了多少张图（换衣服 / 换模特头 / 批量）、接没接好自己的 Key、每个 Skill 被打开、下载、复制口令各多少次，可以按今天、近 7 天、本月、全部或自选日期筛选，也能导出表格。这是使用情况，不是账单：学员在别处用同一把 Key、或者把 Skill 装好后在自己的 AI 助手里用了多少次，这里看不到。

这部分在后台服务里。更新后台用 `deploy/tryon-auth/install.sh`：会重启登录服务几秒，并在数据库里新建一张 `events` 表，不动原有的表。后台没更新之前页面照常能用，只是次数先存在学员浏览器里，后台更新后自动补报。

## 只更新登录页

登录页是一个独立的静态文件，改 `deploy/tryon-auth/login.html` 后不用重装、也不用重启后台服务：先把服务器上现有的 `/srv/tryon-login/index.html` 复制一份留底（如 `index.html.bak-年月日`），再把新文件传到同目录的临时名字、核对 sha256，最后 `mv -f` 换上去。登录接口、账号、`?next=` 跳转规则都在这个文件的脚本里，改外观时不要动。

## 注意事项

- 密钥与账号明文存放在项目外的 `D:\project\chaichai\key\`，严禁移入本仓库。
- `deploy/tryon-page/legacy/` 仅作历史留档，不要发布里面的 `index.html`。
- 甲方给的 Skill 压缩包、生成的 `skills/files/`、`samples/demo/` 都不进本仓库（仓库是公开的）。
- 线上当前 `/tryon/` 页面为「学员自带 API Key + 账号登录隔离」模式（2026-12-09 甲方确认：API 由学员自己到谷歌官网申请，我们只提供教程）；后台 `server.py` 已内置 `/tryon/gapi/` 代理计费能力，如需切换统一代付模式再适配新版页面即可。
