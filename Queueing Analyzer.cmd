@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>&1 || goto :neednode
where npm.cmd >nul 2>&1 || goto :neednode
if not exist "node_modules\.bin\vite.cmd" (
  call npm.cmd ci --no-fund --no-audit
  if errorlevel 1 goto :failed
)
if not exist "dist\index.html" (
  call npm.cmd run build
  if errorlevel 1 goto :failed
)
echo Starting Queueing Analyzer on this computer. Press Ctrl+C to stop.
if /i "%~1"=="--no-open" (
  call npm.cmd run preview -- --host 127.0.0.1 --port 4173 --strictPort
) else (
  call npm.cmd run preview -- --host 127.0.0.1 --port 4173 --strictPort --open /queueing-analyzer/
)
if errorlevel 1 goto :failed
exit /b 0
:neednode
echo Install Node.js 24 LTS with npm. Then restart this launcher.
:failed
echo If port 4173 is already in use, check http://127.0.0.1:4173/queueing-analyzer/
pause
exit /b 1
