#!/usr/bin/env bash
# 部署流程（GitHub Actions）把新版本传到 /opt/cubixai-cms/releases/<版本>/ 后在服务器上运行：
# 切换到新版本、重启服务、检查健康；新版本起不来就切回上一个版本。只保留最近 5 个版本。
set -euo pipefail

release="$1"
base=/opt/cubixai-cms
cd "$base"
test -d "releases/$release"

previous=""
if [ -L current ]; then previous="$(readlink current)"; fi

ln -sfn "releases/$release" current.new
mv -Tf current.new current
sudo -n /usr/bin/systemctl restart cubixai-cms

port="$(grep -E '^PORT=' /etc/cubixai-cms.env 2>/dev/null | cut -d= -f2 || true)"
port="${port:-8787}"
for i in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:${port}/healthz" >/dev/null 2>&1; then
    echo "新版本 $release 已上线"
    ls -1dt releases/*/ | tail -n +6 | xargs -r rm -rf
    exit 0
  fi
  sleep 1
done

echo "新版本 $release 启动失败，服务日志："
sudo -n /usr/bin/journalctl -u cubixai-cms -n 50 --no-pager || true
if [ -n "$previous" ]; then
  ln -sfn "$previous" current.new
  mv -Tf current.new current
  sudo -n /usr/bin/systemctl restart cubixai-cms
  echo "已切回上一个版本 $previous"
fi
exit 1
