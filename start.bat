@echo off
title SmartVoice
cd /d "%~dp0"
set UV_HTTP_TIMEOUT=600
if not exist ".venv\installed.txt" (
  echo First start: installing, this takes a few minutes...
  where uv >nul 2>nul || (echo uv is required: https://docs.astral.sh/uv/ & pause & exit /b 1)
  if not exist ".venv\Scripts\python.exe" uv venv --python 3.12 .venv || (pause & exit /b 1)
  uv pip install --python .venv -r requirements.txt || (pause & exit /b 1)
  echo ok> ".venv\installed.txt"
)
".venv\Scripts\python.exe" app.py
if errorlevel 1 pause
