@echo off
echo === BeatGangsta Rack v2.1.0 Builder (Windows VST3 + Standalone + Scanner) ===
cmake -B build -DCMAKE_BUILD_TYPE=Release
if errorlevel 1 exit /b 1
cmake --build build --config Release --target BeatGangstaRack_VST3 BeatGangstaRack_Standalone BeatGangstaScanner
if errorlevel 1 exit /b 1

if not exist "prebuilt\win64" mkdir "prebuilt\win64"
rmdir /S /Q "prebuilt\win64\BeatGangsta Rack.vst3" >nul 2>&1
xcopy /E /I /Y "build\BeatGangstaRack_artefacts\Release\VST3\BeatGangsta Rack.vst3" "prebuilt\win64\BeatGangsta Rack.vst3\" >nul
copy /Y "build\BeatGangstaRack_artefacts\Release\Standalone\BeatGangsta Rack.exe" "prebuilt\win64\BeatGangsta Rack.exe" >nul
copy /Y "build\BeatGangstaScanner_artefacts\Release\BeatGangstaVST3Scanner.exe" "prebuilt\win64\BeatGangstaVST3Scanner.exe" >nul
if not exist "prebuilt\win64\BeatGangsta Rack.vst3\Contents\Resources" mkdir "prebuilt\win64\BeatGangsta Rack.vst3\Contents\Resources"
copy /Y "build\BeatGangstaScanner_artefacts\Release\BeatGangstaVST3Scanner.exe" "prebuilt\win64\BeatGangsta Rack.vst3\Contents\Resources\BeatGangstaVST3Scanner.exe" >nul

call "%~dp0Install_BeatGangsta_Rack_Windows.bat"
