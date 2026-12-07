@echo off
chcp 65001 >nul
cd /d %~dp0
echo ================================================
echo   NEON PURGE - 启动成绩后端 FastAPI
echo   接口文档: http://127.0.0.1:8000/docs
echo ================================================
python -m pip install -r requirements.txt
python -m uvicorn app:app --reload --port 8000
