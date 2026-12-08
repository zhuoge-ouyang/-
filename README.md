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
    ├── tryon-auth/             # 登录鉴权、管理后台与 AI 代理计费服务（127.0.0.1:8790）
    │   ├── server.py           # 零依赖 Python 后台服务（SQLite 存 /var/lib/tryon-auth/tryon.db）
    │   ├── login.html          # /tryon/login 登录页（外观和首页一致；服务器上是 /srv/tryon-login/index.html，由 nginx 直接发）
    │   ├── admin.html          # /tryon/admin 管理员后台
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
        ├── assemble.py         # 零依赖拼装脚本：将 src/ 拼装为单文件 enhanced.html
        ├── enhanced.html       # 当前待发布页面（上传后重命名为 index.html）
        ├── samples/            # 新手示例人物与服装图
        │   └── demo/           #   首页示例图（13 件衣服、16 位模特、12 张头像），由 make-demo-assets.py 生成；不进仓库（见 .gitignore）
        ├── make-demo-assets.py # 把「AI试衣_测试素材」里的学员练习素材和网络示例图缩小裁切成 samples/demo/（需要 Pillow）
        ├── fetch-vendor.mjs    # 从 npm / HF 拉取并校验本地识别引擎与模型到 vendor/
        ├── vendor/             # 本地化识别模型与 WASM（已由 .gitignore 排除大文件，保留 MANIFEST.txt）
        ├── upload.sh           # 校验 sha256 并上传 vendor 或新版本页面到服务器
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
   产出为 `deploy/tryon-page/enhanced.html`（支持换衣保头自动回擦、第 5 步软边修边画笔、换模特头与可选两步角度校准、确认 Key 检测、历史照片、按账号隔离本地数据、国内优先识别模型、新手示例与费用估算）。

   页面分两层，是同一个网页、不跳转：**首页**（网址不带 `#work`）和**工作台**（网址带 `#work`），浏览器后退键可来回。首页的示例图在 `samples/demo/`，文件名和 `src/home.js` 开头的清单一一对应；换示例素材时改 `make-demo-assets.py` 里的清单和 `home.js` 里的名称，再运行：
   ```bash
   python -I -X utf8 make-demo-assets.py
   ```
   示例素材有两个来源，都在仓库外的 `AI试衣_测试素材/` 下：`学员练习素材/`（甲方给的 ZARA 连衣裙和全身照）和 `网络示例图/`（免费图库下载的模特、头像、衣服，加 4 张品牌官网的白底模特图）。每张网络图的出处和许可记在 `网络示例图/来源.txt`；其中品牌官网图（ZARA、`u-` 开头的模特图）没有授权，只能内部演示，对外公开前要换掉。

   因为本仓库是公开的，`samples/demo/` 不提交（已写进 `.gitignore`）：换了电脑或重新拉代码后，要先跑一遍上面的命令把它生成出来，再做第 3 步，否则线上首页的示例图会是空的。

   `samples/`（含 `demo/`）会在第 3 步随页面一起上传。
3. **上传到服务器新版本目录**（在 Git Bash 中执行，不覆盖旧版，带哈希核对）：
   ```bash
   cd deploy/tryon-page
   bash upload.sh page 20261208-01
   ```
4. **原子切换线上版本**（确认 `/tryon/api/me` 返回 `401` 后在服务器执行）：
   ```bash
   ln -sfn /srv/tryon/releases/20261208-01 /srv/tryon/current.new && mv -Tf /srv/tryon/current.new /srv/tryon/current
   ```

## 只更新登录页

登录页是一个独立的静态文件，改 `deploy/tryon-auth/login.html` 后不用重装、也不用重启后台服务：先把服务器上现有的 `/srv/tryon-login/index.html` 复制一份留底（如 `index.html.bak-年月日`），再把新文件传到同目录的临时名字、核对 sha256，最后 `mv -f` 换上去。登录接口、账号、`?next=` 跳转规则都在这个文件的脚本里，改外观时不要动。

## 注意事项

- 密钥与账号明文存放在项目外的 `D:\project\chaichai\key\`，严禁移入本仓库。
- `deploy/tryon-page/legacy/` 仅作历史留档，不要发布里面的 `index.html`。
- 线上当前 `/tryon/` 页面为「学员自带 API Key + 账号登录隔离」模式；后台 `server.py` 已内置 `/tryon/gapi/` 代理计费能力，如需切换统一代付模式再适配新版页面即可。
