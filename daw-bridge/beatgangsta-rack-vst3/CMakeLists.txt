cmake_minimum_required(VERSION 3.22)
if(APPLE)
  set(CMAKE_OSX_ARCHITECTURES "x86_64;arm64" CACHE STRING "Build macOS Universal Binary" FORCE)
endif()

project(BeatGangstaRack VERSION 2.1.0)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# Reuse cached JUCE outside workspace sync tree (/var/tmp/bg-tools/juce) or .tools/juce
if(EXISTS "/var/tmp/bg-tools/juce/CMakeLists.txt")
  set(FETCHCONTENT_SOURCE_DIR_JUCE "/var/tmp/bg-tools/juce" CACHE PATH "Local JUCE cache" FORCE)
elseif(EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/../../.tools/juce/CMakeLists.txt")
  set(FETCHCONTENT_SOURCE_DIR_JUCE "${CMAKE_CURRENT_SOURCE_DIR}/../../.tools/juce" CACHE PATH "Local JUCE cache" FORCE)
endif()

include(FetchContent)
FetchContent_Declare(
  JUCE
  GIT_REPOSITORY https://github.com/juce-framework/JUCE.git
  GIT_TAG 8.0.4
)
FetchContent_MakeAvailable(JUCE)

if(APPLE)
  set(BG_PLUGIN_FORMATS VST3 AU Standalone)
  set(BG_HOST_AU 1)
  set(BG_USE_CURL 0)
elseif(WIN32)
  set(BG_PLUGIN_FORMATS VST3 Standalone)
  set(BG_HOST_AU 0)
  set(BG_USE_CURL 0)
else()
  set(BG_PLUGIN_FORMATS VST3 Standalone)
  set(BG_HOST_AU 0)
  set(BG_USE_CURL 1)
endif()

juce_add_binary_data(BeatGangstaRackAssets
  SOURCES
    Resources/beatgangsta_mascot.png
)

juce_add_plugin(BeatGangstaRack
  COMPANY_NAME "BeatGangsta"
  IS_SYNTH FALSE
  NEEDS_MIDI_INPUT FALSE
  NEEDS_MIDI_OUTPUT FALSE
  IS_MIDI_EFFECT FALSE
  EDITOR_WANTS_KEYBOARD_FOCUS TRUE
  COPY_PLUGIN_AFTER_BUILD FALSE
  PLUGIN_MANUFACTURER_CODE BtGn
  PLUGIN_CODE BgRk
  ICON_BIG "${CMAKE_CURRENT_SOURCE_DIR}/Resources/beatgangsta_mascot.png"
  ICON_SMALL "${CMAKE_CURRENT_SOURCE_DIR}/Resources/beatgangsta_mascot.png"
  FORMATS ${BG_PLUGIN_FORMATS}
  PRODUCT_NAME "BeatGangsta Rack"
)

target_sources(BeatGangstaRack
  PRIVATE
    Source/PluginProcessor.cpp
    Source/PluginProcessor.h
    Source/PluginEditor.cpp
    Source/PluginEditor.h
    Source/PluginDataModels.h
    Source/OneShotAnalyzer.h
    Source/SteinbergPresetWriter.h
)

target_compile_definitions(BeatGangstaRack
  PUBLIC
    JUCE_VST3_CAN_REPLACE_VST2=0
    JUCE_PLUGINHOST_VST3=1
    JUCE_PLUGINHOST_AU=${BG_HOST_AU}
    JUCE_WEB_BROWSER=0
    JUCE_USE_CURL=${BG_USE_CURL}
    JUCE_LOAD_CURL_SYMBOLS_LAZILY=${BG_USE_CURL}
    JUCE_USE_MP3AUDIOFORMAT=1
)

option(BG_ENABLE_LTO "Enable Link-Time Optimization" OFF)

target_link_libraries(BeatGangstaRack
  PRIVATE
    BeatGangstaRackAssets
    juce::juce_audio_utils
    juce::juce_audio_formats
    juce::juce_audio_processors
    juce::juce_dsp
  PUBLIC
    juce::juce_recommended_config_flags
    $<$<BOOL:${BG_ENABLE_LTO}>:juce::juce_recommended_lto_flags>
    juce::juce_recommended_warning_flags
)

if(MINGW)
  # Ensure standalone EXE, VST3 bundle & Scanner link C++/pthread runtimes statically and embed ComCtl32 v6 manifest (TaskDialogIndirect)
  target_sources(BeatGangstaRack PRIVATE Source/MinGWCompat.cpp)
  if(TARGET BeatGangstaRack_Standalone)
    target_sources(BeatGangstaRack_Standalone PRIVATE Resources/BeatGangstaRack_exe.rc)
  endif()
  if(TARGET BeatGangstaRack_VST3)
    target_sources(BeatGangstaRack_VST3 PRIVATE Resources/BeatGangstaRack_dll.rc)
  endif()

  set(BG_MINGW_WIN32_LIBS
    ws2_32 wininet winmm version shlwapi advapi32 user32 gdi32 shell32
    ole32 oleaut32 uuid comdlg32 comctl32 imm32 dwmapi vfw32 dbghelp
    rpcrt4 psapi propsys d3d11 dxgi d2d1 dwrite dcomp windowscodecs
    uiautomationcore oleacc mf mfplat mfuuid wmcodecdspuuid msacm32 crypt32
    sapi ksguid ksuser
  )
  foreach(tgt BeatGangstaRack BeatGangstaRack_VST3 BeatGangstaRack_Standalone)
    if(TARGET ${tgt})
      target_link_options(${tgt} PRIVATE -static -static-libgcc -static-libstdc++)
      target_link_libraries(${tgt} PRIVATE ${BG_MINGW_WIN32_LIBS})
    endif()
  endforeach()
endif()

juce_add_console_app(BeatGangstaScanner
  PRODUCT_NAME "BeatGangstaVST3Scanner"
)

target_sources(BeatGangstaScanner
  PRIVATE
    Source/ScannerMain.cpp
    Source/SteinbergPresetWriter.h
)

target_compile_definitions(BeatGangstaScanner
  PUBLIC
    JUCE_PLUGINHOST_VST3=1
    JUCE_PLUGINHOST_AU=${BG_HOST_AU}
    JUCE_WEB_BROWSER=0
    JUCE_USE_CURL=0
)

target_link_libraries(BeatGangstaScanner
  PRIVATE
    juce::juce_audio_processors
)

if(MINGW)
  target_sources(BeatGangstaScanner PRIVATE Source/MinGWCompat.cpp Resources/BeatGangstaRack_exe.rc)
  target_link_options(BeatGangstaScanner PRIVATE -static -static-libgcc -static-libstdc++)
  target_link_libraries(BeatGangstaScanner PRIVATE ${BG_MINGW_WIN32_LIBS})
endif()

