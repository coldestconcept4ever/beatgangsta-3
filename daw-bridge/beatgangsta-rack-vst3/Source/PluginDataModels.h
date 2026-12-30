#pragma once
#include <juce_core/juce_core.h>
#include <juce_audio_processors/juce_audio_processors.h>
#include <juce_graphics/juce_graphics.h>
#include <vector>

namespace beatgangsta
{

enum class VstTheme
{
    Coldest = 0,
    CrazyBird = 1,
    HustleTime = 2,
    ChefMode = 3
};

inline juce::String vstThemeToKey (VstTheme t)
{
    switch (t)
    {
        case VstTheme::CrazyBird:  return "crazy-bird";
        case VstTheme::HustleTime: return "hustle-time";
        case VstTheme::ChefMode:   return "chef-mode";
        case VstTheme::Coldest:
        default:                   return "coldest";
    }
}

inline juce::String vstThemeToLabel (VstTheme t)
{
    switch (t)
    {
        case VstTheme::CrazyBird:  return "Crazy Bird";
        case VstTheme::HustleTime: return "Hustle Time";
        case VstTheme::ChefMode:   return "Chef Mode";
        case VstTheme::Coldest:
        default:                   return "Coldest";
    }
}

inline VstTheme vstThemeFromKey (const juce::String& k)
{
    const auto lower = k.trim().toLowerCase();
    if (lower == "crazy-bird" || lower == "crazybird")   return VstTheme::CrazyBird;
    if (lower == "hustle-time" || lower == "hustletime") return VstTheme::HustleTime;
    if (lower == "chef-mode" || lower == "chefmode")     return VstTheme::ChefMode;
    return VstTheme::Coldest;
}

struct VstThemePalette
{
    bool isDark = false;
    juce::Colour canvasBg;
    juce::Colour headerBg;
    juce::Colour shellCard;
    juce::Colour innerCard;
    juce::Colour elevatedCard;
    juce::Colour border;
    juce::Colour heading;
    juce::Colour subtext;
    juce::Colour muted;
    juce::Colour accent;
    juce::Colour accentSecondary;
    juce::Colour primaryBtnBg;
    juce::Colour primaryBtnFg;
    juce::Colour secondaryBtnBg;
    juce::Colour secondaryBtnFg;
    juce::Colour inputBg;
    juce::Colour inputFg;
    juce::Colour barBg;
    juce::Colour barFillStart;
    juce::Colour barFillEnd;
    juce::Colour badgeSuccessBg;
    juce::Colour badgeSuccessFg;
    juce::Colour badgeWarnBg;
    juce::Colour badgeWarnFg;
    juce::Colour badgeErrorBg;
    juce::Colour badgeErrorFg;
};

inline VstThemePalette getVstThemePalette (VstTheme t)
{
    switch (t)
    {
        case VstTheme::CrazyBird:
            return {
                true,
                juce::Colour (0xff0c0202),
                juce::Colour (0xff160404),
                juce::Colour (0xff1a0505),
                juce::Colour (0xff110303),
                juce::Colour (0xff2b0909),
                juce::Colour (0xff7f1d1d),
                juce::Colour (0xffffffff),
                juce::Colour (0xfffecaca),
                juce::Colour (0xfffca5a5),
                juce::Colour (0xffef4444),
                juce::Colour (0xfffb7185),
                juce::Colour (0xffdc2626),
                juce::Colour (0xffffffff),
                juce::Colour (0xff450a0a),
                juce::Colour (0xfffecaca),
                juce::Colour (0xff100303),
                juce::Colour (0xffffffff),
                juce::Colour (0xff2a0808),
                juce::Colour (0xffdc2626),
                juce::Colour (0xfffb7185),
                juce::Colour (0xff064e3b),
                juce::Colour (0xff6ee7b7),
                juce::Colour (0xff451a03),
                juce::Colour (0xfffcd34d),
                juce::Colour (0xff4c0519),
                juce::Colour (0xfffda4af)
            };

        case VstTheme::HustleTime:
            return {
                true,
                juce::Colour (0xff03120c),
                juce::Colour (0xff051a12),
                juce::Colour (0xff062016),
                juce::Colour (0xff04150f),
                juce::Colour (0xff0b2e20),
                juce::Colour (0xff854d0e),
                juce::Colour (0xffffffff),
                juce::Colour (0xfffef08a),
                juce::Colour (0xff94a3b8),
                juce::Colour (0xffeab308),
                juce::Colour (0xff10b981),
                juce::Colour (0xffeab308),
                juce::Colour (0xff051a12),
                juce::Colour (0xff0b3324),
                juce::Colour (0xfffef08a),
                juce::Colour (0xff04140e),
                juce::Colour (0xffffffff),
                juce::Colour (0xff04150f),
                juce::Colour (0xff10b981),
                juce::Colour (0xffeab308),
                juce::Colour (0xff064e3b),
                juce::Colour (0xff34d399),
                juce::Colour (0xff451a03),
                juce::Colour (0xfffbbf24),
                juce::Colour (0xff450a0a),
                juce::Colour (0xfffca5a5)
            };

        case VstTheme::ChefMode:
            return {
                false,
                juce::Colour (0xfffff7ed),
                juce::Colour (0xffffffff),
                juce::Colour (0xffffffff),
                juce::Colour (0xffffedd5),
                juce::Colour (0xffffffff),
                juce::Colour (0xfffdba74),
                juce::Colour (0xff431407),
                juce::Colour (0xffea580c),
                juce::Colour (0xff64748b),
                juce::Colour (0xfff97316),
                juce::Colour (0xfff59e0b),
                juce::Colour (0xfff97316),
                juce::Colour (0xffffffff),
                juce::Colour (0xffffedd5),
                juce::Colour (0xffc2410c),
                juce::Colour (0xffffffff),
                juce::Colour (0xff0f172a),
                juce::Colour (0xffffedd5),
                juce::Colour (0xfff97316),
                juce::Colour (0xfffbbf24),
                juce::Colour (0xffdcfce7),
                juce::Colour (0xff15803d),
                juce::Colour (0xfffef3c7),
                juce::Colour (0xffb45309),
                juce::Colour (0xfffee2e2),
                juce::Colour (0xffb91c1c)
            };

        case VstTheme::Coldest:
        default:
            return {
                false,
                juce::Colour (0xffeef7ff),
                juce::Colour (0xffffffff),
                juce::Colour (0xffffffff),
                juce::Colour (0xfff0f9ff),
                juce::Colour (0xffffffff),
                juce::Colour (0xffbae6fd),
                juce::Colour (0xff0c4a6e),
                juce::Colour (0xff0369a1),
                juce::Colour (0xff64748b),
                juce::Colour (0xff0ea5e9),
                juce::Colour (0xff38bdf8),
                juce::Colour (0xff0ea5e9),
                juce::Colour (0xffffffff),
                juce::Colour (0xffe0f2fe),
                juce::Colour (0xff0369a1),
                juce::Colour (0xffffffff),
                juce::Colour (0xff0f172a),
                juce::Colour (0xffe0f2fe),
                juce::Colour (0xff0284c7),
                juce::Colour (0xff22d3ee),
                juce::Colour (0xffdcfce7),
                juce::Colour (0xff15803d),
                juce::Colour (0xfffef3c7),
                juce::Colour (0xffb45309),
                juce::Colour (0xfffee2e2),
                juce::Colour (0xffb91c1c)
            };
    }
}

inline juce::String canonicalizePluginName (const juce::String& raw)
{
    auto s = raw.toLowerCase();
    const char* suffixes[] = { "(vst3)", "(vst2)", "(vst)", "(au)", "(aax)", "(x64)", "(x86)", "(64-bit)", "(64bit)", "(mono)", "(stereo)", "[vst3]", "[au]", "[64]" };
    for (const auto* suf : suffixes)
        s = s.replace (suf, "");

    juce::String out;
    for (int i = 0; i < s.length(); ++i)
    {
        auto c = s[i];
        if (juce::CharacterFunctions::isLetterOrDigit (c))
            out << c;
    }
    return out;
}

inline juce::String canonicalizePluginKey (const juce::String& vendor, const juce::String& name)
{
    return canonicalizePluginName (vendor) + "::" + canonicalizePluginName (name);
}

struct ScanFolderItem
{
    juce::String path;
    bool enabled = true;
    bool isDefault = false;
};

struct BeatGangstaGearItem
{
    juce::String vendor;
    juce::String name;
    juce::String type;
    juce::String version;
    juce::String canonicalKey;
    juce::String canonicalName;
};

struct DiscoveredVstItem
{
    juce::String name;
    juce::String manufacturer;
    juce::String identifier;
    juce::String uidHex;
    juce::String vst3Cid32;
    juce::String format;
    juce::String category;
    juce::String version;
    juce::String canonicalKey;
    juce::String canonicalName;
    bool inGearRack = false;
    bool isSyncing = false;
    bool schemaLearned = false;
    int parameterCount = 0;
    juce::String presetExt { ".vst3preset" };
    juce::String presetTemplateB64;
    juce::var parametersJson;
    juce::PluginDescription description;
};

struct HostedParamSnapshot
{
    int index = 0;
    juce::String id;
    juce::String name;
    juce::String label;
    float value = 0.0f;
    float defaultValue = 0.0f;
    int steps = 0;
};

struct CapturedPresetEntry
{
    juce::String pluginName;
    juce::String presetName;
    juce::String vst3Cid32;
    juce::String presetExt { ".vst3preset" };
    int paramCount = 0;
    juce::String filePath;
    bool syncedToDrive = false;
};

struct VaultSampleItem
{
    juce::String id;
    juce::String name;
    juce::String category;
    juce::String exactType;
    juce::String detectedKey;
    double fundamentalHz = 0.0;
    double punchFrequencyHz = 100.0;
    double attackMs = 5.0;
    double decayMs = 150.0;
    double durationSeconds = 0.5;
    juce::String driveFileId;
    juce::String ownerEmail;
};

struct AdminUserEntry
{
    juce::String uid;
    juce::String email;
    juce::String name;
    int credits = 0;
    juce::String role;
    int gearCount = 0;
    int vaultCount = 0;
    juce::String vaultFolderId;
};

struct RackSlotInfo
{
    juce::String pluginName;
    juce::String identifier;
    bool bypassed = false;
    juce::StringArray paramSummary;
};

struct VstSessionState
{
    juce::String serverUrl { "https://www.beatgangsta.com" };
    juce::String vstToken;
    juce::String userEmail;
    juce::String userName;
    bool isAdmin = false;
    int credits = 0;
    bool driveConnected = false;
    VstTheme theme = VstTheme::Coldest;
};

struct DiagnosticEntry
{
    juce::String timestamp;
    juce::String code;
    juce::String title;
    juce::String explanation;
    juce::String detail;
    bool isError = true;
};

} // namespace beatgangsta
