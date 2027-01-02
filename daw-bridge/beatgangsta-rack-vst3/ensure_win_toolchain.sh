#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
IN_APP_TOOLS="$APP_ROOT/.tools"
TOOLS_DIR="/var/tmp/bg-tools"
mkdir -p "$TOOLS_DIR/bin" "$TOOLS_DIR/dl"

# 1. CMake (reuse .tools/cmake only if complete with share/; otherwise fetch slim CMake once into /var/tmp/bg-tools)
if [ -f "$IN_APP_TOOLS/cmake/bin/cmake" ] && [ -d "$IN_APP_TOOLS/cmake/share" ]; then
  chmod +x "$IN_APP_TOOLS/cmake/bin/"* || true
  ln -sf "$IN_APP_TOOLS/cmake/bin/cmake" "$TOOLS_DIR/bin/cmake"
elif [ ! -x "$TOOLS_DIR/cmake/bin/cmake" ] || [ ! -d "$TOOLS_DIR/cmake/share" ]; then
  echo "[bg-tools] Installing slim CMake 3.31.6 into $TOOLS_DIR/cmake..."
  rm -rf "$TOOLS_DIR/cmake" && mkdir -p "$TOOLS_DIR/cmake"
  curl -fsSL "https://github.com/Kitware/CMake/releases/download/v3.31.6/cmake-3.31.6-linux-x86_64.tar.gz" | \
    tar -xz --strip-components=1 -C "$TOOLS_DIR/cmake" \
      --exclude='*/doc/*' --exclude='*/man/*' --exclude='*/bin/cmake-gui' \
      --exclude='*/bin/ccmake' --exclude='*/bin/cpack' --exclude='*/bin/ctest'
  chmod +x "$TOOLS_DIR/cmake/bin/"*
  ln -sf "$TOOLS_DIR/cmake/bin/cmake" "$TOOLS_DIR/bin/cmake"
else
  chmod +x "$TOOLS_DIR/cmake/bin/"*
  ln -sf "$TOOLS_DIR/cmake/bin/cmake" "$TOOLS_DIR/bin/cmake"
fi

# 2. Ninja (reuse bundled .tools/bin/ninja first)
if [ -f "$IN_APP_TOOLS/bin/ninja" ]; then
  chmod +x "$IN_APP_TOOLS/bin/ninja" || true
  ln -sf "$IN_APP_TOOLS/bin/ninja" "$TOOLS_DIR/bin/ninja"
elif [ ! -x "$TOOLS_DIR/bin/ninja" ]; then
  echo "[bg-tools] Installing Ninja 1.12.1 into $TOOLS_DIR/bin/ninja..."
  curl -fsSL "https://github.com/ninja-build/ninja/releases/download/v1.12.1/ninja-linux.zip" -o "$TOOLS_DIR/dl/ninja.zip"
  python3 -c "
import zipfile
with zipfile.ZipFile('$TOOLS_DIR/dl/ninja.zip') as zf:
    zf.extractall('$TOOLS_DIR/bin')
"
  rm -f "$TOOLS_DIR/dl/ninja.zip"
fi
chmod +x "$TOOLS_DIR/bin/ninja"
printf '#!/bin/sh\nexit 0\n' > "$TOOLS_DIR/bin/attrib"
chmod +x "$TOOLS_DIR/bin/attrib"
printf '#!/bin/sh\nexit 0\n' > "$TOOLS_DIR/bin/juce_vst3_helper"
chmod +x "$TOOLS_DIR/bin/juce_vst3_helper"

# 3. LLVM-MinGW 20241217 (slim x86_64 UCRT into /var/tmp/bg-tools/llvm-mingw)
if [ -x "$IN_APP_TOOLS/llvm-mingw/bin/x86_64-w64-mingw32-clang++" ]; then
  ln -sfn "$IN_APP_TOOLS/llvm-mingw" "$TOOLS_DIR/llvm-mingw"
elif [ ! -x "$TOOLS_DIR/llvm-mingw/bin/x86_64-w64-mingw32-clang++" ]; then
  echo "[bg-tools] Installing slim LLVM-MinGW (x86_64 UCRT) into $TOOLS_DIR/llvm-mingw..."
  curl -fsSL "https://github.com/mstorsjo/llvm-mingw/releases/download/20241217/llvm-mingw-20241217-ucrt-ubuntu-20.04-x86_64.tar.xz" -o "$TOOLS_DIR/dl/llvm-mingw.tar.xz"
  rm -rf "$TOOLS_DIR/llvm-mingw" && mkdir -p "$TOOLS_DIR/llvm-mingw"
  python3 - <<'PYEOF'
import tarfile
dst = "/var/tmp/bg-tools/llvm-mingw"
skip_prefixes = (
    "i686-w64-mingw32/",
    "armv7-w64-mingw32/",
    "aarch64-w64-mingw32/",
    "share/man/",
    "share/doc/",
    "python/",
    "bin/i686-",
    "bin/armv7-",
    "bin/aarch64-",
    "bin/lldb",
    "bin/clang-format",
    "bin/clang-tidy",
    "bin/opt",
    "bin/llvm-as",
    "bin/llvm-dis",
    "bin/llvm-mca",
    "bin/llvm-cov",
    "bin/llvm-profdata",
)
with tarfile.open("/var/tmp/bg-tools/dl/llvm-mingw.tar.xz", "r:xz") as tf:
    for m in tf:
        parts = m.name.split("/", 1)
        if len(parts) < 2 or not parts[1]:
            continue
        rel = parts[1]
        if any(rel.startswith(p) for p in skip_prefixes):
            continue
        m.name = rel
        if rel.startswith("lib/clang/") and ("aarch64" in rel or "arm" in rel or "i386" in rel or "i686" in rel):
            continue
        tf.extract(m, dst)
PYEOF
  rm -f "$TOOLS_DIR/dl/llvm-mingw.tar.xz"
fi

# 4. Headless X11 / FreeType headers for host juceaide bootstrap
if [ ! -f "$TOOLS_DIR/x11-sysroot/usr/include/X11/Xlib.h" ]; then
  echo "[bg-tools] Installing headless X11/FreeType headers into $TOOLS_DIR/x11-sysroot..."
  mkdir -p "$TOOLS_DIR/apt/lists/partial" "$TOOLS_DIR/apt/cache/archives/partial" "$TOOLS_DIR/xdebs" "$TOOLS_DIR/x11-sysroot"
  apt-get -o Dir::State::lists="$TOOLS_DIR/apt/lists" -o Dir::Cache::archives="$TOOLS_DIR/apt/cache/archives" -o Debug::NoLocking=1 update -qq
  (cd "$TOOLS_DIR/xdebs" && apt-get -o Dir::State::lists="$TOOLS_DIR/apt/lists" -o Dir::Cache::archives="$TOOLS_DIR/apt/cache/archives" -o Debug::NoLocking=1 download -qq libx11-dev libxext-dev libxrandr-dev libxinerama-dev libxcursor-dev x11proto-dev libxrender-dev libxfixes-dev libfreetype-dev)
  for f in "$TOOLS_DIR/xdebs/"*.deb; do
    dpkg-deb -x "$f" "$TOOLS_DIR/x11-sysroot"
  done
  rm -rf "$TOOLS_DIR/apt" "$TOOLS_DIR/xdebs" "$TOOLS_DIR/x11-sysroot/usr/lib" "$TOOLS_DIR/x11-sysroot/usr/share"
fi

# 5. JUCE 8.0.4 (reuse .tools/juce only if complete; otherwise slim download)
if [ -f "$IN_APP_TOOLS/juce/modules/juce_graphics/juce_graphics.h" ]; then
  ln -sfn "$IN_APP_TOOLS/juce" "$TOOLS_DIR/juce"
elif [ ! -f "$TOOLS_DIR/juce/modules/juce_graphics/juce_graphics.h" ]; then
  echo "[bg-tools] Installing slim JUCE 8.0.4 into $TOOLS_DIR/juce..."
  rm -rf "$TOOLS_DIR/juce" && mkdir -p "$TOOLS_DIR/juce"
  curl -fsSL "https://github.com/juce-framework/JUCE/archive/refs/tags/8.0.4.tar.gz" | \
    tar -xz --strip-components=1 -C "$TOOLS_DIR/juce" \
      --exclude='*/examples/*' --exclude='*/docs/*' \
      --exclude='*/extras/Projucer/*' --exclude='*/extras/AudioPluginHost/*' \
      --exclude='*/extras/NetworkGraphicsDemo/*' --exclude='*/extras/UnitTestRunner/*' \
      --exclude='*/extras/WindowsDLL/*' --exclude='*/extras/AudioPerformanceTest/*' \
      --exclude='*/extras/BinaryBuilder/*' --exclude='*/extras/BLOCKS/*'
fi

# Restore full fast-build patches (-g0 -O0, JUCE_USE_FREETYPE=0, prebuilt juceaide hook, MinGW compat)
python3 - <<'PYEOF'
from pathlib import Path

juce = Path('/var/tmp/bg-tools/juce').resolve()

ms = juce / 'extras/Build/CMake/JUCEModuleSupport.cmake'
txt = ms.read_text()
old = '        if(module_linuxpackages)\n'
if old in txt and 'AND NOT JUCE_BUILD_HELPER_TOOLS' not in txt:
    ms.write_text(txt.replace(old, '        if(module_linuxpackages AND NOT JUCE_BUILD_HELPER_TOOLS)\n', 1))

utils = juce / 'extras/Build/CMake/JUCEUtils.cmake'
utxt = utils.read_text()
old_u = 'if((CMAKE_SYSTEM_NAME STREQUAL "Linux") OR (CMAKE_SYSTEM_NAME MATCHES ".*BSD"))'
if old_u in utxt and 'AND NOT JUCE_BUILD_HELPER_TOOLS' not in utxt:
    utils.write_text(utxt.replace(old_u, 'if(((CMAKE_SYSTEM_NAME STREQUAL "Linux") OR (CMAKE_SYSTEM_NAME MATCHES ".*BSD")) AND NOT JUCE_BUILD_HELPER_TOOLS)', 1))

ja = juce / 'extras/Build/juceaide/CMakeLists.txt'
jtxt = ja.read_text()
if '/var/tmp/bg-tools/x11-sysroot' not in jtxt:
    jtxt = jtxt.replace(
        'if(JUCE_BUILD_HELPER_TOOLS)\n',
        'if(JUCE_BUILD_HELPER_TOOLS)\n'
        '    include_directories(SYSTEM "/var/tmp/bg-tools/x11-sysroot/usr/include" "/var/tmp/bg-tools/x11-sysroot/usr/include/freetype2")\n',
        1
    )
    jtxt = jtxt.replace(
        '    target_sources(juceaide PRIVATE Main.cpp)\n',
        '    target_sources(juceaide PRIVATE Main.cpp)\n    target_compile_options(juceaide PRIVATE -g0 -O0 -fno-var-tracking)\n',
        1
    )
    jtxt = jtxt.replace(
        '            "-DCMAKE_BUILD_TYPE=Debug"\n',
        '            "-DCMAKE_BUILD_TYPE=Debug"\n            "-DCMAKE_CXX_FLAGS_DEBUG=-g0 -O0"\n            "-DCMAKE_C_FLAGS_DEBUG=-g0 -O0"\n',
        1
    )
    jtxt = jtxt.replace(
        '        juce::juce_recommended_warning_flags)\n',
        '        )\n',
        1
    )
    jtxt = jtxt.replace(
        '        JUCE_USE_CURL=0\n',
        '        JUCE_USE_CURL=0\n        JUCE_USE_FREETYPE=0\n        JUCE_USE_FONTCONFIG=0\n',
        1
    )
    jtxt = jtxt.replace(
        'else()\n    message(STATUS "Configuring juceaide")',
        'else()\n'
        '    if(EXISTS "/var/tmp/bg-tools/bin/juceaide")\n'
        '        add_executable(juceaide IMPORTED GLOBAL)\n'
        '        set_target_properties(juceaide PROPERTIES IMPORTED_LOCATION "/var/tmp/bg-tools/bin/juceaide")\n'
        '        add_executable(juce::juceaide ALIAS juceaide)\n'
        '        set(JUCE_JUCEAIDE_NAME "juceaide" CACHE INTERNAL "The name of the juceaide program")\n'
        '        return()\n'
        '    endif()\n'
        '    message(STATUS "Configuring juceaide")',
        1
    )
    ja.write_text(jtxt)

fl = juce / 'modules/juce_graphics/native/juce_Fonts_linux.cpp'
ftxt = fl.read_text()
if '#if JUCE_USE_FREETYPE' not in ftxt:
    ftxt = ftxt.replace(
        'static std::unique_ptr<XmlElement> findFontsConfFile()',
        '#if JUCE_USE_FREETYPE\nstatic std::unique_ptr<XmlElement> findFontsConfFile()',
        1
    )
    ftxt = ftxt.replace(
        'StringArray Font::findAllTypefaceStyles (const String& family)\n{\n    return FTTypefaceList::getInstance()->findAllTypefaceStyles (family);\n}',
        'StringArray Font::findAllTypefaceStyles (const String& family)\n{\n    return FTTypefaceList::getInstance()->findAllTypefaceStyles (family);\n}\n#else\nvoid Typeface::scanFolderForFonts (const File&) {}\nStringArray Font::findAllTypefaceNames() { return {}; }\nStringArray Font::findAllTypefaceStyles (const String&) { return {}; }\nTypeface::Ptr Typeface::createSystemTypefaceFor (const Font&) { return {}; }\nTypeface::Ptr Typeface::createSystemTypefaceFor (Span<const std::byte>) { return {}; }\nTypeface::Ptr Typeface::findSystemTypeface() { return {}; }\n#endif',
        1
    )
    ftxt = ftxt.replace(
        '    static String getDefaultSansSerifFontName()\n    {\n',
        '    static String getDefaultSansSerifFontName()\n    {\n       #if JUCE_USE_FREETYPE\n',
        1
    )
    ftxt = ftxt.replace(
        '        return pickBestFont (allFonts, targets);\n    }\n\n    static String getDefaultSerifFontName()',
        '        return pickBestFont (allFonts, targets);\n       #else\n        return "Sans";\n       #endif\n    }\n\n    static String getDefaultSerifFontName()',
        1
    )
    ftxt = ftxt.replace(
        '    static String getDefaultSerifFontName()\n    {\n',
        '    static String getDefaultSerifFontName()\n    {\n       #if JUCE_USE_FREETYPE\n',
        1
    )
    ftxt = ftxt.replace(
        '        return pickBestFont (allFonts, targets);\n    }\n\n    static String getDefaultMonospacedFontName()',
        '        return pickBestFont (allFonts, targets);\n       #else\n        return "Serif";\n       #endif\n    }\n\n    static String getDefaultMonospacedFontName()',
        1
    )
    ftxt = ftxt.replace(
        '    static String getDefaultMonospacedFontName()\n    {\n',
        '    static String getDefaultMonospacedFontName()\n    {\n       #if JUCE_USE_FREETYPE\n',
        1
    )
    ftxt = ftxt.replace(
        '        return pickBestFont (allFonts, targets);\n    }\n\n    JUCE_DECLARE_NON_COPYABLE',
        '        return pickBestFont (allFonts, targets);\n       #else\n        return "Mono";\n       #endif\n    }\n\n    JUCE_DECLARE_NON_COPYABLE',
        1
    )
    ftxt = ftxt.replace(
        'Typeface::Ptr Font::Native::getDefaultPlatformTypefaceForFont (const Font& font)\n{\n',
        'Typeface::Ptr Font::Native::getDefaultPlatformTypefaceForFont (const Font& font)\n{\n   #if JUCE_USE_FREETYPE\n',
        1
    )
    ftxt = ftxt.replace(
        '    return Typeface::createSystemTypefaceFor (f);\n}',
        '    return Typeface::createSystemTypefaceFor (f);\n   #else\n    ignoreUnused (font);\n    return {};\n   #endif\n}',
        1
    )
    fl.write_text(ftxt)

uia = juce / 'modules/juce_gui_basics/native/accessibility/juce_UIATextProvider_windows.h'
ut = uia.read_text().replace('\r\n', '\n')
if 'CaretPosition_Unknown = 0' not in ut and 'auto caretPos = [&]' in ut:
    ut = ut.replace(
        'auto caretPos = [&]',
        '#if defined(__MINGW32__)\n'
        '                        enum { CaretPosition_Unknown = 0, CaretPosition_EndOfLine = 1, CaretPosition_BeginningOfLine = 2 };\n'
        '                       #endif\n'
        '                        auto caretPos = [&]',
        1
    )
    uia.write_text(ut)

jc = juce / 'modules/juce_core/juce_core.cpp'
jct = jc.read_text()
if '<Dbghelp.h>' in jct:
    jc.write_text(jct.replace('<Dbghelp.h>', '<dbghelp.h>'))

wma = juce / 'modules/juce_audio_formats/codecs/juce_WindowsMediaAudioFormat.cpp'
wt = wma.read_text()
if '0xC00D0BCFL' not in wt:
    wma.write_text(wt.replace('namespace juce', '#ifndef NS_E_NO_MORE_SAMPLES\n #define NS_E_NO_MORE_SAMPLES ((HRESULT) 0xC00D0BCFL)\n#endif\nnamespace juce', 1))
PYEOF

# 6. CMake toolchain file
cat > "$TOOLS_DIR/mingw-w64-x86_64.cmake" <<'EOF'
set(CMAKE_SYSTEM_NAME Windows)
set(CMAKE_SYSTEM_PROCESSOR x86_64)

set(TOOLCHAIN_BIN "/var/tmp/bg-tools/llvm-mingw/bin")

set(CMAKE_C_COMPILER "${TOOLCHAIN_BIN}/x86_64-w64-mingw32-clang")
set(CMAKE_CXX_COMPILER "${TOOLCHAIN_BIN}/x86_64-w64-mingw32-clang++")
set(CMAKE_RC_COMPILER "${TOOLCHAIN_BIN}/x86_64-w64-mingw32-windres")
set(CMAKE_AR "${TOOLCHAIN_BIN}/x86_64-w64-mingw32-ar")
set(CMAKE_RANLIB "${TOOLCHAIN_BIN}/x86_64-w64-mingw32-ranlib")
set(CMAKE_STRIP "${TOOLCHAIN_BIN}/x86_64-w64-mingw32-strip")

set(CMAKE_FIND_ROOT_PATH "/var/tmp/bg-tools/llvm-mingw/x86_64-w64-mingw32")
set(CMAKE_FIND_ROOT_PATH_MODE_PROGRAM NEVER)
set(CMAKE_FIND_ROOT_PATH_MODE_LIBRARY ONLY)
set(CMAKE_FIND_ROOT_PATH_MODE_INCLUDE ONLY)
EOF

rm -rf "$TOOLS_DIR/dl"
echo "[bg-tools] Ready at $TOOLS_DIR"
