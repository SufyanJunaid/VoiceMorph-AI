@echo off
cd /d "%~dp0"
if not exist .venv\Scripts\python.exe (
  py -3.13 -m venv .venv || goto failed
)
.venv\Scripts\python.exe -m pip install -r requirements.txt || goto failed
.venv\Scripts\python.exe -c "from conversion import ROOT,DIGEST,hashlib; p=ROOT/'checkpoint.pth'; exit(0 if p.exists() and hashlib.sha256(p.read_bytes()).hexdigest()==DIGEST else 1)"
if errorlevel 1 (
  curl.exe -fL --retry 3 https://huggingface.co/myshell-ai/OpenVoiceV2/resolve/f36e7edfe1684461a8343844af60babc2efbb727/converter/checkpoint.pth -o model\checkpoint.pth || goto failed
)
.venv\Scripts\python.exe -c "import conversion; conversion.load_model()" || goto failed
echo Setup complete.
exit /b 0
:failed
echo Setup failed. Check Python 3.13 and the internet connection.
pause
exit /b 1
