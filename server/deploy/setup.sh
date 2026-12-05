#!/usr/bin/env bash
# 资料中心服务器初始化（只需运行一次，用 root 运行；支持 Ubuntu / Debian / CentOS / OpenCloudOS 等带 systemd 的系统）：
#
#   sudo bash setup.sh "ssh-ed25519 AAAA... github-deploy"
#
# 参数是 GitHub Actions 部署用的 SSH 公钥（对应的私钥存到仓库 Secret CMS_SSH_KEY）。会做这些事：
#   1. 没有 Node.js 22.13 以上时，从 npmmirror 安装 Node.js 22（装到 /usr/local）
#   2. 建系统用户 cubixai（服务以它运行，部署也用它登录），目录 /opt/cubixai-cms（程序）、/var/lib/cubixai-cms（数据）
#   3. 安装 systemd 服务 cubixai-cms，允许 cubixai 用户重启它（不给其他 sudo 权限）
#   4. 生成配置文件 /etc/cubixai-cms.env（已存在则不动），需要你填好 SITE_URL、SMTP 等
# Nginx 和 HTTPS 证书请按 nginx.conf.example 配置（宝塔面板用户在面板里加反向代理即可）。
set -euo pipefail

if [ "$(id -u)" != "0" ]; then
  echo "请用 root 运行：sudo bash setup.sh '<部署公钥>'" >&2
  exit 1
fi
PUBKEY="${1:-}"
if [ -z "$PUBKEY" ]; then
  echo "用法：sudo bash setup.sh 'ssh-ed25519 AAAA... github-deploy'" >&2
  exit 1
fi
HERE="$(cd "$(dirname "$0")" && pwd)"

# 1. Node.js
node_ok() {
  command -v node >/dev/null 2>&1 || return 1
  node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)'
}
if node_ok; then
  echo "已有 Node.js $(node -v)"
else
  arch="$(uname -m)"
  case "$arch" in
    x86_64) arch=x64 ;;
    aarch64) arch=arm64 ;;
    *) echo "不支持的 CPU 架构：$arch" >&2; exit 1 ;;
  esac
  mirror="https://registry.npmmirror.com/-/binary/node"
  version="$(curl -fsSL "$mirror/index.json" | grep -o '"version":"v22\.[0-9]*\.[0-9]*"' | head -1 | cut -d'"' -f4)"
  if [ -z "$version" ]; then
    mirror="https://nodejs.org/dist"
    version="$(curl -fsSL "$mirror/index.json" | grep -o '"version":"v22\.[0-9]*\.[0-9]*"' | head -1 | cut -d'"' -f4)"
  fi
  [ -n "$version" ] || { echo "获取 Node.js 版本列表失败" >&2; exit 1; }
  echo "安装 Node.js $version ..."
  tmp="$(mktemp -d)"
  curl -fsSL "$mirror/$version/node-$version-linux-$arch.tar.xz" -o "$tmp/node.tar.xz"
  curl -fsSL "$mirror/$version/SHASUMS256.txt" -o "$tmp/SHASUMS256.txt"
  (cd "$tmp" && grep " node-$version-linux-$arch.tar.xz\$" SHASUMS256.txt | sed "s#node-$version-linux-$arch.tar.xz#node.tar.xz#" | sha256sum -c -)
  tar -xJf "$tmp/node.tar.xz" -C /usr/local --strip-components=1
  rm -rf "$tmp"
  node_ok || { echo "Node.js 安装失败" >&2; exit 1; }
  echo "已安装 Node.js $(node -v)"
fi
command -v rsync >/dev/null 2>&1 || {
  echo "安装 rsync ..."
  if command -v apt-get >/dev/null 2>&1; then apt-get update -q && apt-get install -y -q rsync curl
  else yum install -y rsync curl || dnf install -y rsync curl; fi
}

# 2. 用户和目录
if ! id cubixai >/dev/null 2>&1; then
  useradd --system --create-home --home-dir /opt/cubixai-cms --shell /bin/bash cubixai
fi
install -d -o cubixai -g cubixai -m 755 /opt/cubixai-cms /opt/cubixai-cms/releases
install -d -o cubixai -g cubixai -m 700 /var/lib/cubixai-cms
install -d -o cubixai -g cubixai -m 700 /opt/cubixai-cms/.ssh
touch /opt/cubixai-cms/.ssh/authorized_keys
grep -qxF "$PUBKEY" /opt/cubixai-cms/.ssh/authorized_keys || echo "$PUBKEY" >> /opt/cubixai-cms/.ssh/authorized_keys
chown cubixai:cubixai /opt/cubixai-cms/.ssh/authorized_keys
chmod 600 /opt/cubixai-cms/.ssh/authorized_keys

# 3. systemd 服务和有限的 sudo 权限
install -m 644 "$HERE/cubixai-cms.service" /etc/systemd/system/cubixai-cms.service
systemctl daemon-reload
systemctl enable cubixai-cms >/dev/null 2>&1 || true
cat > /etc/sudoers.d/cubixai-cms <<'SUDO'
cubixai ALL=(root) NOPASSWD: /usr/bin/systemctl restart cubixai-cms, /usr/bin/journalctl -u cubixai-cms -n 50 --no-pager
SUDO
chmod 440 /etc/sudoers.d/cubixai-cms
visudo -cf /etc/sudoers.d/cubixai-cms >/dev/null

# 4. 配置文件
if [ ! -f /etc/cubixai-cms.env ]; then
  install -m 640 -o root -g cubixai "$HERE/cubixai-cms.env.example" /etc/cubixai-cms.env
  echo "已生成 /etc/cubixai-cms.env，请填好 SITE_URL、CMS_BOOTSTRAP_ADMINS、SMTP_* 等再部署"
fi

echo
echo "初始化完成。接下来："
echo "  1. 编辑 /etc/cubixai-cms.env"
echo "  2. 按 nginx.conf.example 配置 Nginx 和 HTTPS 证书"
echo "  3. 在 GitHub 仓库配置部署用的 Secrets，推送到 main 或手动运行「Deploy Resource Center」工作流"
