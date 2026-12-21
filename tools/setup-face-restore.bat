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
  echo Setting up Face Restore - progress shows below and is
  echo also saved to setup-face-restore-log.txt next to this file.
  echo Downloads are large; on a slow network this takes a while.
  echo.
  powershell -NoProfile -ExecutionPolicy Bypass -Command "& '%~f0' 2>&1 | Tee-Object -FilePath '%~dp0setup-face-restore-log.txt'"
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
REM [cuda,cudnn] extras: the plain onnxruntime-gpu wheel does
REM not bundle CUDA/cuDNN DLLs; without the extras (or a system
REM CUDA install on PATH) the CUDA provider silently fails to
REM load and CodeFormer runs on CPU. The extras pull the NVIDIA
REM runtime wheels; face_restore.py preloads their DLLs.
face-env\Scripts\python.exe -m pip install --only-binary=:all: "onnxruntime-gpu[cuda,cudnn]" opencv-python-headless numpy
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

REM Models download through download_file.py: 8 parallel Range
REM segments with resume and a printed speed. A single curl
REM stream measured about 415 kB/s on the target machine while
REM the same line tested at 723 Mbps; partial segments are kept
REM on failure so a rerun resumes instead of restarting.
echo Checking codeformer.onnx - about 360 MB ...
face-env\Scripts\python.exe download_file.py https://github.com/facefusion/facefusion-assets/releases/download/models-3.0.0/codeformer.onnx models\codeformer.onnx --size 376951650 --sha256 21710e7ab61c82683576c428e9c1b6fe1ed419586b7b39e394c3449c294b550f
if errorlevel 1 (
  echo Download incomplete. Partial segments are kept;
  echo run this file again to resume where it stopped.
  exit /b 1
)

if not exist models\det_10g.onnx (
  echo Downloading buffalo_l.zip for det_10g.onnx ...
  face-env\Scripts\python.exe download_file.py https://github.com/deepinsight/insightface/releases/download/v0.7/buffalo_l.zip models\buffalo_l.zip --size 288621354
  if errorlevel 1 (
    echo Download incomplete. Partial segments are kept;
    echo run this file again to resume where it stopped.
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
