@echo off
chcp 65001 >nul
cd /d "%~dp0"
set ELECTRON_RUN_AS_NODE=
set SHIGUANG_TEST_DATA=
if exist "release\拾光工作台-v1.9.0-Windows-x64\拾光工作台.exe" (
  start "" "release\拾光工作台-v1.9.0-Windows-x64\拾光工作台.exe"
  exit /b
)
if exist "release\拾光工作台-v1.8.0-Windows-x64\拾光工作台.exe" (
  start "" "release\拾光工作台-v1.8.0-Windows-x64\拾光工作台.exe"
  exit /b
)
if exist "release\拾光工作台-v1.7.0-Windows-x64\拾光工作台.exe" (
  start "" "release\拾光工作台-v1.7.0-Windows-x64\拾光工作台.exe"
  exit /b
)
if exist "release\拾光工作台-v1.6.0-Windows-x64\拾光工作台.exe" (
  start "" "release\拾光工作台-v1.6.0-Windows-x64\拾光工作台.exe"
  exit /b
)
if exist "release\拾光工作台-v1.5.0-Windows-x64\拾光工作台.exe" (
  start "" "release\拾光工作台-v1.5.0-Windows-x64\拾光工作台.exe"
  exit /b
)
if exist "release\拾光工作台-v1.4.0-Windows-x64\拾光工作台.exe" (
  start "" "release\拾光工作台-v1.4.0-Windows-x64\拾光工作台.exe"
  exit /b
)
if exist "release\拾光工作台-v1.3.0-Windows-x64\拾光工作台.exe" (
  start "" "release\拾光工作台-v1.3.0-Windows-x64\拾光工作台.exe"
  exit /b
)
if exist "release\拾光工作台-v1.2.0-Windows-x64\拾光工作台.exe" (
  start "" "release\拾光工作台-v1.2.0-Windows-x64\拾光工作台.exe"
  exit /b
)
if exist "release\拾光工作台-v1.1.0-Windows-x64\拾光工作台.exe" (
  start "" "release\拾光工作台-v1.1.0-Windows-x64\拾光工作台.exe"
  exit /b
)
if exist "release\拾光工作台-Windows-x64\拾光工作台.exe" (
  start "" "release\拾光工作台-Windows-x64\拾光工作台.exe"
  exit /b
)
where node >nul 2>nul
if errorlevel 1 (
  echo 未找到 Node.js，请使用 release 目录中的免安装运行包，或先安装 Node.js 22.12 及以上版本。
  pause
  exit /b 1
)
node scripts\launch.cjs
if errorlevel 1 pause
