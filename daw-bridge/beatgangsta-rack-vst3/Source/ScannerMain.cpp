#include <juce_audio_processors/juce_audio_processors.h>
#include "PluginDataModels.h"
#include <iostream>
#include <map>

int main (int argc, char* argv[])
{
    juce::ScopedJuceInitialiser_GUI init;
    juce::AudioPluginFormatManager formatManager;
    formatManager.addDefaultFormats();

    juce::KnownPluginList known;
    juce::FileSearchPath path;

   #if JUCE_WINDOWS
    path.add (juce::File ("C:\\Program Files\\Common Files\\VST3"));
    path.add (juce::File ("C:\\Program Files\\VSTPlugins"));
   #elif JUCE_MAC
    path.add (juce::File ("/Library/Audio/Plug-Ins/VST3"));
    path.add (juce::File::getSpecialLocation (juce::File::userHomeDirectory).getChildFile ("Library/Audio/Plug-Ins/VST3"));
    path.add (juce::File ("/Library/Audio/Plug-Ins/Components"));
   #else
    path.add (juce::File ("/usr/lib/vst3"));
    path.add (juce::File ("/usr/local/lib/vst3"));
    path.add (juce::File::getSpecialLocation (juce::File::userHomeDirectory).getChildFile (".vst3"));
    path.add (juce::File ("/usr/lib/lxvst"));
    path.add (juce::File::getSpecialLocation (juce::File::userHomeDirectory).getChildFile (".vst"));
   #endif

    // Any additional CLI paths after argv[1] are appended as extra scan folders
    for (int i = 2; i < argc; ++i)
    {
        juce::File extraDir (argv[i]);
        if (extraDir.isDirectory())
            path.add (extraDir);
    }

    for (auto* format : formatManager.getFormats())
    {
        juce::PluginDirectoryScanner scanner (known, *format, path, true, juce::File());
        juce::String current;
        while (scanner.scanNextFile (true, current)) {}
    }

    auto outFile = argc > 1
        ? juce::File (argv[1])
        : juce::File::getSpecialLocation (juce::File::userDocumentsDirectory)
              .getChildFile ("BeatGangsta_Presets")
              .getChildFile ("Gear_Preset_Map.json");

    std::map<juce::String, beatgangsta::DiscoveredVstItem> dedupMap;
    for (const auto& d : known.getTypes())
    {
        if (d.name.containsIgnoreCase ("BeatGangsta Rack"))
            continue;

        const auto canKey = beatgangsta::canonicalizePluginKey (d.manufacturerName, d.name);
        auto it = dedupMap.find (canKey);
        if (it != dedupMap.end())
        {
            const bool newIsVst3 = d.pluginFormatName.equalsIgnoreCase ("VST3");
            const bool oldIsVst3 = it->second.format.equalsIgnoreCase ("VST3");
            if (!newIsVst3 || oldIsVst3)
                continue;
        }

        beatgangsta::DiscoveredVstItem item;
        item.name = d.name;
        item.manufacturer = d.manufacturerName.isNotEmpty() ? d.manufacturerName : "Unknown";
        item.identifier = d.fileOrIdentifier;
        item.uidHex = juce::String::toHexString (d.uniqueId);
        item.format = d.pluginFormatName;
        item.category = d.category;
        item.version = d.version;

        juce::String errMsg;
        juce::Array<juce::var> paramsArr;
        if (auto instance = formatManager.createPluginInstance (d, 48000.0, 512, errMsg))
        {
            for (auto* p : instance->getParameters())
            {
                auto* pObj = new juce::DynamicObject();
                pObj->setProperty ("index", p->getParameterIndex());
                pObj->setProperty ("name", p->getName (64));
                pObj->setProperty ("default", p->getDefaultValue());
                pObj->setProperty ("label", p->getLabel());
                paramsArr.add (juce::var (pObj));
            }
            item.parameterCount = instance->getParameters().size();
        }
        item.parametersJson = juce::var (paramsArr);
        dedupMap[canKey] = item;
    }

    juce::Array<juce::var> entries;
    for (const auto& kv : dedupMap)
    {
        const auto& item = kv.second;
        auto* o = new juce::DynamicObject();
        o->setProperty ("name", item.name);
        o->setProperty ("manufacturer", item.manufacturer);
        o->setProperty ("identifier", item.identifier);
        o->setProperty ("uid", item.uidHex);
        o->setProperty ("format", item.format);
        o->setProperty ("category", item.category);
        o->setProperty ("version", item.version);
        o->setProperty ("parameterCount", item.parameterCount);
        o->setProperty ("parameters", item.parametersJson);
        entries.add (juce::var (o));
    }

    auto* root = new juce::DynamicObject();
    root->setProperty ("version", 2);
    root->setProperty ("scanner", "BeatGangstaVST3Scanner");
    root->setProperty ("scannedAt", juce::Time::getCurrentTime().toISO8601 (true));
    root->setProperty ("plugins", entries);
    outFile.getParentDirectory().createDirectory();
    outFile.replaceWithText (juce::JSON::toString (juce::var (root)));
    std::cout << "Scanned " << entries.size() << " unique plugins -> " << outFile.getFullPathName() << std::endl;
    return 0;
}
