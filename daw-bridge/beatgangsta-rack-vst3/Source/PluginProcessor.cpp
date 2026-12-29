#include "PluginProcessor.h"
#include "PluginEditor.h"
#include <map>

namespace
{
std::vector<beatgangsta::ScanFolderItem> makeOsDefaultScanFolders()
{
    std::vector<beatgangsta::ScanFolderItem> list;
    auto addDir = [&] (const juce::String& p)
    {
        if (p.isNotEmpty())
            list.push_back ({ p, true, true });
    };

   #if JUCE_WINDOWS
    addDir ("C:\\Program Files\\Common Files\\VST3");
    addDir ("C:\\Program Files\\VSTPlugins");
    addDir ("C:\\Program Files\\Common Files\\VST2");
   #elif JUCE_MAC
    addDir ("/Library/Audio/Plug-Ins/VST3");
    addDir (juce::File::getSpecialLocation (juce::File::userHomeDirectory)
                .getChildFile ("Library/Audio/Plug-Ins/VST3")
                .getFullPathName());
    addDir ("/Library/Audio/Plug-Ins/Components");
   #else
    addDir ("/usr/lib/vst3");
    addDir ("/usr/local/lib/vst3");
    addDir (juce::File::getSpecialLocation (juce::File::userHomeDirectory)
                .getChildFile (".vst3")
                .getFullPathName());
    addDir ("/usr/lib/lxvst");
    addDir (juce::File::getSpecialLocation (juce::File::userHomeDirectory)
                .getChildFile (".vst")
                .getFullPathName());
   #endif
    return list;
}
} // namespace

BeatGangstaRackAudioProcessor::BeatGangstaRackAudioProcessor()
    : AudioProcessor (BusesProperties()
        .withInput  ("Input",  juce::AudioChannelSet::stereo(), true)
        .withOutput ("Output", juce::AudioChannelSet::stereo(), true))
{
    formatManager.addDefaultFormats();
    auditionFormatManager.registerBasicFormats();

    loadSessionFromDisk();
    loadScanFoldersFromDisk();
}

BeatGangstaRackAudioProcessor::~BeatGangstaRackAudioProcessor()
{
    const juce::ScopedLock sl (auditionLock);
    auditionTransport.stop();
    auditionTransport.setSource (nullptr);
    auditionReaderSource.reset();
}

juce::File BeatGangstaRackAudioProcessor::getBridgeDataDir()
{
    auto dir = juce::File::getSpecialLocation (juce::File::userDocumentsDirectory)
                   .getChildFile ("BeatGangsta_Presets");
    if (!dir.isDirectory())
        dir.createDirectory();
    return dir;
}

juce::File BeatGangstaRackAudioProcessor::getSampleCacheDir()
{
    auto dir = getBridgeDataDir().getChildFile (".sample_cache");
    if (!dir.isDirectory())
        dir.createDirectory();
    return dir;
}

void BeatGangstaRackAudioProcessor::prepareToPlay (double sampleRate, int samplesPerBlock)
{
    currentSampleRate = sampleRate > 0.0 ? sampleRate : 44100.0;
    currentBlockSize = samplesPerBlock > 0 ? samplesPerBlock : 512;

    {
        const juce::ScopedLock sl (chainLock);
        for (auto* plug : hostedPlugins)
        {
            plug->setPlayConfigDetails (2, 2, currentSampleRate, currentBlockSize);
            plug->prepareToPlay (currentSampleRate, currentBlockSize);
        }
    }

    {
        const juce::ScopedLock asl (auditionLock);
        auditionScratchBuffer.setSize (2, currentBlockSize);
        auditionTransport.prepareToPlay (currentBlockSize, currentSampleRate);
    }
}

void BeatGangstaRackAudioProcessor::releaseResources()
{
    {
        const juce::ScopedLock sl (chainLock);
        for (auto* plug : hostedPlugins)
            plug->releaseResources();
    }

    {
        const juce::ScopedLock asl (auditionLock);
        auditionTransport.releaseResources();
    }
}

bool BeatGangstaRackAudioProcessor::isBusesLayoutSupported (const BusesLayout& layouts) const
{
    return layouts.getMainOutputChannelSet() == juce::AudioChannelSet::stereo()
        && layouts.getMainInputChannelSet() == juce::AudioChannelSet::stereo();
}

void BeatGangstaRackAudioProcessor::processBlock (juce::AudioBuffer<float>& buffer, juce::MidiBuffer& midiMessages)
{
    juce::ScopedNoDenormals noDenormals;

    {
        const juce::ScopedLock sl (chainLock);
        for (int i = 0; i < hostedPlugins.size(); ++i)
        {
            if (i < (int) rackSlots.size() && rackSlots[(size_t) i].bypassed)
                continue;
            hostedPlugins.getUnchecked (i)->processBlock (buffer, midiMessages);
        }
    }

    const juce::ScopedTryLock asl (auditionLock);
    if (asl.isLocked() && auditionTransport.isPlaying())
    {
        const int numSamples = buffer.getNumSamples();
        const int numCh = juce::jmin (2, buffer.getNumChannels());
        if (auditionScratchBuffer.getNumSamples() < numSamples)
            auditionScratchBuffer.setSize (2, numSamples, false, true, true);

        auditionScratchBuffer.clear (0, numSamples);
        juce::AudioSourceChannelInfo info (&auditionScratchBuffer, 0, numSamples);
        auditionTransport.getNextAudioBlock (info);

        for (int ch = 0; ch < numCh; ++ch)
            buffer.addFrom (ch, 0, auditionScratchBuffer, ch, 0, numSamples, 0.85f);

        if (auditionTransport.hasStreamFinished())
        {
            auditionTransport.stop();
            currentPlayingSampleId.clear();
        }
    }
}

bool BeatGangstaRackAudioProcessor::playAudioFile (const juce::File& file, const juce::String& sampleId)
{
    if (!file.existsAsFile())
        return false;

    std::unique_ptr<juce::AudioFormatReader> reader (auditionFormatManager.createReaderFor (file));
    if (reader == nullptr)
        return false;

    const double srcRate = reader->sampleRate > 0.0 ? reader->sampleRate : 44100.0;
    auto newReaderSource = std::make_unique<juce::AudioFormatReaderSource> (reader.release(), true);

    const juce::ScopedLock asl (auditionLock);
    auditionTransport.stop();
    auditionTransport.setSource (nullptr);
    auditionReaderSource = std::move (newReaderSource);
    auditionTransport.setSource (auditionReaderSource.get(), 0, nullptr, srcRate, 2);
    auditionTransport.prepareToPlay (currentBlockSize, currentSampleRate);
    auditionTransport.setPosition (0.0);
    auditionTransport.start();
    currentPlayingSampleId = sampleId;
    return true;
}

void BeatGangstaRackAudioProcessor::stopSamplePlayback()
{
    const juce::ScopedLock asl (auditionLock);
    auditionTransport.stop();
    auditionTransport.setPosition (0.0);
    currentPlayingSampleId.clear();
}

bool BeatGangstaRackAudioProcessor::isSamplePlaying (const juce::String& sampleId) const
{
    const juce::ScopedLock asl (auditionLock);
    return auditionTransport.isPlaying() && currentPlayingSampleId == sampleId;
}

juce::String BeatGangstaRackAudioProcessor::getCurrentlyPlayingSampleId() const
{
    const juce::ScopedLock asl (auditionLock);
    return auditionTransport.isPlaying() ? currentPlayingSampleId : juce::String();
}

// ============================================================================
// Persistent Auth Session & Server URL
// ============================================================================
beatgangsta::VstSessionState BeatGangstaRackAudioProcessor::getSessionState() const
{
    const juce::ScopedLock sl (dataLock);
    return sessionState;
}

void BeatGangstaRackAudioProcessor::setSessionState (const beatgangsta::VstSessionState& nextState)
{
    {
        const juce::ScopedLock sl (dataLock);
        sessionState = nextState;
        if (sessionState.serverUrl.trim().isEmpty())
            sessionState.serverUrl = "https://www.beatgangsta.com";
        while (sessionState.serverUrl.endsWithChar ('/'))
            sessionState.serverUrl = sessionState.serverUrl.dropLastCharacters (1);
    }
    saveSessionToDisk();
}

void BeatGangstaRackAudioProcessor::clearSessionToken()
{
    {
        const juce::ScopedLock sl (dataLock);
        sessionState.vstToken.clear();
        sessionState.userEmail.clear();
        sessionState.userName.clear();
        sessionState.isAdmin = false;
        sessionState.credits = 0;
        sessionState.driveConnected = false;
        serverGearRack.clear();
        recomputeUploadFlagsLocked();
    }
    saveSessionToDisk();
}

void BeatGangstaRackAudioProcessor::loadSessionFromDisk()
{
    auto file = getBridgeDataDir().getChildFile ("vst_session.json");
    if (!file.existsAsFile()) return;
    auto parsed = juce::JSON::parse (file);
    if (auto* obj = parsed.getDynamicObject())
    {
        const juce::ScopedLock sl (dataLock);
        sessionState.serverUrl = obj->getProperty ("serverUrl").toString();
        if (sessionState.serverUrl.isEmpty()) sessionState.serverUrl = "https://www.beatgangsta.com";
        sessionState.vstToken = obj->getProperty ("vstToken").toString();
        sessionState.userEmail = obj->getProperty ("userEmail").toString();
        sessionState.userName = obj->getProperty ("userName").toString();
        sessionState.isAdmin = (bool) obj->getProperty ("isAdmin");
    }
}

void BeatGangstaRackAudioProcessor::saveSessionToDisk() const
{
    auto file = getBridgeDataDir().getChildFile ("vst_session.json");
    const juce::ScopedLock sl (dataLock);
    auto* obj = new juce::DynamicObject();
    obj->setProperty ("serverUrl", sessionState.serverUrl);
    obj->setProperty ("vstToken", sessionState.vstToken);
    obj->setProperty ("userEmail", sessionState.userEmail);
    obj->setProperty ("userName", sessionState.userName);
    obj->setProperty ("isAdmin", sessionState.isAdmin);
    file.replaceWithText (juce::JSON::toString (juce::var (obj)));
}

// ============================================================================
// Multi-Directory VST Scan Folders (Windows, macOS, Linux + Custom)
// ============================================================================
std::vector<beatgangsta::ScanFolderItem> BeatGangstaRackAudioProcessor::getScanFolders() const
{
    const juce::ScopedLock sl (dataLock);
    return scanFolders;
}

void BeatGangstaRackAudioProcessor::addScanFolder (const juce::String& folderPath)
{
    auto clean = folderPath.trim();
    if (clean.isEmpty()) return;

    {
        const juce::ScopedLock sl (dataLock);
        for (auto& existing : scanFolders)
        {
            if (existing.path.equalsIgnoreCase (clean))
            {
                existing.enabled = true;
                saveScanFoldersToDisk();
                return;
            }
        }
        scanFolders.push_back ({ clean, true, false });
    }
    saveScanFoldersToDisk();
}

void BeatGangstaRackAudioProcessor::removeScanFolder (int index)
{
    {
        const juce::ScopedLock sl (dataLock);
        if (index >= 0 && index < (int) scanFolders.size())
            scanFolders.erase (scanFolders.begin() + index);
    }
    saveScanFoldersToDisk();
}

void BeatGangstaRackAudioProcessor::setScanFolderEnabled (int index, bool enabled)
{
    {
        const juce::ScopedLock sl (dataLock);
        if (index >= 0 && index < (int) scanFolders.size())
            scanFolders[(size_t) index].enabled = enabled;
    }
    saveScanFoldersToDisk();
}

void BeatGangstaRackAudioProcessor::resetDefaultScanFolders()
{
    {
        const juce::ScopedLock sl (dataLock);
        scanFolders = makeOsDefaultScanFolders();
    }
    saveScanFoldersToDisk();
}

void BeatGangstaRackAudioProcessor::loadScanFoldersFromDisk()
{
    auto file = getBridgeDataDir().getChildFile ("scan_folders.json");
    if (file.existsAsFile())
    {
        auto parsed = juce::JSON::parse (file);
        if (parsed.isArray())
        {
            const juce::ScopedLock sl (dataLock);
            scanFolders.clear();
            for (const auto& entry : *parsed.getArray())
            {
                auto p = entry.getProperty ("path", "").toString().trim();
                if (p.isNotEmpty())
                {
                    scanFolders.push_back ({
                        p,
                        (bool) entry.getProperty ("enabled", true),
                        (bool) entry.getProperty ("isDefault", false)
                    });
                }
            }
            if (!scanFolders.empty()) return;
        }
    }
    resetDefaultScanFolders();
}

void BeatGangstaRackAudioProcessor::saveScanFoldersToDisk() const
{
    auto file = getBridgeDataDir().getChildFile ("scan_folders.json");
    const juce::ScopedLock sl (dataLock);
    juce::Array<juce::var> arr;
    for (const auto& f : scanFolders)
    {
        auto* o = new juce::DynamicObject();
        o->setProperty ("path", f.path);
        o->setProperty ("enabled", f.enabled);
        o->setProperty ("isDefault", f.isDefault);
        arr.add (juce::var (o));
    }
    file.replaceWithText (juce::JSON::toString (juce::var (arr)));
}

// ============================================================================
// Deduplicated Disk Scanner + BeatGangsta Gear Rack Diffing
// ============================================================================
void BeatGangstaRackAudioProcessor::recomputeUploadFlagsLocked()
{
    juce::StringArray gearKeys;
    juce::StringArray gearNames;
    for (const auto& g : serverGearRack)
    {
        gearKeys.add (g.canonicalKey);
        gearNames.add (g.canonicalName);
    }

    for (auto& d : discoveredPlugins)
    {
        bool matched = gearKeys.contains (d.canonicalKey) || gearNames.contains (d.canonicalName);
        if (!matched && d.canonicalName.length() >= 4)
        {
            for (const auto& gn : gearNames)
            {
                if (gn.length() >= 4 && (gn == d.canonicalName || gn.contains (d.canonicalName) || d.canonicalName.contains (gn)))
                {
                    matched = true;
                    break;
                }
            }
        }
        d.inGearRack = matched;
    }
}

void BeatGangstaRackAudioProcessor::setServerGearRack (const std::vector<beatgangsta::BeatGangstaGearItem>& items)
{
    const juce::ScopedLock sl (dataLock);
    serverGearRack = items;
    recomputeUploadFlagsLocked();
}

void BeatGangstaRackAudioProcessor::markPluginsUploadedToGearRack (const juce::StringArray& canonicalKeys)
{
    const juce::ScopedLock sl (dataLock);
    for (auto& d : discoveredPlugins)
    {
        if (canonicalKeys.contains (d.canonicalKey) || canonicalKeys.contains (d.canonicalName))
        {
            d.inGearRack = true;
            d.isSyncing = false;
        }
    }
}

std::vector<beatgangsta::DiscoveredVstItem> BeatGangstaRackAudioProcessor::getDiscoveredPlugins() const
{
    const juce::ScopedLock sl (dataLock);
    return discoveredPlugins;
}

std::vector<beatgangsta::BeatGangstaGearItem> BeatGangstaRackAudioProcessor::getServerGearRack() const
{
    const juce::ScopedLock sl (dataLock);
    return serverGearRack;
}

juce::String BeatGangstaRackAudioProcessor::scanConfiguredDirectories (const juce::File& outputJsonFile)
{
    knownPlugins.clear();
    juce::FileSearchPath path;
    std::vector<beatgangsta::ScanFolderItem> activeDirs;

    {
        const juce::ScopedLock sl (dataLock);
        activeDirs = scanFolders;
    }

    for (const auto& item : activeDirs)
    {
        if (!item.enabled) continue;
        juce::File dir (item.path);
        if (dir.isDirectory())
            path.add (dir);
    }

    for (auto* format : formatManager.getFormats())
    {
        juce::PluginDirectoryScanner scanner (knownPlugins, *format, path, true, juce::File());
        juce::String pluginBeingScanned;
        while (scanner.scanNextFile (true, pluginBeingScanned)) {}
    }

    // Strict Deduplication: collapse duplicate paths/formats/architectures cleanly (prefer VST3 over AU/VST2)
    std::map<juce::String, beatgangsta::DiscoveredVstItem> dedupMap;
    juce::Array<juce::var> pluginEntries;

    for (const auto& desc : knownPlugins.getTypes())
    {
        // Exclude ourselves so BeatGangsta Rack doesn't recursively scan itself
        if (desc.name.containsIgnoreCase ("BeatGangsta Rack"))
            continue;

        const auto canKey = beatgangsta::canonicalizePluginKey (desc.manufacturerName, desc.name);
        const auto canName = beatgangsta::canonicalizePluginName (desc.name);

        auto existingIt = dedupMap.find (canKey);
        if (existingIt != dedupMap.end())
        {
            // Keep existing unless new entry is VST3 and old one wasn't
            const bool newIsVst3 = desc.pluginFormatName.equalsIgnoreCase ("VST3");
            const bool oldIsVst3 = existingIt->second.format.equalsIgnoreCase ("VST3");
            if (!newIsVst3 || oldIsVst3)
                continue;
        }

        beatgangsta::DiscoveredVstItem item;
        item.name = desc.name;
        item.manufacturer = desc.manufacturerName.isNotEmpty() ? desc.manufacturerName : "Unknown";
        item.identifier = desc.fileOrIdentifier;
        item.uidHex = juce::String::toHexString (desc.uniqueId);
        item.format = desc.pluginFormatName;
        item.category = desc.category;
        item.version = desc.version;
        item.canonicalKey = canKey;
        item.canonicalName = canName;

        juce::Array<juce::var> paramsArr;
        juce::String errMsg;
        if (auto instance = formatManager.createPluginInstance (desc, currentSampleRate, currentBlockSize, errMsg))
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
            item.parametersJson = juce::var (paramsArr);
        }
        else
        {
            item.parameterCount = 0;
            item.parametersJson = juce::var (paramsArr);
        }

        dedupMap[canKey] = item;
    }

    std::vector<beatgangsta::DiscoveredVstItem> finalList;
    finalList.reserve (dedupMap.size());
    for (const auto& kv : dedupMap)
    {
        const auto& item = kv.second;
        finalList.push_back (item);

        auto* obj = new juce::DynamicObject();
        obj->setProperty ("name", item.name);
        obj->setProperty ("manufacturer", item.manufacturer);
        obj->setProperty ("identifier", item.identifier);
        obj->setProperty ("uid", item.uidHex);
        obj->setProperty ("format", item.format);
        obj->setProperty ("category", item.category);
        obj->setProperty ("version", item.version);
        obj->setProperty ("parameterCount", item.parameterCount);
        obj->setProperty ("parameters", item.parametersJson);
        pluginEntries.add (juce::var (obj));
    }

    {
        const juce::ScopedLock sl (dataLock);
        discoveredPlugins = std::move (finalList);
        recomputeUploadFlagsLocked();
    }

    auto* root = new juce::DynamicObject();
    root->setProperty ("version", 2);
    root->setProperty ("scanner", "BeatGangsta Rack");
    root->setProperty ("scannedAt", juce::Time::getCurrentTime().toISO8601 (true));
    root->setProperty ("plugins", pluginEntries);

    outputJsonFile.getParentDirectory().createDirectory();
    outputJsonFile.replaceWithText (juce::JSON::toString (juce::var (root)));

    int newCount = 0;
    {
        const juce::ScopedLock sl (dataLock);
        for (const auto& d : discoveredPlugins)
            if (!d.inGearRack) ++newCount;
    }

    return "Scanned " + juce::String ((int) pluginEntries.size()) + " unique plugins (" + juce::String (newCount) + " new to Gear Rack).";
}

// ============================================================================
// .bgchain Host Chain Loader
// ============================================================================
bool BeatGangstaRackAudioProcessor::loadBgChainFile (const juce::File& chainFile, juce::String& statusOut)
{
    auto parsed = juce::JSON::parse (chainFile);
    if (!parsed.isObject())
    {
        statusOut = "Invalid .bgchain JSON file.";
        return false;
    }

    auto* rootObj = parsed.getDynamicObject();
    auto slotsVar = rootObj->getProperty ("slots");
    if (!slotsVar.isArray())
    {
        statusOut = "Missing 'slots' array inside .bgchain.";
        return false;
    }

    juce::OwnedArray<juce::AudioPluginInstance> nextPlugins;
    std::vector<beatgangsta::RackSlotInfo> nextInfo;

    for (const auto& slotVar : *slotsVar.getArray())
    {
        const juce::String targetPlugin = slotVar.getProperty ("pluginName", "").toString();
        if (targetPlugin.isEmpty()) continue;

        const juce::PluginDescription* matchedDesc = nullptr;
        for (const auto& desc : knownPlugins.getTypes())
        {
            if (desc.name.containsIgnoreCase (targetPlugin) || targetPlugin.containsIgnoreCase (desc.name))
            {
                matchedDesc = &desc;
                break;
            }
        }

        beatgangsta::RackSlotInfo info;
        info.pluginName = targetPlugin;
        info.bypassed = (bool) slotVar.getProperty ("bypassed", false);

        if (matchedDesc != nullptr)
        {
            juce::String err;
            if (auto instance = formatManager.createPluginInstance (*matchedDesc, currentSampleRate, currentBlockSize, err))
            {
                instance->setPlayConfigDetails (2, 2, currentSampleRate, currentBlockSize);
                instance->prepareToPlay (currentSampleRate, currentBlockSize);
                info.identifier = matchedDesc->fileOrIdentifier;

                auto paramsVar = slotVar.getProperty ("parameters", juce::var());
                if (auto* pMap = paramsVar.getDynamicObject())
                {
                    for (auto* p : instance->getParameters())
                    {
                        const auto pName = p->getName (64);
                        if (pMap->hasProperty (pName))
                        {
                            const float norm = juce::jlimit (0.0f, 1.0f, (float) pMap->getProperty (pName));
                            p->setValueNotifyingHost (norm);
                            info.paramSummary.add (pName + "=" + juce::String (norm, 2));
                        }
                    }
                }
                nextPlugins.add (instance.release());
            }
        }
        nextInfo.push_back (info);
    }

    {
        const juce::ScopedLock sl (chainLock);
        hostedPlugins.swapWith (nextPlugins);
        rackSlots = std::move (nextInfo);
        lastChainTitle = rootObj->getProperty ("sessionTitle", chainFile.getFileNameWithoutExtension()).toString();
    }

    statusOut = "Loaded " + juce::String ((int) rackSlots.size()) + " slot(s) from " + chainFile.getFileName();
    return true;
}

std::vector<beatgangsta::RackSlotInfo> BeatGangstaRackAudioProcessor::getRackSlots() const
{
    const juce::ScopedLock sl (chainLock);
    return rackSlots;
}

juce::String BeatGangstaRackAudioProcessor::getLastChainTitle() const
{
    const juce::ScopedLock sl (chainLock);
    return lastChainTitle;
}

void BeatGangstaRackAudioProcessor::getStateInformation (juce::MemoryBlock& destData)
{
    auto* root = new juce::DynamicObject();
    {
        const juce::ScopedLock sl (chainLock);
        root->setProperty ("lastChainTitle", lastChainTitle);
    }
    {
        const juce::ScopedLock dl (dataLock);
        root->setProperty ("serverUrl", sessionState.serverUrl);
        root->setProperty ("vstToken", sessionState.vstToken);
        root->setProperty ("userEmail", sessionState.userEmail);
    }
    juce::MemoryOutputStream stream (destData, false);
    stream.writeText (juce::JSON::toString (juce::var (root)), false, false, nullptr);
}

void BeatGangstaRackAudioProcessor::setStateInformation (const void* data, int sizeInBytes)
{
    auto text = juce::String::fromUTF8 (static_cast<const char*> (data), sizeInBytes);
    auto parsed = juce::JSON::parse (text);
    if (auto* obj = parsed.getDynamicObject())
    {
        {
            const juce::ScopedLock sl (chainLock);
            lastChainTitle = obj->getProperty ("lastChainTitle", "Restored").toString();
        }
        auto tok = obj->getProperty ("vstToken", "").toString();
        auto url = obj->getProperty ("serverUrl", "").toString();
        if (tok.isNotEmpty() || url.isNotEmpty())
        {
            const juce::ScopedLock dl (dataLock);
            if (url.isNotEmpty()) sessionState.serverUrl = url;
            if (tok.isNotEmpty()) sessionState.vstToken = tok;
            auto em = obj->getProperty ("userEmail", "").toString();
            if (em.isNotEmpty()) sessionState.userEmail = em;
        }
    }
}

juce::AudioProcessorEditor* BeatGangstaRackAudioProcessor::createEditor()
{
    return new BeatGangstaRackAudioProcessorEditor (*this);
}

juce::AudioProcessor* JUCE_CALLTYPE createPluginFilter()
{
    return new BeatGangstaRackAudioProcessor();
}
