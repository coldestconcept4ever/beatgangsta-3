#pragma once
#include <juce_audio_processors/juce_audio_processors.h>
#include <juce_gui_basics/juce_gui_basics.h>
#include "PluginProcessor.h"
#include <atomic>
#include <functional>
#include <map>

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

private:
    enum class ActiveTab { GearRack, DrumVault, Chains, Admin };
    enum class GearFilter { All, NotUploaded, InGearRack };

    void timerCallback() override;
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

    BeatGangstaRackAudioProcessor& audioProcessor;
    juce::Image mascotImage;
    ActiveTab currentTab = ActiveTab::GearRack;
    GearFilter currentGearFilter = GearFilter::All;
    bool folderDrawerOpen = false;
    bool isBusySync = false;

    // Header & Auth Controls
    juce::Label brandTitleLabel;
    juce::Label userBadgeLabel;
    juce::TextEditor serverUrlEditor;
    juce::TextButton googleSignInBtn { "Sign in with Google" };
    juce::TextButton pasteTokenBtn { "Token" };
    juce::TextButton signOutBtn { "Sign Out" };

    // Main Navigation Tabs
    juce::TextButton tabGearBtn { "Gear Rack & Scan" };
    juce::TextButton tabVaultBtn { "Drum Vault" };
    juce::TextButton tabChainsBtn { "Rack Chains" };
    juce::TextButton tabAdminBtn { "Admin Users" };

    // Tab 1: Gear Rack & Scanner Controls
    juce::TextButton scanFoldersBtn { "Scan VST Folders" };
    juce::TextButton addFolderBtn { "+ Add Folder" };
    juce::TextButton toggleFoldersBtn { "Folders" };
    juce::TextButton resetFoldersBtn { "Reset Defaults" };
    juce::TextEditor gearSearchEditor;
    juce::TextButton filterAllBtn { "All" };
    juce::TextButton filterNewBtn { "Not Uploaded" };
    juce::TextButton filterSyncedBtn { "In Gear Rack" };
    BgIconButton syncAllBtn { "Sync All (0)", BgIconButton::IconKind::Refresh, juce::Colour (0xffeab308), juce::Colour (0xff051a12) };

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

    // Tab 2: Drum Vault Controls
    BgIconButton refreshVaultBtn { "Connect / Refresh Drive", BgIconButton::IconKind::Refresh, juce::Colour (0xff10b981), juce::Colour (0xff041711) };
    BgIconButton uploadOneShotsBtn { "+ Upload One-Shots", BgIconButton::IconKind::UpArrow, juce::Colour (0xffeab308), juce::Colour (0xff051a12) };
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

    // Tab 3: Rack Chains Controls
    juce::TextButton loadChainBtn { "Load .bgchain From MIDI ZIP" };
    juce::Label chainTitleLabel;

    // Tab 4: Admin Directory & User Vault Inspector Controls
    juce::TextEditor adminSearchEditor;
    BgIconButton refreshAdminBtn { "Refresh Users", BgIconButton::IconKind::Refresh, juce::Colour (0xff10b981), juce::Colour (0xff041711) };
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

    // Footer Status
    juce::Label statusLabel;
    bool statusIsError = false;

    // Cached View Data
    std::vector<beatgangsta::ScanFolderItem> scanFoldersCache;
    std::vector<beatgangsta::DiscoveredVstItem> filteredPlugins;

    std::vector<beatgangsta::VaultSampleItem> allVaultSamples;
    std::vector<beatgangsta::VaultSampleItem> filteredVaultSamples;
    juce::String activeVaultCategory { "all" };
    std::map<juce::String, int> vaultCategoryCounts;

    std::vector<beatgangsta::AdminUserEntry> allAdminUsers;
    std::vector<beatgangsta::AdminUserEntry> filteredAdminUsers;
    beatgangsta::AdminUserEntry selectedAdminUser;
    std::vector<beatgangsta::VaultSampleItem> selectedAdminUserSamples;

    std::unique_ptr<juce::FileChooser> fileChooser;
    std::unique_ptr<BgLoopbackAuthThread> loopbackThread;
    juce::ThreadPool workerPool { 2 };
    std::shared_ptr<std::atomic<bool>> aliveFlag = std::make_shared<std::atomic<bool>> (true);

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (BeatGangstaRackAudioProcessorEditor)
};
