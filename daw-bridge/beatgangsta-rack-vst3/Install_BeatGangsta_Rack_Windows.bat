@echo off
setlocal enabledelayedexpansion
title BeatGangsta Rack VST3 & Standalone Installer (v2.1.0)

:: Auto-elevate to Administrator if C:\Program Files\Common Files\VST3 needs replacing
net session >nul 2>&1
if not %errorlevel%==0 (
    echo Requesting Administrator permission to cleanly replace any older BeatGangsta Rack versions...
    powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    exit /b 0
)

echo ========================================================
echo   BeatGangsta Rack v2.1.0 - Clean Upgrade Installer
echo ========================================================
echo.

set "SRC_DIR=%~dp0"
set "VST3_SRC=%SRC_DIR%BeatGangsta Rack.vst3"
set "EXE_SRC=%SRC_DIR%BeatGangsta Rack.exe"
set "SCANNER_SRC=%SRC_DIR%BeatGangstaVST3Scanner.exe"

if not exist "%VST3_SRC%" (
    echo [ERROR] Could not find "BeatGangsta Rack.vst3" next to this installer.
    echo Make sure you extracted the entire ZIP folder before running!
    pause
    exit /b 1
)

echo Stopping any running BeatGangsta Rack instances...
taskkill /F /IM "BeatGangsta Rack.exe" >nul 2>&1
taskkill /F /IM "BeatGangstaVST3Scanner.exe" >nul 2>&1
timeout /t 1 /nobreak >nul

:: Clean up ALL previous VST3 installations across system & user plugin folders
set "SYS_VST3=%CommonProgramFiles%\VST3"
set "SYS_VST3_86=%CommonProgramFiles(x86)%\VST3"
set "USR_VST3=%LOCALAPPDATA%\Programs\Common\VST3"
set "VST2_DIR=%ProgramFiles%\VSTPlugins"

for %%D in ("%SYS_VST3%" "%SYS_VST3_86%" "%USR_VST3%" "%VST2_DIR%") do (
    if exist "%%~D" (
        for /d %%P in ("%%~D\BeatGangsta*.vst3") do (
            echo Removing old VST3 bundle: %%~P
            rmdir /S /Q "%%~P" >nul 2>&1
        )
        for %%F in ("%%~D\BeatGangsta*.vst3" "%%~D\BeatGangsta*.dll") do (
            del /F /Q "%%~F" >nul 2>&1
        )
    )
)

echo Installing fresh BeatGangsta Rack.vst3 (v2.1.0)...
if not exist "%SYS_VST3%" mkdir "%SYS_VST3%" 2>nul
xcopy /E /I /Y "%VST3_SRC%" "%SYS_VST3%\BeatGangsta Rack.vst3\" >nul 2>&1
if %errorlevel%==0 (
    set "DEST_VST3=%SYS_VST3%\BeatGangsta Rack.vst3"
) else (
    if not exist "%USR_VST3%" mkdir "%USR_VST3%"
    xcopy /E /I /Y "%VST3_SRC%" "%USR_VST3%\BeatGangsta Rack.vst3\" >nul 2>&1
    set "DEST_VST3=%USR_VST3%\BeatGangsta Rack.vst3"
)

echo [OK] Installed single VST3 copy to: %DEST_VST3%

if exist "%EXE_SRC%" (
    set "APP_DIR=%LOCALAPPDATA%\Programs\BeatGangsta Rack"
    if exist "!APP_DIR!" (
        echo Removing old Standalone version in !APP_DIR!...
        rmdir /S /Q "!APP_DIR!" >nul 2>&1
    )
    mkdir "!APP_DIR!" >nul 2>&1
    copy /Y "%EXE_SRC%" "!APP_DIR!\BeatGangsta Rack.exe" >nul
    if exist "%SCANNER_SRC%" (
        copy /Y "%SCANNER_SRC%" "!APP_DIR!\BeatGangstaVST3Scanner.exe" >nul
    )
    echo [OK] Installed Standalone app to: !APP_DIR!\BeatGangsta Rack.exe

    :: Refresh Desktop & Start Menu shortcuts cleanly with embedded mascot icon
    set "DESK_DIR=%USERPROFILE%\Desktop"
    del /F /Q "!DESK_DIR!\BeatGangsta*.lnk" >nul 2>&1
    set "START_DIR=%APPDATA%\Microsoft\Windows\Start Menu\Programs"
    del /F /Q "!START_DIR!\BeatGangsta*.lnk" >nul 2>&1

    powershell -NoProfile -Command "$ws = New-Object -COM WScript.Shell; foreach ($p in @([Environment]::GetFolderPath('Desktop') + '\BeatGangsta Rack.lnk', [Environment]::GetFolderPath('Programs') + '\BeatGangsta Rack.lnk')) { $s = $ws.CreateShortcut($p); $s.TargetPath = '!APP_DIR!\BeatGangsta Rack.exe'; $s.IconLocation = '!APP_DIR!\BeatGangsta Rack.exe,0'; $s.Save() }" >nul 2>&1
    echo [OK] Updated Desktop & Start Menu shortcuts with BeatGangsta mascot icon.
)

echo.
echo Upgrade complete! Older versions were removed so only BeatGangsta Rack v2.1.0 remains.
echo Rescan plugins in your DAW or launch "BeatGangsta Rack" from your Desktop / Start Menu.
echo.
pause
