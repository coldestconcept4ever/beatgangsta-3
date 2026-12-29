#pragma once
#include <juce_core/juce_core.h>
#include <juce_audio_processors/juce_audio_processors.h>
#include <vector>

namespace beatgangsta
{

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
    juce::String format;
    juce::String category;
    juce::String version;
    juce::String canonicalKey;
    juce::String canonicalName;
    bool inGearRack = false;
    bool isSyncing = false;
    int parameterCount = 0;
    juce::var parametersJson;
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
};

} // namespace beatgangsta
