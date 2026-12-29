#pragma once
#include <juce_audio_processors/juce_audio_processors.h>
#include <juce_audio_formats/juce_audio_formats.h>
#include <juce_audio_devices/juce_audio_devices.h>
#include <juce_audio_utils/juce_audio_utils.h>
#include "PluginDataModels.h"
#include "OneShotAnalyzer.h"

class BeatGangstaRackAudioProcessor : public juce::AudioProcessor
{
public:
    BeatGangstaRackAudioProcessor();
    ~BeatGangstaRackAudioProcessor() override;

    void prepareToPlay (double sampleRate, int samplesPerBlock) override;
    void releaseResources() override;
    bool isBusesLayoutSupported (const BusesLayout& layouts) const override;
    void processBlock (juce::AudioBuffer<float>&, juce::MidiBuffer&) override;

    juce::AudioProcessorEditor* createEditor() override;
    bool hasEditor() const override { return true; }

    const juce::String getName() const override { return "BeatGangsta Rack"; }
    bool acceptsMidi() const override { return false; }
    bool producesMidi() const override { return false; }
    bool isMidiEffect() const override { return false; }
    double getTailLengthSeconds() const override { return 0.0; }

    int getNumPrograms() override { return 1; }
    int getCurrentProgram() override { return 0; }
    void setCurrentProgram (int) override {}
    const juce::String getProgramName (int) override { return {}; }
    void changeProgramName (int, const juce::String&) override {}

    void getStateInformation (juce::MemoryBlock& destData) override;
    void setStateInformation (const void* data, int sizeInBytes) override;

    // App storage directory (~/Documents/BeatGangsta_Presets)
    static juce::File getBridgeDataDir();
    static juce::File getSampleCacheDir();

    // Persistent Session State (Google Auth + Server URL)
    beatgangsta::VstSessionState getSessionState() const;
    void setSessionState (const beatgangsta::VstSessionState& nextState);
    void clearSessionToken();

    // Multi-Directory Scan Folder Management (PC / Mac / Linux)
    std::vector<beatgangsta::ScanFolderItem> getScanFolders() const;
    void addScanFolder (const juce::String& folderPath);
    void removeScanFolder (int index);
    void setScanFolderEnabled (int index, bool enabled);
    void resetDefaultScanFolders();

    // Deduplicated Scanner & Gear Rack Diffing
    juce::String scanConfiguredDirectories (const juce::File& outputJsonFile);
    void setServerGearRack (const std::vector<beatgangsta::BeatGangstaGearItem>& items);
    void markPluginsUploadedToGearRack (const juce::StringArray& canonicalKeys);
    std::vector<beatgangsta::DiscoveredVstItem> getDiscoveredPlugins() const;
    std::vector<beatgangsta::BeatGangstaGearItem> getServerGearRack() const;

    // Chain Hosting (.bgchain)
    bool loadBgChainFile (const juce::File& chainFile, juce::String& statusOut);
    std::vector<beatgangsta::RackSlotInfo> getRackSlots() const;
    juce::String getLastChainTitle() const;

    // Drum Vault Audio Audition Player & One-Shot Analyzer
    juce::AudioFormatManager& getAudioFormatManager() { return auditionFormatManager; }
    bool playAudioFile (const juce::File& file, const juce::String& sampleId);
    void stopSamplePlayback();
    bool isSamplePlaying (const juce::String& sampleId) const;
    juce::String getCurrentlyPlayingSampleId() const;

private:
    void loadScanFoldersFromDisk();
    void saveScanFoldersToDisk() const;
    void loadSessionFromDisk();
    void saveSessionToDisk() const;
    void recomputeUploadFlagsLocked();

    juce::AudioPluginFormatManager formatManager;
    juce::KnownPluginList knownPlugins;
    juce::OwnedArray<juce::AudioPluginInstance> hostedPlugins;
    std::vector<beatgangsta::RackSlotInfo> rackSlots;
    juce::String lastChainTitle { "No .bgchain loaded" };

    std::vector<beatgangsta::ScanFolderItem> scanFolders;
    std::vector<beatgangsta::DiscoveredVstItem> discoveredPlugins;
    std::vector<beatgangsta::BeatGangstaGearItem> serverGearRack;
    beatgangsta::VstSessionState sessionState;

    mutable juce::CriticalSection chainLock;
    mutable juce::CriticalSection dataLock;

    // Sample Audition Engine (declared in safe destruction order)
    juce::AudioFormatManager auditionFormatManager;
    juce::AudioBuffer<float> auditionScratchBuffer;
    std::unique_ptr<juce::AudioFormatReaderSource> auditionReaderSource;
    juce::AudioTransportSource auditionTransport;
    juce::CriticalSection auditionLock;
    juce::String currentPlayingSampleId;

    double currentSampleRate = 44100.0;
    int currentBlockSize = 512;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (BeatGangstaRackAudioProcessor)
};
