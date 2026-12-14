@echo off
setlocal EnableExtensions
cd /d "%~dp0\.."

echo ========================================================
echo Bakry ERP Desktop - Windows Build (Python 3.12)
echo ========================================================

where py >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Python Launcher (py.exe) is missing. Install Python 3.12 from python.org.
  exit /b 1
)
py -3.12 -c "import sys; print(sys.version); raise SystemExit(0 if sys.version_info[:2] == (3,12) else 1)"
if errorlevel 1 (
  echo [ERROR] Python 3.12 is required. This script will not build using another Python version.
  exit /b 1
)

if not exist ".venv-desktop\Scripts\python.exe" (
  py -3.12 -m venv .venv-desktop
  if errorlevel 1 exit /b 1
)

call ".venv-desktop\Scripts\activate.bat"
python -m pip install --upgrade pip
if errorlevel 1 exit /b 1
python -m pip install -r desktop\requirements.txt
if errorlevel 1 exit /b 1
python tools\build_frontend_bundle.py
if errorlevel 1 exit /b 1
python -m pytest desktop\tests -q
if errorlevel 1 exit /b 1
python -m PyInstaller --clean --noconfirm desktop\BakryERP.spec
if errorlevel 1 exit /b 1

echo.
echo [OK] Build completed: dist\BakryERP\BakryERP.exe
echo [INFO] The app uses an embedded WebView2 window; Chrome/Edge browser processes are not launched.
echo [INFO] User database and backups are stored outside this folder in %%LOCALAPPDATA%%\BakryERP.
echo Compile setup\BakryERP.iss with Inno Setup after placing the offline WebView2 Runtime installer in runtime\.
exit /b 0
