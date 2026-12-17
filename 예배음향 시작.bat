@echo off
chcp 65001 >nul
setlocal
set PYTHONUTF8=1
cd /d "%~dp0"
if not exist launcher.py goto missing
py -3 -c "import sys; sys.exit(sys.version_info < (3,9))" >nul 2>&1
if not errorlevel 1 goto py
python -c "import sys; sys.exit(sys.version_info < (3,9))" >nul 2>&1
if errorlevel 1 goto install
python -B launcher.py
goto result
:py
py -3 -B launcher.py
:result
if not errorlevel 1 exit /b 0
goto fail
:install
echo Python 3.9 이상을 설치한 뒤 다시 실행하세요.
goto fail
:missing
echo 실행 파일이 없습니다. data 폴더를 보존하고 새 배포본으로 교체하세요.
:fail
pause
exit /b 1
