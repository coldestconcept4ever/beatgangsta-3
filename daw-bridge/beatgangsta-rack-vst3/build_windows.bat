@echo off
echo === BeatGangsta Rack Builder (Windows VST3 + Standalone) ===
cmake -B build -DCMAKE_BUILD_TYPE=Release
if errorlevel 1 exit /b 1
cmake --build build --config Release
if errorlevel 1 exit /b 1
if not exist "%CommonProgramFiles%\VST3" mkdir "%CommonProgramFiles%\VST3"
xcopy /E /I /Y "build\BeatGangstaRack_artefacts\Release\VST3\BeatGangsta Rack.vst3" "%CommonProgramFiles%\VST3\BeatGangsta Rack.vst3"
echo Installed BeatGangsta Rack.vst3 to %CommonProgramFiles%\VST3\
pause
