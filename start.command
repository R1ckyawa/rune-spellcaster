#!/bin/bash
# ============================================
#  符文禁制 · 游戏启动器（macOS）
#  优先使用随包自带的 Node 运行时（runtime/node），
#  其次使用系统已安装的 Node；两者都没有则以离线模式打开。
# ============================================
cd "$(dirname "$0")"
if [ ! -f "index.html" ]; then
  echo "未找到「index.html」。"
  echo "请将本启动器与游戏文件放在同一文件夹内后重试。"
  read -r -p "按回车键退出..."
  exit 1
fi

# 解除下载隔离标记（从聊天软件/浏览器下载后首次运行常被系统拦截）
xattr -dr com.apple.quarantine . 2>/dev/null

if [ -x "./runtime/node" ]; then
  NODE="./runtime/node"
elif [ -x "./runtime/bin/node" ]; then
  NODE="./runtime/bin/node"
elif command -v node >/dev/null 2>&1; then
  NODE="$(command -v node)"
else
  # 常见安装位置（Homebrew / 官方安装包 / Trae 内置运行时）
  for c in "/opt/homebrew/bin/node" "/usr/local/bin/node" "$HOME/.trae-cn/sdks/versions/node/current/node"; do
    if [ -x "$c" ]; then NODE="$c"; break; fi
  done
  # nvm 安装的版本，取最新的一个
  if [ -z "$NODE" ] && [ -d "$HOME/.nvm/versions/node" ]; then
    NODE="$(ls -d "$HOME"/.nvm/versions/node/*/bin/node 2>/dev/null | tail -1)"
    [ -x "$NODE" ] || NODE=""
  fi
fi

if [ -z "$NODE" ]; then
  echo "未找到可用的 Node 运行时：将以离线模式打开游戏（工坊挂机不可用）。"
  echo "安装 Node.js（https://nodejs.org）后重新运行本脚本，或使用随包附带运行时的完整版。"
  open "index.html"
  read -r -p "按回车键退出..."
  exit 0
fi

chmod +x "$NODE" 2>/dev/null
echo "正在启动本地后端…（关闭本窗口即停止后端）"
"$NODE" server.js
echo
echo "后端已停止。按回车键关闭窗口..."
read -r
