@echo off
cd /d "%~dp0"
if not exist .venv\Scripts\python.exe (
  call setup.cmd
  if errorlevel 1 exit /b 1
)
if not exist model\checkpoint.pth (
  call setup.cmd
  if errorlevel 1 exit /b 1
)
if /i "%~1"=="--check" (
  .venv\Scripts\python.exe -m unittest -v
  if errorlevel 1 exit /b 1
  exit /b 0
)
echo VoiceMorph AI - http://127.0.0.1:7860
echo Keep this window open. Press Ctrl+C to stop.
.venv\Scripts\python.exe app.py --open
if errorlevel 1 pause
