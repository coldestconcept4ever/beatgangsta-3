#pragma once
#include <juce_audio_processors/juce_audio_processors.h>
#include <juce_audio_formats/juce_audio_formats.h>
#include <juce_audio_devices/juce_audio_devices.h>
#include <juce_audio_utils/juce_audio_utils.h>
#include "PluginDataModels.h"
#include "OneShotAnalyzer.h"
#include <atomic>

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

    // App storage directories (~/Documents/BeatGangsta_Presets)
    static juce::File getBridgeDataDir();
    static juce::File getSampleCacheDir();
    static juce::File getCapturedPresetsDir();

    // Persistent Session State (Google Auth + Server URL + Cloned Theme)
    beatgangsta::VstSessionState getSessionState() const;
    void setSessionState (const beatgangsta::VstSessionState& nextState);
    void clearSessionToken();
    beatgangsta::VstTheme getTheme() const;
    void setTheme (beatgangsta::VstTheme nextTheme);

    // Multi-Directory Scan Folder Management (PC / Mac / Linux)
    std::vector<beatgangsta::ScanFolderItem> getScanFolders() const;
    void addScanFolder (const juce::String& folderPath);
    void removeScanFolder (int index);
    void setScanFolderEnabled (int index, bool enabled);
    void resetDefaultScanFolders();

    // Two-Pass Non-blocking Deduplicated Scanner & Gear Rack Diffing
    bool startAsyncDirectoryScan (const juce::File& outputJsonFile);
    void cancelDirectoryScan();
    void skipCurrentScanPlugin();
    bool isScanning() const { return scanRunning.load(); }
    int getScanPhase() const { return scanPhase.load(); } // 0 idle, 1 pass1 discover, 2 pass2 learn params & presets
    int getScanCurrentIndex() const { return scanIndex.load(); }
    int getScanTotalCount() const { return scanTotal.load(); }
    juce::int64 getCurrentScanFileElapsedMs() const;
    juce::String getScanStatusText() const;
    juce::String getCurrentScanningFile() const;
    juce::uint64 getScanRevision() const { return scanRevision.load(); }

    void setServerGearRack (const std::vector<beatgangsta::BeatGangstaGearItem>& items);
    void markPluginsUploadedToGearRack (const juce::StringArray& canonicalKeys);
    std::vector<beatgangsta::DiscoveredVstItem> getDiscoveredPlugins() const;
    std::vector<beatgangsta::BeatGangstaGearItem> getServerGearRack() const;

    // Real PC VST3 Preset Creator, Isolated Batch Learner & Live Host
    static juce::File findIsolatedScannerExecutable();
    bool capturePluginSchemaIsolated (beatgangsta::DiscoveredVstItem& item,
                                      const juce::File& presetOutFile,
                                      juce::String& errOut,
                                      const std::atomic<bool>* cancelFlagPtr = nullptr);
    void updateDiscoveredPluginSchema (const beatgangsta::DiscoveredVstItem& updated);
    void recordCapturedPresetEntry (const beatgangsta::DiscoveredVstItem& item,
                                    const juce::String& presetName,
                                    const juce::File& presetFile,
                                    int paramCount,
                                    const juce::String& ext,
                                    bool syncedToDrive);
    bool exportChainPresetsIsolated (const juce::File& chainFile,
                                     const juce::File& outFolder,
                                     int& outExportedCount,
                                     juce::String& statusOut);

    bool openHostedPluginForPreset (const beatgangsta::DiscoveredVstItem& item, juce::String& errOut);
    void closeHostedPluginForPreset();
    bool hasHostedPresetPlugin() const;
    beatgangsta::DiscoveredVstItem getHostedPresetPluginInfo() const;
    juce::AudioProcessorEditor* createHostedPluginEditor();
    std::vector<beatgangsta::HostedParamSnapshot> getHostedParamsSnapshot() const;
    void setHostedParameterNormalized (int paramIndex, float normalizedValue);
    bool captureActivePluginPreset (const juce::String& presetName,
                                    juce::File& outPresetFile,
                                    juce::String& outTemplateB64,
                                    juce::var& outParamsJson,
                                    juce::String& errOut);
    std::vector<beatgangsta::CapturedPresetEntry> getCapturedPresets() const;
    void markCapturedPresetSynced (const juce::String& filePath);

    // Diagnostics, Error Codes & Quarantine (Copy/Paste Friendly)
    void logDiagnostic (const juce::String& code,
                        const juce::String& title,
                        const juce::String& explanation,
                        const juce::String& detail,
                        bool isError = true);
    std::vector<beatgangsta::DiagnosticEntry> getDiagnostics() const;
    int getErrorDiagnosticCount() const;
    void clearDiagnostics();
    juce::String buildDiagnosticReportText() const;
    juce::StringArray getQuarantinedFiles() const;
    void clearQuarantinedFiles();

    // Chain Hosting (.bgchain)
    bool loadBgChainFile (const juce::File& chainFile, juce::String& statusOut);
    std::vector<beatgangsta::RackSlotInfo> getRackSlots() const;
    juce::String getLastChainTitle() const;

    // Drum Vault Audio Audition Player + DSP Preview Fallback
    juce::AudioFormatManager& getAudioFormatManager() { return auditionFormatManager; }
    bool playAudioFile (const juce::File& file, const juce::String& sampleId);
    bool playSynthesizedPreview (const beatgangsta::VaultSampleItem& sample);
    void stopSamplePlayback();
    bool isSamplePlaying (const juce::String& sampleId) const;
    juce::String getCurrentlyPlayingSampleId() const;

private:
    class ScanWorkerThread : public juce::Thread
    {
    public:
        explicit ScanWorkerThread (BeatGangstaRackAudioProcessor& o)
            : juce::Thread ("BG_VST_Folder_Scanner"), owner (o) {}
        void run() override;
        juce::File targetOutputJson;
    private:
        BeatGangstaRackAudioProcessor& owner;
    };

    void runScanJob (const juce::File& outputJsonFile);
    void saveGearPresetMapJson (const juce::File& outputJsonFile,
                                const std::vector<beatgangsta::DiscoveredVstItem>& list) const;
    void loadCachedScanFromDisk();
    void loadScanFoldersFromDisk();
    void saveScanFoldersToDisk() const;
    void loadSessionFromDisk();
    void saveSessionToDisk() const;
    void loadCapturedPresetsFromDisk();
    void saveCapturedPresetsToDisk() const;
    void recomputeUploadFlagsLocked();
    void checkPreviousScanDeadman();
    void addQuarantinedFile (const juce::String& filePath);
    void runWindowsSelfUpgradeIfBundled();

    juce::AudioPluginFormatManager formatManager;
    juce::KnownPluginList knownPlugins;
    juce::OwnedArray<juce::AudioPluginInstance> hostedPlugins;
    std::vector<beatgangsta::RackSlotInfo> rackSlots;
    juce::String lastChainTitle { "No .bgchain loaded" };

    // Live Preset Creator Host
    mutable juce::CriticalSection presetHostLock;
    std::unique_ptr<juce::AudioPluginInstance> presetHostPlugin;
    beatgangsta::DiscoveredVstItem hostedPresetInfo;
    std::vector<beatgangsta::CapturedPresetEntry> capturedPresets;

    std::vector<beatgangsta::ScanFolderItem> scanFolders;
    std::vector<beatgangsta::DiscoveredVstItem> discoveredPlugins;
    std::vector<beatgangsta::BeatGangstaGearItem> serverGearRack;
    beatgangsta::VstSessionState sessionState;

    std::vector<beatgangsta::DiagnosticEntry> diagnostics;
    juce::String scanStatusText { "Ready. Sign in with Google or scan your VST folders across PC, Mac, and Linux." };
    juce::String currentScanningFile;
    std::atomic<bool> scanRunning { false };
    std::atomic<int> scanPhase { 0 };
    std::atomic<bool> scanCancelFlag { false };
    std::atomic<bool> scanSkipFlag { false };
    std::atomic<int> scanIndex { 0 };
    std::atomic<int> scanTotal { 0 };
    std::atomic<juce::int64> currentFileStartMs { 0 };
    std::atomic<juce::uint64> scanRevision { 0 };
    std::unique_ptr<ScanWorkerThread> scanThread;

    mutable juce::CriticalSection chainLock;
    mutable juce::CriticalSection dataLock;

    // Sample Audition Engine (declared in safe destruction order)
    juce::AudioFormatManager auditionFormatManager;
    juce::AudioBuffer<float> auditionScratchBuffer;
    std::unique_ptr<juce::PositionableAudioSource> auditionSource;
    juce::AudioTransportSource auditionTransport;
    juce::CriticalSection auditionLock;
    juce::String currentPlayingSampleId;

    double currentSampleRate = 44100.0;
    int currentBlockSize = 512;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (BeatGangstaRackAudioProcessor)
};
