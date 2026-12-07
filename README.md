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
    │   ├── login.html          # /tryon/login 登录页
    │   ├── admin.html          # /tryon/admin 管理员后台
    │   ├── users.py            # 本地初始化账号哈希脚本（密钥输出至外部 key 目录）
    │   ├── install.sh          # 服务器安装/更新后台服务脚本
    │   └── tryon-auth.service  # systemd 服务定义
    └── tryon-page/             # AI 试衣工作台线上版源码与发布
        ├── src/                # 独立模块化源码（base.html / features.css / retouch.js / headswap.js）
        ├── assemble.py         # 零依赖拼装脚本：将 src/ 拼装为单文件 enhanced.html
        ├── enhanced.html       # 当前待发布页面（上传后重命名为 index.html）
        ├── samples/            # 新手示例人物与服装图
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
3. **上传到服务器新版本目录**（在 Git Bash 中执行，不覆盖旧版，带哈希核对）：
   ```bash
   cd deploy/tryon-page
   bash upload.sh page 20261208-01
   ```
4. **原子切换线上版本**（确认 `/tryon/api/me` 返回 `401` 后在服务器执行）：
   ```bash
   ln -sfn /srv/tryon/releases/20261208-01 /srv/tryon/current.new && mv -Tf /srv/tryon/current.new /srv/tryon/current
   ```

## 注意事项

- 密钥与账号明文存放在项目外的 `D:\project\chaichai\key\`，严禁移入本仓库。
- `deploy/tryon-page/legacy/` 仅作历史留档，不要发布里面的 `index.html`。
- 线上当前 `/tryon/` 页面为「学员自带 API Key + 账号登录隔离」模式；后台 `server.py` 已内置 `/tryon/gapi/` 代理计费能力，如需切换统一代付模式再适配新版页面即可。
