@echo off
REM One-time setup for the Face Restore tab - SCRFD + CodeFormer.
REM Creates a private Python environment in tools\face-env and
REM downloads the two ONNX models into tools\models:
REM   codeformer.onnx  about 360 MB, face restoration
REM   det_10g.onnx     about 17 MB, SCRFD face detection
REM No PyTorch. Inference runs on ONNX Runtime, CUDA first with
REM CPU fallback - CPU works but takes seconds per frame.
REM
REM NOTE for editors: never put parentheses in echo text inside
REM a parenthesized if-block - cmd.exe reads the closing paren
REM as the end of the block. Same trap as setup-vieneu.bat.
if not defined FACE_SETUP_LOGGED (
  set FACE_SETUP_LOGGED=1
  call "%~f0" %* > "%~dp0setup-face-restore-log.txt" 2>&1
  echo.
  echo Finished - the full log is in setup-face-restore-log.txt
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
if not exist face-env\Scripts\python.exe (
  echo Creating environment in %CD%\face-env ...
  %PYLAUNCH% -m venv face-env
  if errorlevel 1 set "VENV_FAILED=1"
)
if "%VENV_FAILED%"=="1" (
  echo Failed to create the Python environment.
  exit /b 1
)

echo Installing ONNX Runtime, OpenCV and NumPy ...
face-env\Scripts\python.exe -m pip install --upgrade pip
REM --only-binary: never compile from source. GPU build first so
REM CodeFormer runs on the RTX card; if no GPU wheel exists for
REM this Python version, fall back to the CPU build - the tab
REM still works, just slow.
face-env\Scripts\python.exe -m pip install --only-binary=:all: onnxruntime-gpu opencv-python-headless numpy
if %errorlevel% neq 0 (
  echo.
  echo onnxruntime-gpu could not be installed for this Python.
  echo Falling back to CPU onnxruntime - face restore will be slow.
  face-env\Scripts\python.exe -m pip install --only-binary=:all: onnxruntime opencv-python-headless numpy
)
if %errorlevel% neq 0 (
  echo.
  echo pip could not find prebuilt packages for this Python.
  echo Install Python 3.12 or newer, 64-bit, then run this
  echo file again. No Visual C++ Build Tools are needed.
  exit /b 1
)

if not exist models mkdir models

if not exist models\codeformer.onnx (
  echo Downloading codeformer.onnx - about 360 MB ...
  curl -L --fail -o models\codeformer.onnx https://github.com/facefusion/facefusion-assets/releases/download/models-3.0.0/codeformer.onnx
  if errorlevel 1 (
    echo Download failed. Check the network and run this file again.
    del models\codeformer.onnx 2>nul
    exit /b 1
  )
) else (
  echo models\codeformer.onnx already present, skipping download.
)

if not exist models\det_10g.onnx (
  echo Downloading buffalo_l.zip for det_10g.onnx ...
  curl -L --fail -o models\buffalo_l.zip https://github.com/deepinsight/insightface/releases/download/v0.7/buffalo_l.zip
  if errorlevel 1 (
    echo Download failed. Check the network and run this file again.
    del models\buffalo_l.zip 2>nul
    exit /b 1
  )
  echo Extracting det_10g.onnx ...
  face-env\Scripts\python.exe -c "import zipfile; z=zipfile.ZipFile('models/buffalo_l.zip'); n=[x for x in z.namelist() if x.endswith('det_10g.onnx')][0]; open('models/det_10g.onnx','wb').write(z.read(n))"
  if errorlevel 1 (
    echo Could not extract det_10g.onnx from buffalo_l.zip.
    exit /b 1
  )
  del models\buffalo_l.zip
) else (
  echo models\det_10g.onnx already present, skipping download.
)

echo.
echo DONE. In VideoAI Studio, open Settings and set
echo "Face restore python" to:
echo %CD%\face-env\Scripts\python.exe
echo.
