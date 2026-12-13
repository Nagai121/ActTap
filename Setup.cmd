@echo off
setlocal EnableExtensions DisableDelayedExpansion
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Node.js 22 or newer is required. Install it from https://nodejs.org/ and run Setup.cmd again.
  pause
  exit /b 1
)
pushd "%~dp0"
if errorlevel 1 (
  echo Could not open the ActTap directory.
  pause
  exit /b 1
)
node "Setup\wizard.js"
set "ACTTAP_EXIT=%ERRORLEVEL%"
popd
echo.
pause
exit /b %ACTTAP_EXIT%
