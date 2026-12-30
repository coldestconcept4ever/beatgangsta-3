#if defined(__MINGW32__)
#define JUCE_CORE_INCLUDE_COM_SMART_PTR 1
#define JUCE_CORE_INCLUDE_NATIVE_HEADERS 1
#include <juce_core/juce_core.h>
#include <dxgi1_3.h>
#include <d2d1_3.h>

// MinGW/Clang resolves __uuidof on juce::ComSmartPtr<T> wrapper types instead of unwrapping T.
// Provide explicit specializations forwarding to the underlying Win32 COM interface UUIDs.
template <>
const GUID& __mingw_uuidof<juce::ComSmartPtr<IDXGISurface>>()
{
    return IID_IDXGISurface;
}

template <>
const GUID& __mingw_uuidof<juce::ComSmartPtr<IDXGIDevice>>()
{
    return IID_IDXGIDevice;
}
#endif
