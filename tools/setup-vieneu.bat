@echo off
REM One-time setup for Read (TTS) - VieNeu-TTS v3 Turbo.
REM Creates a private Python environment in tools\vieneu-env.
REM CPU only, no PyTorch, no CUDA: inference runs on ONNX Runtime.
REM First synthesis downloads the model (about 600 MB) into the
REM Hugging Face cache; after that it works offline.
REM
REM Versions are pinned on purpose, verified 18/12/2026:
REM tokenizers 1.0.0 removed the encode API the SDK calls, and
REM huggingface_hub 2.8.0 breaks on some proxy setups. Do not
REM unpin without re-testing synthesis end to end.
REM
REM NOTE for editors: never put parentheses in echo text inside
REM a parenthesized if-block - cmd.exe reads the closing paren
REM as the end of the block. Same trap as setup-whisper.bat.
if not defined VIENEU_SETUP_LOGGED (
  set VIENEU_SETUP_LOGGED=1
  call "%~f0" %* > "%~dp0setup-vieneu-log.txt" 2>&1
  echo.
  echo Finished - the full log is in setup-vieneu-log.txt
  echo next to this file. If setup failed, send that file back.
  pause
  exit /b
)
setlocal
cd /d %~dp0

set "PYLAUNCH="
where py >nul 2>nul && set "PYLAUNCH=py -3"
if not defined PYLAUNCH set "PYLAUNCH=python"
%PYLAUNCH% --version >nul 2>nul
if %errorlevel% neq 0 (
  echo Python was not found.
  echo Install Python 3.12 or newer, 64-bit, from https://www.python.org/downloads/
  echo and tick "Add python.exe to PATH", then run this file again.
  exit /b 1
)
for /f "tokens=*" %%v in ('%PYLAUNCH% --version') do echo Using %%v

set "VENV_FAILED=0"
if not exist vieneu-env\Scripts\python.exe (
  echo Creating environment in %CD%\vieneu-env ...
  %PYLAUNCH% -m venv vieneu-env
  if errorlevel 1 set "VENV_FAILED=1"
)
if "%VENV_FAILED%"=="1" (
  echo Failed to create the Python environment.
  exit /b 1
)

echo Installing VieNeu-TTS v3 Turbo - a few hundred MB ...
vieneu-env\Scripts\python.exe -m pip install --upgrade pip
REM --only-binary: never compile from source.
vieneu-env\Scripts\python.exe -m pip install --only-binary=:all: "vieneu==3.7.1" "tokenizers==0.22.2" "huggingface_hub==0.36.0"
if %errorlevel% neq 0 (
  echo.
  echo pip could not find prebuilt packages for this Python.
  echo Install Python 3.12 or newer, 64-bit, then run this
  echo file again. No Visual C++ Build Tools are needed.
  exit /b 1
)

echo.
echo DONE. In VideoAI Studio, open Settings and set
echo "VieNeu python" to:
echo %CD%\vieneu-env\Scripts\python.exe
echo.
