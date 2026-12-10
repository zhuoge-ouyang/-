#!/bin/bash
# 试衣工作台上传脚本（在 Git bash 里跑，用 Git 自带的 ssh）。
# 只新建、不覆盖、不删除：目标文件夹已存在就直接失败；传完两边逐个文件比对校验值，对不上就报错。
#
#   bash upload.sh vendor               识别程序和模型（vendor/，先跑 node fetch-vendor.mjs）→ 服务器 /srv/tryon/vendor
#                                       只需传一次；以后换识别程序版本，文件夹名本身带版本号，传进去的是新的子文件夹
#   bash upload.sh page 20261207-03     页面（enhanced.html 改名 index.html）、上手教程（guide.html）、示例图（samples/）
#                                       和 Skill（skills/：清单 index.json + 压缩包 files/*.zip）
#                                       → 服务器 /srv/tryon/releases/<版本号>，只上传、不切换
#
# 切换到新版本（原子操作，不删东西）：ssh 到服务器执行
#   ln -sfn /srv/tryon/releases/<版本号> /srv/tryon/current.new && mv -Tf /srv/tryon/current.new /srv/tryon/current
# 切换前先确认 curl -s -o /dev/null -w '%{http_code}' http://115.29.229.53/tryon/api/me 是 401（页面靠它分账号）。
set -euo pipefail
cd "$(dirname "$0")"
SSH=(/usr/bin/ssh -F none -i /d/project/chaichai/key/friend_deploy_ed25519 -o IdentitiesOnly=yes -o BatchMode=yes
     -o StrictHostKeyChecking=yes -o UserKnownHostsFile=/d/project/chaichai/key/known_hosts_friend -o LogLevel=ERROR
     -o ConnectTimeout=20 root@115.29.229.53)
# 每行“校验值 路径”，按路径排好；Git bash 的 sha256sum 可能在路径前加 *，去掉
SUMS="find . -type f | LC_ALL=C sort | xargs -d '\n' sha256sum | awk '{p=\$2; sub(/^\\*/,\"\",p); print \$1\" \"p}' | LC_ALL=C sort -k2"
# 解包：文件归 root、权限按服务器默认（目录 755、文件 644），nginx 能读、别人不能改
UNTAR="tar --no-same-owner --no-same-permissions -xf - && chmod -R a+rX,go-w ."

compare() {   # $1 本机清单 $2 服务器清单
  echo "---- 本机";   echo "$1"
  echo "---- 服务器"; echo "$2"
  if [ "$1" = "$2" ] && [ -n "$1" ]; then echo "UPLOAD HASH MATCH"; else echo "UPLOAD HASH MISMATCH"; exit 1; fi
}

case "${1:-}" in
  vendor)
    DST=/srv/tryon/vendor
    [ -f vendor/MANIFEST.txt ] || { echo "vendor/ 里没有文件，先跑 node fetch-vendor.mjs"; exit 1; }
    L=$(cd vendor && eval "$SUMS")
    R=$(tar -C vendor -cf - . | "${SSH[@]}" "mkdir -m 755 $DST && cd $DST && $UNTAR && $SUMS")
    compare "$L" "$R"
    ;;
  page)
    VER="${2:?要给版本号，比如 20261207-03}"
    [[ "$VER" =~ ^[0-9]{8}-[0-9]{2}$ ]] || { echo "版本号格式应为 年月日-序号，比如 20261207-03"; exit 1; }
    DST=/srv/tryon/releases/$VER
    [ -f enhanced.html ] && [ -f guide.html ] && [ -d samples ] || { echo "缺 enhanced.html、guide.html 或 samples/，先跑 python -I -X utf8 assemble.py"; exit 1; }
    [ -f skills/index.json ] || { echo "缺 skills/index.json（Skill 清单）"; exit 1; }
    # 清单里写到的压缩包都得在：页面上的“下载”指向它们。压缩包不进仓库，用 make-skill-assets.py 从甲方给的原件整理出来
    for z in $(grep -o '"file": *"[^"]*"' skills/index.json | sed 's/.*"\([^"]*\)"$/\1/'); do
      [ -f "skills/files/$z" ] || { echo "缺 skills/files/$z，先跑 python -I -X utf8 make-skill-assets.py"; exit 1; }
    done
    # 本机清单：enhanced.html 在服务器上叫 index.html
    L=$( { sha256sum enhanced.html | awk '{print $1" ./index.html"}'; sha256sum guide.html | awk '{print $1" ./guide.html"}';
           for d in samples skills; do (cd "$d" && eval "$SUMS" | sed "s, \./, ./$d/,"); done; } | LC_ALL=C sort -k2)
    R=$(tar -cf - --transform='s,^enhanced\.html$,index.html,' enhanced.html guide.html samples skills | "${SSH[@]}" "mkdir -m 755 $DST && cd $DST && $UNTAR && $SUMS")
    compare "$L" "$R"
    ;;
  *)
    sed -n '2,13p' "$0"; exit 1 ;;
esac
