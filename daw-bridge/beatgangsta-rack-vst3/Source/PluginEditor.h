#pragma once
#include <juce_audio_processors/juce_audio_processors.h>
#include <juce_gui_basics/juce_gui_basics.h>
#include "PluginProcessor.h"
#include <atomic>
#include <functional>
#include <map>

class BgWebLookAndFeel : public juce::LookAndFeel_V4
{
public:
    BgWebLookAndFeel();
    void setPalette (const beatgangsta::VstThemePalette& next);
    const beatgangsta::VstThemePalette& getPalette() const { return palette; }

    void drawButtonBackground (juce::Graphics& g,
                               juce::Button& button,
                               const juce::Colour& backgroundColour,
                               bool shouldDrawButtonAsHighlighted,
                               bool shouldDrawButtonAsDown) override;

    void fillTextEditorBackground (juce::Graphics& g, int width, int height, juce::TextEditor& ed) override;
    void drawTextEditorOutline (juce::Graphics& g, int width, int height, juce::TextEditor& ed) override;

    void drawComboBox (juce::Graphics& g, int width, int height, bool isButtonDown,
                       int buttonX, int buttonY, int buttonW, int buttonH,
                       juce::ComboBox& box) override;

    void drawLinearSlider (juce::Graphics& g, int x, int y, int width, int height,
                           float sliderPos, float minSliderPos, float maxSliderPos,
                           juce::Slider::SliderStyle style, juce::Slider& slider) override;

    void drawScrollbar (juce::Graphics& g, juce::ScrollBar& scrollbar,
                        int x, int y, int width, int height,
                        bool isScrollbarVertical, int thumbStartPosition, int thumbSize,
                        bool isMouseOver, bool isMouseDown) override;

private:
    beatgangsta::VstThemePalette palette;
};

class BgIconButton : public juce::Button
{
public:
    enum class IconKind
    {
        None,
        Refresh,
        UpArrow,
        Play,
        Stop
    };

    BgIconButton (const juce::String& labelText, IconKind kind, juce::Colour bg, juce::Colour fg);
    void setIconKind (IconKind kind) { iconKind = kind; repaint(); }
    void setPalette (juce::Colour bg, juce::Colour fg) { bgColour = bg; fgColour = fg; repaint(); }
    void paintButton (juce::Graphics& g, bool shouldDrawButtonAsHighlighted, bool shouldDrawButtonAsDown) override;

private:
    IconKind iconKind;
    juce::Colour bgColour;
    juce::Colour fgColour;
};

class HostedPluginWindow : public juce::DocumentWindow
{
public:
    HostedPluginWindow (const juce::String& title,
                        juce::Colour bgColour,
                        std::function<void()> onCloseCb);
    ~HostedPluginWindow() override;
    void closeButtonPressed() override;

private:
    std::function<void()> onClose;
};

class BgLoopbackAuthThread : public juce::Thread
{
public:
    BgLoopbackAuthThread (juce::String serverBaseUrl,
                          std::function<void (juce::String token, juce::String email, juce::String name, bool isAdmin)> onSuccess,
                          std::function<void (juce::String errMsg)> onError);
    ~BgLoopbackAuthThread() override;
    void run() override;

private:
    juce::String serverUrl;
    std::function<void (juce::String, juce::String, juce::String, bool)> successCb;
    std::function<void (juce::String)> errorCb;
};

class BeatGangstaRackAudioProcessorEditor : public juce::AudioProcessorEditor,
                                            private juce::Timer
{
public:
    explicit BeatGangstaRackAudioProcessorEditor (BeatGangstaRackAudioProcessor&);
    ~BeatGangstaRackAudioProcessorEditor() override;

    void paint (juce::Graphics&) override;
    void resized() override;

    const beatgangsta::VstThemePalette& getThemePalette() const { return themePalette; }

private:
    enum class ActiveTab { GearRack, PresetCreator, DrumVault, Chains, Admin };
    enum class GearFilter { All, NotUploaded, InGearRack };

    void timerCallback() override;
    void applyTheme (beatgangsta::VstTheme theme, bool persistToProcessor);
    void switchTab (ActiveTab tab);
    void refreshAuthUi();
    void updateStatusBanner (const juce::String& text, bool isError = false);

    // Async Cloud Actions
    void startGoogleLoopbackLogin();
    void promptPasteTokenLogin();
    void fetchWhoAmIAndInitialData();
    void fetchUserGearRackAsync();
    void scanLocalFoldersNow();
    void syncSinglePluginToBeatGangsta (int filteredIndex);
    void syncAllUnuploadedPlugins();
    void learnAndSyncAllToDrive();
    void exportLoadedChainPresets();
    void openPluginInPresetCreator (int filteredIndex);

    // Preset Creator Actions
    void refreshPresetCreatorPluginList();
    void loadSelectedPluginForPresetCreator (const beatgangsta::DiscoveredVstItem& item);
    void refreshHostedParamsUi();
    void openNativePluginGuiWindow();
    void closeNativePluginGuiWindow();
    void captureAndSyncPresetAsync();

    // Drum Vault Actions
    void fetchDrumVaultAsync (bool forceDriveRefresh);
    void uploadSelectedOneShotsAsync();
    void auditionSample (const beatgangsta::VaultSampleItem& sample);
    void fetchAdminUsersAsync();
    void fetchAdminUserVaultAsync (const beatgangsta::AdminUserEntry& user, bool forceDriveRefresh);

    // List rebuild helpers
    void rebuildFilteredPlugins();
    void rebuildFilteredVaultSamples();
    void rebuildFilteredAdminUsers();
    void rebuildFolderRows();

    void refreshDiagnosticsUi();
    void copyDiagnosticsToClipboard();

    BeatGangstaRackAudioProcessor& audioProcessor;
    BgWebLookAndFeel bgLookAndFeel;
    beatgangsta::VstTheme currentTheme = beatgangsta::VstTheme::Coldest;
    beatgangsta::VstThemePalette themePalette;

    juce::Image mascotImage;
    ActiveTab currentTab = ActiveTab::GearRack;
    GearFilter currentGearFilter = GearFilter::All;
    bool folderDrawerOpen = false;
    bool diagnosticsDrawerOpen = false;
    bool isBusySync = false;
    bool isBusyLearnAll = false;
    std::atomic<bool> learnCancelFlag { false };
    bool lastScanWasRunning = false;
    bool appliedWindowIcon = false;
    juce::uint64 lastSeenRevision = 0;

    // Header & Auth Controls
    juce::Label userBadgeLabel;
    juce::ComboBox themeSelectorBox;
    juce::TextEditor serverUrlEditor;
    juce::TextButton googleSignInBtn { "Sign in with Google" };
    juce::TextButton pasteTokenBtn { "Token" };
    juce::TextButton signOutBtn { "Sign Out" };

    // Main Navigation Tabs
    juce::TextButton tabGearBtn { "Gear Rack & Scan" };
    juce::TextButton tabPresetBtn { "Preset Creator" };
    juce::TextButton tabVaultBtn { "Drum Vault" };
    juce::TextButton tabChainsBtn { "Rack Chains" };
    juce::TextButton tabAdminBtn { "Admin Users" };

    // Tab 1: Gear Rack & Two-Pass Scanner Controls
    juce::TextButton scanFoldersBtn { "Scan VST Folders" };
    juce::TextButton skipPluginBtn { "Skip Plugin" };
    juce::TextButton addFolderBtn { "+ Add Folder" };
    juce::TextButton toggleFoldersBtn { "Folders" };
    juce::TextButton resetFoldersBtn { "Reset Defaults" };
    juce::TextEditor gearSearchEditor;
    juce::TextButton filterAllBtn { "All" };
    juce::TextButton filterNewBtn { "Not Uploaded" };
    juce::TextButton filterSyncedBtn { "In Gear Rack" };
    BgIconButton learnAllDriveBtn { "Learn All -> Drive", BgIconButton::IconKind::UpArrow, juce::Colour (0xff0284c7), juce::Colours::white };
    BgIconButton syncAllBtn { "Sync All (0)", BgIconButton::IconKind::Refresh, juce::Colour (0xff0ea5e9), juce::Colours::white };

    class FolderListModel : public juce::ListBoxModel
    {
    public:
        explicit FolderListModel (BeatGangstaRackAudioProcessorEditor& o) : owner (o) {}
        int getNumRows() override;
        void paintListBoxItem (int, juce::Graphics&, int, int, bool) override {}
        juce::Component* refreshComponentForRow (int row, bool, juce::Component* existing) override;
    private:
        BeatGangstaRackAudioProcessorEditor& owner;
    };

    class GearListModel : public juce::ListBoxModel
    {
    public:
        explicit GearListModel (BeatGangstaRackAudioProcessorEditor& o) : owner (o) {}
        int getNumRows() override;
        void paintListBoxItem (int, juce::Graphics&, int, int, bool) override {}
        juce::Component* refreshComponentForRow (int row, bool, juce::Component* existing) override;
    private:
        BeatGangstaRackAudioProcessorEditor& owner;
    };

    FolderListModel folderListModel { *this };
    juce::ListBox folderListBox { "ScanFolders", &folderListModel };
    GearListModel gearListModel { *this };
    juce::ListBox gearListBox { "GearList", &gearListModel };

    // Tab 2: Preset Creator Controls
    juce::ComboBox presetPluginSelector;
    juce::TextButton loadPresetPluginBtn { "Load VST" };
    juce::TextButton openNativeGuiBtn { "Open Plugin GUI" };
    juce::TextButton refreshParamsBtn { "Refresh Params" };
    juce::TextEditor presetNameEditor;
    juce::TextEditor paramSearchEditor;
    BgIconButton captureAndSyncBtn { "Save Preset & Sync", BgIconButton::IconKind::UpArrow, juce::Colour (0xff0ea5e9), juce::Colours::white };
    juce::Label presetHostSummaryLabel;

    class HostedParamModel : public juce::ListBoxModel
    {
    public:
        explicit HostedParamModel (BeatGangstaRackAudioProcessorEditor& o) : owner (o) {}
        int getNumRows() override;
        void paintListBoxItem (int, juce::Graphics&, int, int, bool) override {}
        juce::Component* refreshComponentForRow (int row, bool, juce::Component* existing) override;
    private:
        BeatGangstaRackAudioProcessorEditor& owner;
    };

    class CapturedPresetModel : public juce::ListBoxModel
    {
    public:
        explicit CapturedPresetModel (BeatGangstaRackAudioProcessorEditor& o) : owner (o) {}
        int getNumRows() override;
        void paintListBoxItem (int row, juce::Graphics& g, int w, int h, bool selected) override;
    private:
        BeatGangstaRackAudioProcessorEditor& owner;
    };

    HostedParamModel hostedParamModel { *this };
    juce::ListBox hostedParamBox { "HostedParams", &hostedParamModel };
    CapturedPresetModel capturedPresetModel { *this };
    juce::ListBox capturedPresetBox { "CapturedPresets", &capturedPresetModel };

    // Tab 3: Drum Vault Controls
    BgIconButton refreshVaultBtn { "Connect / Refresh Drive", BgIconButton::IconKind::Refresh, juce::Colour (0xff0ea5e9), juce::Colours::white };
    BgIconButton uploadOneShotsBtn { "+ Upload One-Shots", BgIconButton::IconKind::UpArrow, juce::Colour (0xff0284c7), juce::Colours::white };
    juce::TextEditor vaultSearchEditor;
    juce::Label vaultSummaryLabel;

    class VaultCategoryModel : public juce::ListBoxModel
    {
    public:
        explicit VaultCategoryModel (BeatGangstaRackAudioProcessorEditor& o) : owner (o) {}
        int getNumRows() override;
        void paintListBoxItem (int row, juce::Graphics& g, int w, int h, bool selected) override;
        void selectedRowsChanged (int lastRowSelected) override;
    private:
        BeatGangstaRackAudioProcessorEditor& owner;
    };

    class VaultSampleModel : public juce::ListBoxModel
    {
    public:
        explicit VaultSampleModel (BeatGangstaRackAudioProcessorEditor& o, bool isAdminPane) : owner (o), adminPane (isAdminPane) {}
        int getNumRows() override;
        void paintListBoxItem (int, juce::Graphics&, int, int, bool) override {}
        juce::Component* refreshComponentForRow (int row, bool, juce::Component* existing) override;
    private:
        BeatGangstaRackAudioProcessorEditor& owner;
        bool adminPane = false;
    };

    VaultCategoryModel vaultCategoryModel { *this };
    juce::ListBox vaultCategoryBox { "VaultCategories", &vaultCategoryModel };
    VaultSampleModel vaultSampleModel { *this, false };
    juce::ListBox vaultSampleBox { "VaultSamples", &vaultSampleModel };

    // Tab 4: Rack Chains Controls
    juce::TextButton loadChainBtn { "Load .bgchain From MIDI ZIP" };
    BgIconButton renderChainPresetsBtn { "Export .vst3preset Files", BgIconButton::IconKind::UpArrow, juce::Colour (0xff0284c7), juce::Colours::white };
    juce::Label chainTitleLabel;
    juce::File lastLoadedChainFile;

    // Tab 5: Admin Directory & User Vault Inspector Controls
    juce::TextEditor adminSearchEditor;
    BgIconButton refreshAdminBtn { "Refresh Users", BgIconButton::IconKind::Refresh, juce::Colour (0xff0ea5e9), juce::Colours::white };
    juce::Label adminUserVaultHeaderLabel;

    class AdminUserModel : public juce::ListBoxModel
    {
    public:
        explicit AdminUserModel (BeatGangstaRackAudioProcessorEditor& o) : owner (o) {}
        int getNumRows() override;
        void paintListBoxItem (int row, juce::Graphics& g, int w, int h, bool selected) override;
        void listBoxItemClicked (int row, const juce::MouseEvent&) override;
    private:
        BeatGangstaRackAudioProcessorEditor& owner;
    };

    AdminUserModel adminUserModel { *this };
    juce::ListBox adminUserBox { "AdminUsers", &adminUserModel };
    VaultSampleModel adminSampleModel { *this, true };
    juce::ListBox adminSampleBox { "AdminSamples", &adminSampleModel };

    // Footer Status & Copyable Error Diagnostics Drawer
    juce::Label statusLabel;
    bool statusIsError = false;
    juce::TextButton copyErrorBtn { "Copy Error" };
    juce::TextButton toggleLogsBtn { "Logs (0)" };
    juce::TextEditor diagnosticsEditor;
    juce::TextButton clearQuarantineBtn { "Clear Skipped" };
    juce::TextButton clearLogsBtn { "Clear Logs" };

    // Cached View Data
    std::vector<beatgangsta::ScanFolderItem> scanFoldersCache;
    std::vector<beatgangsta::DiscoveredVstItem> filteredPlugins;
    std::vector<beatgangsta::DiscoveredVstItem> presetPickerPlugins;
    std::vector<beatgangsta::HostedParamSnapshot> allHostedParams;
    std::vector<beatgangsta::HostedParamSnapshot> filteredHostedParams;
    std::vector<beatgangsta::CapturedPresetEntry> capturedPresetsCache;

    std::vector<beatgangsta::VaultSampleItem> allVaultSamples;
    std::vector<beatgangsta::VaultSampleItem> filteredVaultSamples;
    juce::String activeVaultCategory { "all" };
    std::map<juce::String, int> vaultCategoryCounts;

    std::vector<beatgangsta::AdminUserEntry> allAdminUsers;
    std::vector<beatgangsta::AdminUserEntry> filteredAdminUsers;
    beatgangsta::AdminUserEntry selectedAdminUser;
    std::vector<beatgangsta::VaultSampleItem> selectedAdminUserSamples;

    std::unique_ptr<HostedPluginWindow> nativePluginWindow;
    std::unique_ptr<juce::FileChooser> fileChooser;
    std::unique_ptr<BgLoopbackAuthThread> loopbackThread;
    juce::ThreadPool workerPool { 2 };
    std::shared_ptr<std::atomic<bool>> aliveFlag = std::make_shared<std::atomic<bool>> (true);

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (BeatGangstaRackAudioProcessorEditor)
};
