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
  NODE="node"
else
  echo "未找到可用的 Node 运行时：将以离线模式打开游戏（工坊挂机不可用）。"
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
