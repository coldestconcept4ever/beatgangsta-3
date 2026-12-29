@echo off
setlocal enabledelayedexpansion
title BeatGangsta Rack VST3 & Standalone Installer

echo ========================================================
echo   BeatGangsta Rack - 1-Click Windows Installer (v2.0)
echo ========================================================
echo.

set "SRC_DIR=%~dp0"
set "VST3_SRC=%SRC_DIR%BeatGangsta Rack.vst3"
set "EXE_SRC=%SRC_DIR%BeatGangsta Rack.exe"

if not exist "%VST3_SRC%" (
    echo [ERROR] Could not find "BeatGangsta Rack.vst3" next to this installer.
    echo Make sure you extracted the entire ZIP folder before running!
    pause
    exit /b 1
)

set "SYS_VST3=%CommonProgramFiles%\VST3"
set "USR_VST3=%LOCALAPPDATA%\Programs\Common\VST3"
set "DEST_VST3="

echo Installing BeatGangsta Rack.vst3 ...
if not exist "%SYS_VST3%" mkdir "%SYS_VST3%" 2>nul
xcopy /E /I /Y "%VST3_SRC%" "%SYS_VST3%\BeatGangsta Rack.vst3" >nul 2>&1
if %errorlevel%==0 (
    set "DEST_VST3=%SYS_VST3%\BeatGangsta Rack.vst3"
) else (
    echo [INFO] System VST3 folder requires Administrator; installing to your User VST3 folder...
    if not exist "%USR_VST3%" mkdir "%USR_VST3%"
    xcopy /E /I /Y "%VST3_SRC%" "%USR_VST3%\BeatGangsta Rack.vst3" >nul
    if %errorlevel%==0 (
        set "DEST_VST3=%USR_VST3%\BeatGangsta Rack.vst3"
    ) else (
        echo [ERROR] Failed to copy BeatGangsta Rack.vst3. Try right-clicking and Run as Administrator.
        pause
        exit /b 1
    )
)

echo [OK] Installed VST3 plugin to: %DEST_VST3%

if exist "%EXE_SRC%" (
    set "APP_DIR=%LOCALAPPDATA%\Programs\BeatGangsta Rack"
    if not exist "!APP_DIR!" mkdir "!APP_DIR!"
    copy /Y "%EXE_SRC%" "!APP_DIR!\BeatGangsta Rack.exe" >nul
    echo [OK] Installed Standalone app to: !APP_DIR!\BeatGangsta Rack.exe
    powershell -NoProfile -Command "$s=(New-Object -COM WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Desktop')+'\BeatGangsta Rack.lnk'); $s.TargetPath='!APP_DIR!\BeatGangsta Rack.exe'; $s.Save()" >nul 2>&1
    if !errorlevel!==0 echo [OK] Added Desktop shortcut: BeatGangsta Rack.lnk
)

echo.
echo All done! Rescan plugins in your DAW (FL Studio, Ableton, Reaper, Studio One, Pro Tools/Cubase)
echo and load "BeatGangsta Rack", or launch the Standalone app from your Desktop.
echo.
pause
