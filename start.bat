@echo off
chcp 65001 >nul
rem ============================================
rem  符文禁制 · 游戏启动器（Windows）
rem  优先使用随包自带的 Node 运行时（runtime\node.exe），
rem  其次使用系统已安装的 Node；两者都没有则以离线模式打开。
rem ============================================
cd /d "%~dp0"
if not exist "index.html" (
  echo 未找到「index.html」。
  echo 请将本启动器与游戏文件放在同一文件夹内后重试。
  pause
  exit /b 1
)

set "NODE="
if exist "runtime\node.exe" set "NODE=runtime\node.exe"
if not defined NODE (
  where node >nul 2>&1 && set "NODE=node"
)
if not defined NODE if exist "%ProgramFiles%\nodejs\node.exe" set "NODE=%ProgramFiles%\nodejs\node.exe"
if not defined NODE if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "NODE=%LOCALAPPDATA%\Programs\nodejs\node.exe"
if not defined NODE (
  echo 未找到可用的 Node 运行时：将以离线模式打开游戏（工坊挂机不可用）。
  echo 安装 Node.js（https://nodejs.org）后重新运行本脚本，或使用随包附带运行时的完整版。
  start "" "%~dp0index.html"
  pause
  exit /b 0
)

echo 正在启动本地后端…（关闭本窗口即停止后端）
"%NODE%" server.js
echo.
echo 后端已停止。
pause
