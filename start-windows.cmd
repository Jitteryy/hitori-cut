@echo off
cd /d "%~dp0"
py -3 -c "import sys; assert sys.version_info >= (3, 8)" >nul 2>&1
if not errorlevel 1 (
  py -3 serve-local.py
  goto end
)
python -c "import sys; assert sys.version_info >= (3, 8)" >nul 2>&1
if not errorlevel 1 (
  python serve-local.py
  goto end
)
node --version >nul 2>&1
if not errorlevel 1 (
  node serve-local.mjs
  goto end
)
echo Install Python 3 or Node.js, then run this file again.
echo https://www.python.org/downloads/
:end
pause
