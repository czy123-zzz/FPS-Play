@echo off
chcp 65001 >nul
cd /d %~dp0
echo ================================================
echo   NEON PURGE - 启动本地静态服务器
echo   游戏地址: http://127.0.0.1:5173
echo   关闭本窗口即停止服务
echo ================================================
start "" http://127.0.0.1:5173/index.html
python -m http.server 5173
