#include <juce_audio_processors/juce_audio_processors.h>
#include "PluginDataModels.h"
#include "SteinbergPresetWriter.h"
#include <cstring>
#include <iostream>
#include <map>

#if JUCE_WINDOWS
#include <windows.h>
#endif

namespace
{

void applyChunkOrState (juce::AudioPluginInstance& instance, const juce::String& templateB64)
{
    if (templateB64.isEmpty())
        return;

    juce::MemoryBlock decoded;
    juce::MemoryOutputStream mos (decoded, false);
    if (!juce::Base64::convertFromBase64 (mos, templateB64) || decoded.getSize() < 8)
        return;

    if (beatgangsta::isRawFfpState (decoded))
    {
        instance.setStateInformation (decoded.getData(), (int) decoded.getSize());
        return;
    }

    if (decoded.getSize() > 48 && std::memcmp (decoded.getData(), "VST3", 4) == 0)
    {
        const auto* bytes = static_cast<const unsigned char*> (decoded.getData());
        const size_t total = decoded.getSize();
        juce::int64 listOffset = 0;
        std::memcpy (&listOffset, bytes + 40, 8);
        if (listOffset > 48 && (size_t) listOffset + 8 <= total && std::memcmp (bytes + listOffset, "List", 4) == 0)
        {
            juce::int32 cnt = 0;
            std::memcpy (&cnt, bytes + listOffset + 4, 4);
            size_t pos = (size_t) listOffset + 8;
            for (int c = 0; c < cnt && pos + 20 <= total; ++c)
            {
                char tag[5] = { 0 };
                std::memcpy (tag, bytes + pos, 4);
                juce::int64 cOff = 0, cSize = 0;
                std::memcpy (&cOff, bytes + pos + 4, 8);
                std::memcpy (&cSize, bytes + pos + 12, 8);
                pos += 20;
                if (std::strcmp (tag, "Comp") == 0 && cOff >= 48 && cSize > 0 && (size_t) (cOff + cSize) <= total)
                {
                    instance.setStateInformation (bytes + cOff, (int) cSize);
                    return;
                }
            }
        }
    }

    instance.setStateInformation (decoded.getData(), (int) decoded.getSize());
}

int runCaptureJob (const juce::File& reqFile, const juce::File& respFile)
{
    auto reqParsed = juce::JSON::parse (reqFile);
    if (!reqParsed.isObject())
        return 2;

    const juce::String identifier = reqParsed.getProperty ("identifier", "").toString();
    const juce::String targetName = reqParsed.getProperty ("name", "").toString();
    const juce::String targetUidHex = reqParsed.getProperty ("uidHex", "").toString();
    const juce::String descXmlText = reqParsed.getProperty ("descriptionXml", "").toString();
    const juce::String templateB64 = reqParsed.getProperty ("templateB64", "").toString();
    const juce::String presetOutPath = reqParsed.getProperty ("presetOutPath", "").toString();
    const auto applyParamsVar = reqParsed.getProperty ("applyParameters", juce::var());

    juce::AudioPluginFormatManager formatManager;
    formatManager.addDefaultFormats();

    auto resolveFromIdentifier = [&] (juce::PluginDescription& outDesc) -> bool
    {
        if (identifier.isEmpty())
            return false;

        for (auto* format : formatManager.getFormats())
        {
            juce::OwnedArray<juce::PluginDescription> found;
            format->findAllTypesForFile (found, identifier);
            for (auto* d : found)
            {
                if (d != nullptr && targetName.isNotEmpty() && d->name.equalsIgnoreCase (targetName))
                {
                    outDesc = *d;
                    return true;
                }
            }
            if (targetUidHex.isNotEmpty())
            {
                for (auto* d : found)
                {
                    if (d != nullptr && juce::String::toHexString (d->uniqueId).equalsIgnoreCase (targetUidHex))
                    {
                        outDesc = *d;
                        return true;
                    }
                }
            }
            if (!found.isEmpty() && found[0] != nullptr && (targetName.isEmpty() || found.size() == 1))
            {
                outDesc = *found[0];
                return true;
            }
        }
        return false;
    };

    juce::PluginDescription targetDesc;
    bool hasDesc = false;
    bool resolvedFromFile = false;
    if (descXmlText.isNotEmpty())
    {
        if (auto xml = juce::parseXML (descXmlText))
        {
            juce::PluginDescription parsedDesc;
            if (parsedDesc.loadFromXml (*xml)
                && parsedDesc.fileOrIdentifier.isNotEmpty()
                && parsedDesc.pluginFormatName.isNotEmpty())
            {
                targetDesc = parsedDesc;
                hasDesc = true;
            }
        }
    }

    if (!hasDesc)
    {
        hasDesc = resolveFromIdentifier (targetDesc);
        resolvedFromFile = hasDesc;
    }

    auto* outRoot = new juce::DynamicObject();
    if (!hasDesc)
    {
        const bool fileMissing = identifier.isNotEmpty() && !juce::File (identifier).exists();
        outRoot->setProperty ("ok", false);
        outRoot->setProperty ("error", fileMissing
            ? ("VST3 file not found on disk: " + identifier)
            : ("Plugin description could not be loaded: " + (identifier.isNotEmpty() ? identifier : targetName)));
        respFile.replaceWithText (juce::JSON::toString (juce::var (outRoot)));
        return 3;
    }

    juce::String errMsg;
    std::unique_ptr<juce::AudioPluginInstance> instance = formatManager.createPluginInstance (targetDesc, 44100.0, 512, errMsg);
    if (instance == nullptr && !resolvedFromFile && identifier.isNotEmpty())
    {
        juce::PluginDescription freshDesc;
        if (resolveFromIdentifier (freshDesc))
        {
            targetDesc = freshDesc;
            errMsg.clear();
            instance = formatManager.createPluginInstance (targetDesc, 44100.0, 512, errMsg);
        }
    }
    if (instance == nullptr)
    {
        outRoot->setProperty ("ok", false);
        outRoot->setProperty ("error", (errMsg.isNotEmpty() ? errMsg : "createPluginInstance returned null")
            + " [" + targetDesc.pluginFormatName + ": " + targetDesc.fileOrIdentifier + "]");
        respFile.replaceWithText (juce::JSON::toString (juce::var (outRoot)));
        return 4;
    }

    instance->setPlayConfigDetails (2, 2, 44100.0, 512);
    instance->prepareToPlay (44100.0, 512);

    if (templateB64.isNotEmpty())
        applyChunkOrState (*instance, templateB64);

    if (auto* pMap = applyParamsVar.getDynamicObject())
    {
        const auto& props = pMap->getProperties();
        for (auto* p : instance->getParameters())
        {
            if (p == nullptr) continue;
            const auto pName = p->getName (64);
            const auto pLower = pName.toLowerCase();
            bool matched = false;
            float targetNorm = 0.0f;

            if (pMap->hasProperty (pName))
            {
                targetNorm = (float) pMap->getProperty (pName);
                matched = true;
            }
            else
            {
                for (int k = 0; k < props.size(); ++k)
                {
                    const auto keyLower = props.getName (k).toString().toLowerCase();
                    if (keyLower == pLower || pLower.contains (keyLower) || keyLower.contains (pLower))
                    {
                        targetNorm = (float) props.getValueAt (k);
                        matched = true;
                        break;
                    }
                }
            }

            if (matched)
                p->setValueNotifyingHost (juce::jlimit (0.0f, 1.0f, targetNorm));
        }

       #if JUCE_WINDOWS
        const DWORD endTick = GetTickCount() + 40;
        while (GetTickCount() < endTick)
        {
            MSG msg {};
            while (PeekMessageW (&msg, nullptr, 0, 0, PM_REMOVE))
            {
                TranslateMessage (&msg);
                DispatchMessageW (&msg);
            }
            Sleep (5);
        }
       #else
        juce::Thread::sleep (40);
       #endif
    }

    const juce::String vst3Cid32 = beatgangsta::extractVst3Cid32 (targetDesc, juce::File (targetDesc.fileOrIdentifier));
    const auto& params = instance->getParameters();
    const int limit = juce::jmin (512, params.size());

    juce::Array<juce::var> paramsArr;
    for (int i = 0; i < limit; ++i)
    {
        auto* p = params[i];
        if (p == nullptr) continue;
        auto* pObj = new juce::DynamicObject();
        pObj->setProperty ("index", i);
        juce::String pid = "p" + juce::String (i);
        if (auto* wid = dynamic_cast<juce::AudioProcessorParameterWithID*> (p))
        {
            if (wid->paramID.isNotEmpty())
                pid = wid->paramID;
        }
        pObj->setProperty ("id", pid);
        pObj->setProperty ("name", p->getName (64));
        pObj->setProperty ("default", p->getDefaultValue());
        pObj->setProperty ("value", p->getValue());
        pObj->setProperty ("label", p->getCurrentValueAsText());
        pObj->setProperty ("steps", p->getNumSteps());
        paramsArr.add (juce::var (pObj));
    }

    juce::MemoryBlock rawState;
    instance->getStateInformation (rawState);

    juce::String presetExt = ".vst3preset";
    juce::MemoryBlock wrappedBytes;
    if (rawState.getSize() > 0)
    {
        if (beatgangsta::isRawFfpState (rawState))
        {
            presetExt = ".ffp";
            wrappedBytes = rawState;
        }
        else
        {
            presetExt = ".vst3preset";
            wrappedBytes = beatgangsta::buildSteinbergVst3Preset (vst3Cid32, rawState);
        }
    }

    juce::String writtenPath;
    if (presetOutPath.isNotEmpty() && wrappedBytes.getSize() > 0)
    {
        juce::File outF (presetOutPath);
        if (!outF.hasFileExtension (presetExt))
            outF = outF.withFileExtension (presetExt);
        outF.getParentDirectory().createDirectory();
        if (outF.replaceWithData (wrappedBytes.getData(), wrappedBytes.getSize()))
            writtenPath = outF.getFullPathName();
    }

    juce::String outTemplateB64;
    if (wrappedBytes.getSize() > 0 && wrappedBytes.getSize() <= 6291456) // 6 MB cap
        outTemplateB64 = juce::Base64::toBase64 (wrappedBytes.getData(), wrappedBytes.getSize());

    instance->releaseResources();
    instance.reset();

    outRoot->setProperty ("ok", true);
    outRoot->setProperty ("name", targetDesc.name);
    outRoot->setProperty ("vst3Cid32", vst3Cid32);
    outRoot->setProperty ("presetExt", presetExt);
    outRoot->setProperty ("parameterCount", params.size());
    outRoot->setProperty ("parameters", juce::var (paramsArr));
    outRoot->setProperty ("templateB64", outTemplateB64);
    outRoot->setProperty ("presetFilePath", writtenPath);

    respFile.getParentDirectory().createDirectory();
    respFile.replaceWithText (juce::JSON::toString (juce::var (outRoot)));
    return 0;
}

} // namespace

int main (int argc, char* argv[])
{
   #if JUCE_WINDOWS
    // Suppress Windows Error Reporting / crash modal dialogs inside worker subprocesses
    SetErrorMode (SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX | SEM_NOOPENFILEERRORBOX);
   #endif

    juce::ScopedJuceInitialiser_GUI init;

    if (argc >= 4 && juce::String (argv[1]) == "--capture-job")
    {
        const int code = runCaptureJob (juce::File (argv[2]), juce::File (argv[3]));
       #if JUCE_WINDOWS
        std::cout.flush();
        ExitProcess ((UINT) code);
       #else
        return code;
       #endif
    }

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
        item.vst3Cid32 = beatgangsta::extractVst3Cid32 (d, juce::File (d.fileOrIdentifier));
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
            instance->releaseResources();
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
        o->setProperty ("vst3Cid", item.vst3Cid32);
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
