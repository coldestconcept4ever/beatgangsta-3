#include "PluginProcessor.h"
#include "PluginEditor.h"
#include "BinaryData.h"
#include <cstring>

namespace
{
const juce::Colour kBgDark      { 0xff051711 };
const juce::Colour kPanelDark   { 0xff0b241b };
const juce::Colour kCardDark    { 0xff0f2e23 };
const juce::Colour kBorderDark  { 0xff1e4d3c };
const juce::Colour kEmerald     { 0xff10b981 };
const juce::Colour kGold        { 0xffeab308 };
const juce::Colour kCrimson     { 0xffef4444 };
const juce::Colour kTextMuted   { 0xff94a3b8 };

struct VaultCategoryDef
{
    const char* key;
    const char* label;
    juce::uint32 colourHex;
};

static const VaultCategoryDef kVaultCategories[] = {
    { "all",         "All One-Shots", 0xff10b981 },
    { "kicks",       "Kicks",         0xffef4444 },
    { "808s",        "808s & Sub",    0xfff97316 },
    { "snares",      "Snares",        0xffeab308 },
    { "claps",       "Claps & Snaps", 0xffec4899 },
    { "closed_hats", "Closed Hats",   0xff38bdf8 },
    { "open_hats",   "Open Hats",     0xff0ea5e9 },
    { "cymbals",     "Cymbals",       0xffa855f7 },
    { "percs",       "Percs",         0xff14b8a6 },
    { "toms",        "Toms",          0xff8b5cf6 },
    { "vox",         "Vox Chops",     0xfff43f5e },
    { "fx",          "FX & Impacts",  0xff64748b }
};

juce::var performHttpJson (const juce::String& method,
                           const juce::String& fullUrl,
                           const juce::String& bearerToken,
                           const juce::String& jsonBody,
                           int& outStatus,
                           juce::String& outError)
{
    outStatus = 0;
    juce::String headers;
    if (bearerToken.isNotEmpty())
        headers << "Authorization: Bearer " << bearerToken << "\r\n";

    juce::URL reqUrl (fullUrl);
    if (method == "POST")
    {
        headers << "Content-Type: application/json\r\n";
        reqUrl = reqUrl.withPOSTData (jsonBody);
    }

    auto opts = juce::URL::InputStreamOptions (juce::URL::ParameterHandling::inAddress)
                    .withExtraHeaders (headers)
                    .withHttpRequestCmd (method)
                    .withConnectionTimeoutMs (45000)
                    .withStatusCode (&outStatus);

    std::unique_ptr<juce::InputStream> stream (reqUrl.createInputStream (opts));
    if (stream == nullptr)
    {
        outError = "Connection failed (HTTP " + juce::String (outStatus) + ")";
        return {};
    }

    const auto responseText = stream->readEntireStreamAsString();
    auto parsed = juce::JSON::parse (responseText);
    if (outStatus >= 400)
    {
        if (auto* o = parsed.getDynamicObject())
        {
            auto err = o->getProperty ("error").toString();
            if (err.isNotEmpty()) outError = err;
        }
        if (outError.isEmpty())
            outError = "Server returned HTTP " + juce::String (outStatus);
    }
    return parsed;
}

bool performHttpDownload (const juce::String& fullUrl,
                          const juce::String& bearerToken,
                          juce::MemoryBlock& dest,
                          int& outStatus,
                          juce::String& outError)
{
    outStatus = 0;
    juce::String headers;
    if (bearerToken.isNotEmpty())
        headers << "Authorization: Bearer " << bearerToken << "\r\n";

    auto opts = juce::URL::InputStreamOptions (juce::URL::ParameterHandling::inAddress)
                    .withExtraHeaders (headers)
                    .withHttpRequestCmd ("GET")
                    .withConnectionTimeoutMs (45000)
                    .withStatusCode (&outStatus);

    std::unique_ptr<juce::InputStream> stream (juce::URL (fullUrl).createInputStream (opts));
    if (stream == nullptr || outStatus >= 400)
    {
        outError = "Stream failed (HTTP " + juce::String (outStatus) + ")";
        return false;
    }
    stream->readIntoMemoryBlock (dest);
    return dest.getSize() > 0;
}

class FolderRowComp : public juce::Component
{
public:
    FolderRowComp (std::function<void (int, bool)> onToggle, std::function<void (int)> onRemove)
        : toggleCb (std::move (onToggle)), removeCb (std::move (onRemove))
    {
        addAndMakeVisible (enabledBtn);
        addAndMakeVisible (pathLabel);
        addAndMakeVisible (removeBtn);

        enabledBtn.setButtonText ("");
        enabledBtn.setClickingTogglesState (true);
        enabledBtn.onClick = [this]()
        {
            if (rowIdx >= 0 && toggleCb)
                toggleCb (rowIdx, enabledBtn.getToggleState());
        };

        pathLabel.setColour (juce::Label::textColourId, juce::Colours::white);
        pathLabel.setFont (juce::FontOptions (11.5f));
        pathLabel.setMinimumHorizontalScale (0.7f);

        removeBtn.setColour (juce::TextButton::buttonColourId, juce::Colour (0xff3b1116));
        removeBtn.setColour (juce::TextButton::textColourOffId, juce::Colour (0xfffca5a5));
        removeBtn.onClick = [this]()
        {
            if (rowIdx >= 0 && removeCb)
                removeCb (rowIdx);
        };
    }

    void updateRow (int row, const beatgangsta::ScanFolderItem& item)
    {
        rowIdx = row;
        enabledBtn.setToggleState (item.enabled, juce::dontSendNotification);
        pathLabel.setText (item.path + (item.isDefault ? "  (OS Default)" : "  (Custom)"), juce::dontSendNotification);
        pathLabel.setAlpha (item.enabled ? 1.0f : 0.45f);
    }

    void paint (juce::Graphics& g) override
    {
        g.setColour (kCardDark);
        g.fillRoundedRectangle (getLocalBounds().reduced (2, 1).toFloat(), 4.0f);
    }

    void resized() override
    {
        auto b = getLocalBounds().reduced (6, 2);
        enabledBtn.setBounds (b.removeFromLeft (24));
        removeBtn.setBounds (b.removeFromRight (58));
        b.removeFromRight (4);
        pathLabel.setBounds (b);
    }

private:
    int rowIdx = -1;
    juce::ToggleButton enabledBtn;
    juce::Label pathLabel;
    juce::TextButton removeBtn { "Remove" };
    std::function<void (int, bool)> toggleCb;
    std::function<void (int)> removeCb;
};

class GearRowComp : public juce::Component
{
public:
    explicit GearRowComp (std::function<void (int)> onSyncSingle)
        : syncCb (std::move (onSyncSingle))
    {
        addAndMakeVisible (syncBtn);
        syncBtn.onClick = [this]()
        {
            if (rowIdx >= 0 && syncCb)
                syncCb (rowIdx);
        };
    }

    void updateRow (int row, const beatgangsta::DiscoveredVstItem& item)
    {
        rowIdx = row;
        plugin = item;
        syncBtn.setVisible (!item.inGearRack);
        syncBtn.setEnabled (!item.isSyncing);
        syncBtn.setButtonText (item.isSyncing ? "Syncing..." : "Sync");
        repaint();
    }

    void paint (juce::Graphics& g) override
    {
        auto area = getLocalBounds().reduced (2, 2).toFloat();
        g.setColour (plugin.inGearRack ? kPanelDark : juce::Colour (0xff192313));
        g.fillRoundedRectangle (area, 6.0f);
        g.setColour (plugin.inGearRack ? kBorderDark : kGold.withAlpha (0.55f));
        g.drawRoundedRectangle (area, 6.0f, 1.0f);

        auto textArea = getLocalBounds().reduced (10, 4);
        const int rightReserve = plugin.inGearRack ? 132 : 210;
        auto mainArea = textArea.withTrimmedRight (rightReserve);

        g.setColour (juce::Colours::white);
        g.setFont (juce::FontOptions (13.0f, juce::Font::bold));
        g.drawFittedText (plugin.name, mainArea.removeFromTop (18), juce::Justification::centredLeft, 1);

        g.setColour (kTextMuted);
        g.setFont (juce::FontOptions (11.0f));
        juce::String sub = plugin.manufacturer + "  |  " + plugin.format + "  |  " + juce::String (plugin.parameterCount) + " params";
        g.drawFittedText (sub, mainArea, juce::Justification::centredLeft, 1);

        // Status Badge
        auto badgeArea = juce::Rectangle<float> ((float) (getWidth() - (plugin.inGearRack ? 124 : 204)),
                                                 ((float) getHeight() - 22.0f) * 0.5f,
                                                 114.0f, 22.0f);
        g.setColour (plugin.inGearRack ? kEmerald.withAlpha (0.18f) : kCrimson.withAlpha (0.20f));
        g.fillRoundedRectangle (badgeArea, 5.0f);
        g.setColour (plugin.inGearRack ? kEmerald : juce::Colour (0xfffbbf24));
        g.setFont (juce::FontOptions (10.5f, juce::Font::bold));
        g.drawFittedText (plugin.inGearRack ? "IN GEAR RACK" : "NOT UPLOADED",
                          badgeArea.toNearestInt(), juce::Justification::centred, 1);
    }

    void resized() override
    {
        syncBtn.setBounds (getWidth() - 82, (getHeight() - 24) / 2, 74, 24);
    }

private:
    int rowIdx = -1;
    beatgangsta::DiscoveredVstItem plugin;
    BgIconButton syncBtn { "Sync", BgIconButton::IconKind::UpArrow, kGold, juce::Colour (0xff051a12) };
    std::function<void (int)> syncCb;
};

class SampleRowComp : public juce::Component
{
public:
    explicit SampleRowComp (std::function<void (int)> onPlayClick)
        : playCb (std::move (onPlayClick))
    {
        addAndMakeVisible (playBtn);
        playBtn.onClick = [this]()
        {
            if (rowIdx >= 0 && playCb)
                playCb (rowIdx);
        };
    }

    void updateRow (int row, const beatgangsta::VaultSampleItem& item, bool playingNow)
    {
        rowIdx = row;
        sample = item;
        isPlaying = playingNow;
        playBtn.setIconKind (playingNow ? BgIconButton::IconKind::Stop : BgIconButton::IconKind::Play);
        playBtn.setPalette (playingNow ? kCrimson : kEmerald, juce::Colours::white);
        playBtn.setButtonText (playingNow ? "Stop" : "Play");
        repaint();
    }

    void paint (juce::Graphics& g) override
    {
        auto area = getLocalBounds().reduced (2, 2).toFloat();
        g.setColour (isPlaying ? juce::Colour (0xff123c2c) : kPanelDark);
        g.fillRoundedRectangle (area, 6.0f);
        g.setColour (isPlaying ? kEmerald : kBorderDark);
        g.drawRoundedRectangle (area, 6.0f, isPlaying ? 1.5f : 1.0f);

        auto textArea = getLocalBounds().reduced (10, 4);
        textArea.removeFromLeft (72);
        auto badgeZone = textArea.removeFromRight (165);

        g.setColour (juce::Colours::white);
        g.setFont (juce::FontOptions (12.8f, juce::Font::bold));
        g.drawFittedText (sample.name, textArea.removeFromTop (18), juce::Justification::centredLeft, 1);

        g.setColour (kTextMuted);
        g.setFont (juce::FontOptions (10.5f));
        auto sub = sample.exactType.isNotEmpty() ? sample.exactType : (sample.category.toUpperCase() + " One-Shot");
        g.drawFittedText (sub, textArea, juce::Justification::centredLeft, 1);

        // Key / Hz / Category Badges
        auto catPill = badgeZone.removeFromTop (18).reduced (2, 1);
        g.setColour (kGold.withAlpha (0.16f));
        g.fillRoundedRectangle (catPill.toFloat(), 4.0f);
        g.setColour (kGold);
        g.setFont (juce::FontOptions (10.0f, juce::Font::bold));
        g.drawFittedText (sample.category.toUpperCase() + "  |  " + sample.detectedKey, catPill, juce::Justification::centred, 1);

        g.setColour (juce::Colours::white.withAlpha (0.72f));
        g.setFont (juce::FontOptions (10.0f));
        juce::String metrics = juce::String (juce::roundToInt (sample.punchFrequencyHz > 0 ? sample.punchFrequencyHz : sample.fundamentalHz))
                             + "Hz  |  " + juce::String (juce::roundToInt (sample.decayMs)) + "ms";
        g.drawFittedText (metrics, badgeZone, juce::Justification::centred, 1);
    }

    void resized() override
    {
        playBtn.setBounds (8, (getHeight() - 26) / 2, 64, 26);
    }

private:
    int rowIdx = -1;
    beatgangsta::VaultSampleItem sample;
    bool isPlaying = false;
    BgIconButton playBtn { "Play", BgIconButton::IconKind::Play, kEmerald, juce::Colours::white };
    std::function<void (int)> playCb;
};

} // namespace

// ============================================================================
// BgIconButton
// ============================================================================
BgIconButton::BgIconButton (const juce::String& labelText, IconKind kind, juce::Colour bg, juce::Colour fg)
    : juce::Button (labelText), iconKind (kind), bgColour (bg), fgColour (fg)
{
}

void BgIconButton::paintButton (juce::Graphics& g, bool highlighted, bool down)
{
    auto b = getLocalBounds().toFloat().reduced (0.5f);
    auto fill = down ? bgColour.darker (0.25f) : (highlighted ? bgColour.brighter (0.12f) : bgColour);
    if (!isEnabled()) fill = fill.withAlpha (0.45f);

    g.setColour (fill);
    g.fillRoundedRectangle (b, 5.0f);

    g.setColour (fgColour);
    auto iconBox = b.removeFromLeft (22.0f).reduced (5.0f);

    if (iconKind == IconKind::Refresh)
    {
        juce::Path p;
        p.addCentredArc (iconBox.getCentreX(), iconBox.getCentreY(),
                         iconBox.getWidth() * 0.42f, iconBox.getHeight() * 0.42f,
                         0.0f, 0.4f, 5.3f, true);
        g.strokePath (p, juce::PathStrokeType (1.8f, juce::PathStrokeType::curved, juce::PathStrokeType::rounded));
        // Arrow head on top-right of arc
        const float ax = iconBox.getCentreX() + iconBox.getWidth() * 0.30f;
        const float ay = iconBox.getCentreY() - iconBox.getHeight() * 0.25f;
        juce::Path tip;
        tip.addTriangle (ax - 3.5f, ay - 2.0f, ax + 2.5f, ay + 1.0f, ax - 1.5f, ay + 3.5f);
        g.fillPath (tip);
    }
    else if (iconKind == IconKind::UpArrow)
    {
        const float cx = iconBox.getCentreX();
        const float top = iconBox.getY() + 1.0f;
        const float bot = iconBox.getBottom() - 1.0f;
        juce::Path p;
        p.startNewSubPath (cx, bot);
        p.lineTo (cx, top + 2.0f);
        p.startNewSubPath (cx - 4.0f, top + 5.5f);
        p.lineTo (cx, top + 1.5f);
        p.lineTo (cx + 4.0f, top + 5.5f);
        g.strokePath (p, juce::PathStrokeType (1.9f, juce::PathStrokeType::curved, juce::PathStrokeType::rounded));
    }
    else if (iconKind == IconKind::Play)
    {
        juce::Path tri;
        tri.addTriangle (iconBox.getX() + 2.0f, iconBox.getY() + 1.0f,
                         iconBox.getX() + 2.0f, iconBox.getBottom() - 1.0f,
                         iconBox.getRight() - 1.0f, iconBox.getCentreY());
        g.fillPath (tri);
    }
    else if (iconKind == IconKind::Stop)
    {
        g.fillRoundedRectangle (iconBox.reduced (1.5f), 2.0f);
    }

    g.setFont (juce::FontOptions (11.5f, juce::Font::bold));
    g.drawFittedText (getButtonText(), b.toNearestInt().withTrimmedRight (4), juce::Justification::centred, 1);
}

// ============================================================================
// BgLoopbackAuthThread (Google OAuth via system browser + localhost listener)
// ============================================================================
BgLoopbackAuthThread::BgLoopbackAuthThread (juce::String serverBaseUrl,
                                            std::function<void (juce::String, juce::String, juce::String, bool)> onSuccess,
                                            std::function<void (juce::String)> onError)
    : juce::Thread ("BG_Google_Loopback_Auth"),
      serverUrl (std::move (serverBaseUrl)),
      successCb (std::move (onSuccess)),
      errorCb (std::move (onError))
{
}

BgLoopbackAuthThread::~BgLoopbackAuthThread()
{
    signalThreadShouldExit();
    stopThread (2500);
}

void BgLoopbackAuthThread::run()
{
    juce::StreamingSocket listener;
    int boundPort = 0;
    for (int port = 49152; port <= 49178; ++port)
    {
        if (listener.createListener (port, "127.0.0.1"))
        {
            boundPort = port;
            break;
        }
    }

    if (boundPort <= 0)
    {
        juce::MessageManager::callAsync ([cb = errorCb]()
        {
            if (cb) cb ("Could not bind localhost OAuth port. Use 'Token' paste button instead.");
        });
        return;
    }

    const juce::String cbUrl = "http://127.0.0.1:" + juce::String (boundPort) + "/callback";
    const juce::String startUrl = serverUrl + "/api/auth/vst/start?callback="
                                + juce::URL::addEscapeChars (cbUrl, true);

    juce::MessageManager::callAsync ([startUrl]()
    {
        juce::URL (startUrl).launchInDefaultBrowser();
    });

    const auto deadlineMs = juce::Time::getMillisecondCounter() + 180000;
    while (!threadShouldExit() && juce::Time::getMillisecondCounter() < deadlineMs)
    {
        if (listener.waitUntilReady (true, 250) > 0)
        {
            std::unique_ptr<juce::StreamingSocket> client (listener.waitForNextConnection());
            if (client == nullptr) continue;

            if (client->waitUntilReady (true, 3000) > 0)
            {
                char buf[4096] = { 0 };
                const int n = client->read (buf, sizeof (buf) - 1, false);
                if (n > 0)
                {
                    juce::String req (buf, (size_t) n);
                    auto firstLine = req.upToFirstOccurrenceOf ("\r\n", false, false);
                    auto pathPart = firstLine.fromFirstOccurrenceOf ("GET ", false, false)
                                             .upToFirstOccurrenceOf (" HTTP/", false, false);

                    juce::URL parsed ("http://127.0.0.1" + pathPart);
                    auto pNames = parsed.getParameterNames();
                    auto pVals  = parsed.getParameterValues();

                    juce::String token, email, name;
                    bool isAdmin = false;
                    for (int i = 0; i < pNames.size(); ++i)
                    {
                        if (pNames[i] == "token")   token = pVals[i];
                        if (pNames[i] == "email")   email = pVals[i];
                        if (pNames[i] == "name")    name  = pVals[i];
                        if (pNames[i] == "isAdmin") isAdmin = (pVals[i] == "1" || pVals[i] == "true");
                    }

                    const juce::String htmlBody = token.isNotEmpty()
                        ? "<html><body style='background:#051711;color:#fff;font-family:sans-serif;text-align:center;padding:48px;'>"
                          "<h1 style='color:#eab308;'>BeatGangsta Rack Connected</h1>"
                          "<p>Signed in as <b>" + email + "</b>. You can return to your DAW now.</p></body></html>"
                        : "<html><body style='background:#051711;color:#fca5a5;font-family:sans-serif;text-align:center;padding:48px;'>"
                          "<h1>Login Cancelled or Missing Token</h1></body></html>";

                    juce::String httpResp;
                    httpResp << "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\n"
                             << "Content-Length: " << htmlBody.toUTF8().sizeInBytes() - 1 << "\r\nConnection: close\r\n\r\n"
                             << htmlBody;
                    client->write (httpResp.toRawUTF8(), (int) std::strlen (httpResp.toRawUTF8()));
                    client->close();

                    if (token.isNotEmpty())
                    {
                        listener.close();
                        juce::MessageManager::callAsync ([cb = successCb, token, email, name, isAdmin]()
                        {
                            if (cb) cb (token, email, name, isAdmin);
                        });
                        return;
                    }
                }
            }
        }
    }

    listener.close();
}

// ============================================================================
// BeatGangstaRackAudioProcessorEditor
// ============================================================================
BeatGangstaRackAudioProcessorEditor::BeatGangstaRackAudioProcessorEditor (BeatGangstaRackAudioProcessor& p)
    : AudioProcessorEditor (&p), audioProcessor (p)
{
    setSize (880, 640);
    setResizable (true, true);
    setResizeLimits (760, 540, 1400, 960);

    mascotImage = juce::ImageCache::getFromMemory (BinaryData::beatgangsta_mascot_png,
                                                   BinaryData::beatgangsta_mascot_pngSize);

    auto sess = audioProcessor.getSessionState();

    // Header
    addAndMakeVisible (brandTitleLabel);
    brandTitleLabel.setText ("BEATGANGSTA RACK", juce::dontSendNotification);
    brandTitleLabel.setColour (juce::Label::textColourId, kGold);
    brandTitleLabel.setFont (juce::FontOptions (20.0f, juce::Font::bold));

    addAndMakeVisible (userBadgeLabel);
    userBadgeLabel.setColour (juce::Label::textColourId, juce::Colours::white);
    userBadgeLabel.setFont (juce::FontOptions (11.5f, juce::Font::bold));

    addAndMakeVisible (serverUrlEditor);
    serverUrlEditor.setText (sess.serverUrl, false);
    serverUrlEditor.setColour (juce::TextEditor::backgroundColourId, kPanelDark);
    serverUrlEditor.setColour (juce::TextEditor::outlineColourId, kBorderDark);
    serverUrlEditor.setColour (juce::TextEditor::textColourId, juce::Colours::lightgrey);
    serverUrlEditor.onReturnKey = [this]()
    {
        auto s = audioProcessor.getSessionState();
        s.serverUrl = serverUrlEditor.getText().trim();
        audioProcessor.setSessionState (s);
        updateStatusBanner ("Server URL set to " + s.serverUrl);
    };

    addAndMakeVisible (googleSignInBtn);
    googleSignInBtn.setColour (juce::TextButton::buttonColourId, kGold);
    googleSignInBtn.setColour (juce::TextButton::textColourOffId, juce::Colour (0xff051a12));
    googleSignInBtn.onClick = [this]() { startGoogleLoopbackLogin(); };

    addAndMakeVisible (pasteTokenBtn);
    pasteTokenBtn.setColour (juce::TextButton::buttonColourId, kPanelDark);
    pasteTokenBtn.setColour (juce::TextButton::textColourOffId, juce::Colours::lightgrey);
    pasteTokenBtn.onClick = [this]() { promptPasteTokenLogin(); };

    addAndMakeVisible (signOutBtn);
    signOutBtn.setColour (juce::TextButton::buttonColourId, juce::Colour (0xff3f1318));
    signOutBtn.setColour (juce::TextButton::textColourOffId, juce::Colour (0xfffca5a5));
    signOutBtn.onClick = [this]()
    {
        audioProcessor.clearSessionToken();
        allVaultSamples.clear();
        filteredVaultSamples.clear();
        allAdminUsers.clear();
        filteredAdminUsers.clear();
        selectedAdminUserSamples.clear();
        refreshAuthUi();
        rebuildFilteredPlugins();
        vaultSampleBox.updateContent();
        if (currentTab == ActiveTab::Admin) switchTab (ActiveTab::GearRack);
        updateStatusBanner ("Signed out of BeatGangsta Rack.");
    };

    // Nav Tabs
    auto setupNavBtn = [this] (juce::TextButton& btn, ActiveTab t)
    {
        addAndMakeVisible (btn);
        btn.onClick = [this, t]() { switchTab (t); };
    };
    setupNavBtn (tabGearBtn, ActiveTab::GearRack);
    setupNavBtn (tabVaultBtn, ActiveTab::DrumVault);
    setupNavBtn (tabChainsBtn, ActiveTab::Chains);
    setupNavBtn (tabAdminBtn, ActiveTab::Admin);

    // Tab 1: Gear Rack & Scanner
    addAndMakeVisible (scanFoldersBtn);
    scanFoldersBtn.setColour (juce::TextButton::buttonColourId, kEmerald);
    scanFoldersBtn.setColour (juce::TextButton::textColourOffId, juce::Colour (0xff041711));
    scanFoldersBtn.onClick = [this]() { scanLocalFoldersNow(); };

    addAndMakeVisible (addFolderBtn);
    addFolderBtn.setColour (juce::TextButton::buttonColourId, kCardDark);
    addFolderBtn.onClick = [this]()
    {
        fileChooser = std::make_unique<juce::FileChooser> ("Select VST3 / AU Plugin Folder",
                                                           juce::File::getSpecialLocation (juce::File::userHomeDirectory));
        fileChooser->launchAsync (juce::FileBrowserComponent::openMode | juce::FileBrowserComponent::canSelectDirectories,
                                  [this] (const juce::FileChooser& chooser)
        {
            auto dir = chooser.getResult();
            if (dir.isDirectory())
            {
                audioProcessor.addScanFolder (dir.getFullPathName());
                folderDrawerOpen = true;
                rebuildFolderRows();
                resized();
                updateStatusBanner ("Added scan folder: " + dir.getFullPathName());
            }
        });
    };

    addAndMakeVisible (toggleFoldersBtn);
    toggleFoldersBtn.setColour (juce::TextButton::buttonColourId, kPanelDark);
    toggleFoldersBtn.onClick = [this]()
    {
        folderDrawerOpen = !folderDrawerOpen;
        resized();
    };

    addAndMakeVisible (resetFoldersBtn);
    resetFoldersBtn.setColour (juce::TextButton::buttonColourId, kPanelDark);
    resetFoldersBtn.onClick = [this]()
    {
        audioProcessor.resetDefaultScanFolders();
        rebuildFolderRows();
        updateStatusBanner ("Reset VST scan directories to OS defaults.");
    };

    addAndMakeVisible (gearSearchEditor);
    gearSearchEditor.setTextToShowWhenEmpty ("Filter plugins by name or vendor...", kTextMuted);
    gearSearchEditor.setColour (juce::TextEditor::backgroundColourId, kPanelDark);
    gearSearchEditor.setColour (juce::TextEditor::outlineColourId, kBorderDark);
    gearSearchEditor.onTextChange = [this]() { rebuildFilteredPlugins(); };

    addAndMakeVisible (filterAllBtn);
    addAndMakeVisible (filterNewBtn);
    addAndMakeVisible (filterSyncedBtn);
    filterAllBtn.onClick    = [this]() { currentGearFilter = GearFilter::All; rebuildFilteredPlugins(); };
    filterNewBtn.onClick    = [this]() { currentGearFilter = GearFilter::NotUploaded; rebuildFilteredPlugins(); };
    filterSyncedBtn.onClick = [this]() { currentGearFilter = GearFilter::InGearRack; rebuildFilteredPlugins(); };

    addAndMakeVisible (syncAllBtn);
    syncAllBtn.onClick = [this]() { syncAllUnuploadedPlugins(); };

    addAndMakeVisible (folderListBox);
    folderListBox.setRowHeight (28);
    folderListBox.setColour (juce::ListBox::backgroundColourId, juce::Colour (0xff04120d));

    addAndMakeVisible (gearListBox);
    gearListBox.setRowHeight (44);
    gearListBox.setColour (juce::ListBox::backgroundColourId, juce::Colours::transparentBlack);

    // Tab 2: Drum Vault
    addAndMakeVisible (refreshVaultBtn);
    refreshVaultBtn.onClick = [this]() { fetchDrumVaultAsync (true); };

    addAndMakeVisible (uploadOneShotsBtn);
    uploadOneShotsBtn.onClick = [this]() { uploadSelectedOneShotsAsync(); };

    addAndMakeVisible (vaultSearchEditor);
    vaultSearchEditor.setTextToShowWhenEmpty ("Search Drum Vault one-shots (key, name, tag)...", kTextMuted);
    vaultSearchEditor.setColour (juce::TextEditor::backgroundColourId, kPanelDark);
    vaultSearchEditor.setColour (juce::TextEditor::outlineColourId, kBorderDark);
    vaultSearchEditor.onTextChange = [this]() { rebuildFilteredVaultSamples(); };

    addAndMakeVisible (vaultSummaryLabel);
    vaultSummaryLabel.setColour (juce::Label::textColourId, kTextMuted);
    vaultSummaryLabel.setFont (juce::FontOptions (11.5f));

    addAndMakeVisible (vaultCategoryBox);
    vaultCategoryBox.setRowHeight (28);
    vaultCategoryBox.setColour (juce::ListBox::backgroundColourId, kPanelDark);

    addAndMakeVisible (vaultSampleBox);
    vaultSampleBox.setRowHeight (48);
    vaultSampleBox.setColour (juce::ListBox::backgroundColourId, juce::Colours::transparentBlack);

    // Tab 3: Rack Chains
    addAndMakeVisible (loadChainBtn);
    loadChainBtn.setColour (juce::TextButton::buttonColourId, kEmerald);
    loadChainBtn.setColour (juce::TextButton::textColourOffId, juce::Colour (0xff041711));
    loadChainBtn.onClick = [this]()
    {
        fileChooser = std::make_unique<juce::FileChooser> (
            "Select a BeatGangsta .bgchain File",
            BeatGangstaRackAudioProcessor::getBridgeDataDir(),
            "*.bgchain");
        fileChooser->launchAsync (juce::FileBrowserComponent::openMode | juce::FileBrowserComponent::canSelectFiles,
                                  [this] (const juce::FileChooser& chooser)
        {
            auto file = chooser.getResult();
            if (file.existsAsFile())
            {
                juce::String msg;
                const bool ok = audioProcessor.loadBgChainFile (file, msg);
                chainTitleLabel.setText ("Active Chain: " + audioProcessor.getLastChainTitle(), juce::dontSendNotification);
                updateStatusBanner (msg, !ok);
                repaint();
            }
        });
    };

    addAndMakeVisible (chainTitleLabel);
    chainTitleLabel.setText ("Active Chain: " + audioProcessor.getLastChainTitle(), juce::dontSendNotification);
    chainTitleLabel.setColour (juce::Label::textColourId, juce::Colours::white);
    chainTitleLabel.setFont (juce::FontOptions (14.0f, juce::Font::bold));

    // Tab 4: Admin Users
    addAndMakeVisible (adminSearchEditor);
    adminSearchEditor.setTextToShowWhenEmpty ("Search all BeatGangsta users...", kTextMuted);
    adminSearchEditor.setColour (juce::TextEditor::backgroundColourId, kPanelDark);
    adminSearchEditor.setColour (juce::TextEditor::outlineColourId, kBorderDark);
    adminSearchEditor.onTextChange = [this]() { rebuildFilteredAdminUsers(); };

    addAndMakeVisible (refreshAdminBtn);
    refreshAdminBtn.onClick = [this]() { fetchAdminUsersAsync(); };

    addAndMakeVisible (adminUserVaultHeaderLabel);
    adminUserVaultHeaderLabel.setText ("Select a producer on the left to inspect & play their Sample Vault.", juce::dontSendNotification);
    adminUserVaultHeaderLabel.setColour (juce::Label::textColourId, kGold);
    adminUserVaultHeaderLabel.setFont (juce::FontOptions (12.5f, juce::Font::bold));

    addAndMakeVisible (adminUserBox);
    adminUserBox.setRowHeight (44);
    adminUserBox.setColour (juce::ListBox::backgroundColourId, kPanelDark);

    addAndMakeVisible (adminSampleBox);
    adminSampleBox.setRowHeight (48);
    adminSampleBox.setColour (juce::ListBox::backgroundColourId, juce::Colours::transparentBlack);

    // Status footer
    addAndMakeVisible (statusLabel);
    statusLabel.setColour (juce::Label::textColourId, juce::Colours::lightgrey);
    statusLabel.setFont (juce::FontOptions (11.5f));
    statusLabel.setText ("Ready. Sign in with Google or scan your VST folders across PC, Mac, and Linux.", juce::dontSendNotification);

    rebuildFolderRows();
    refreshAuthUi();
    switchTab (ActiveTab::GearRack);
    startTimerHz (6);

    if (sess.vstToken.isNotEmpty())
        fetchWhoAmIAndInitialData();
}

BeatGangstaRackAudioProcessorEditor::~BeatGangstaRackAudioProcessorEditor()
{
    *aliveFlag = false;
    stopTimer();
    loopbackThread.reset();
    workerPool.removeAllJobs (true, 2500);
}

void BeatGangstaRackAudioProcessorEditor::timerCallback()
{
    if (currentTab == ActiveTab::DrumVault)
        vaultSampleBox.repaint();
    else if (currentTab == ActiveTab::Admin)
        adminSampleBox.repaint();
}

void BeatGangstaRackAudioProcessorEditor::updateStatusBanner (const juce::String& text, bool isError)
{
    statusIsError = isError;
    statusLabel.setColour (juce::Label::textColourId, isError ? juce::Colour (0xfffca5a5) : kEmerald);
    statusLabel.setText (text, juce::dontSendNotification);
}

void BeatGangstaRackAudioProcessorEditor::refreshAuthUi()
{
    auto sess = audioProcessor.getSessionState();
    const bool signedIn = sess.vstToken.isNotEmpty();

    googleSignInBtn.setVisible (!signedIn);
    pasteTokenBtn.setVisible (!signedIn);
    signOutBtn.setVisible (signedIn);
    tabAdminBtn.setVisible (signedIn && sess.isAdmin);

    if (signedIn)
    {
        juce::String badge = sess.userEmail;
        if (sess.isAdmin) badge << "  [ADMIN]";
        badge << "  |  " << (sess.driveConnected ? "Drive OK" : "Drive Pending");
        userBadgeLabel.setText (badge, juce::dontSendNotification);
        userBadgeLabel.setColour (juce::Label::textColourId, sess.isAdmin ? kGold : kEmerald);
    }
    else
    {
        userBadgeLabel.setText ("Not signed in (Guest local scan mode)", juce::dontSendNotification);
        userBadgeLabel.setColour (juce::Label::textColourId, kTextMuted);
    }

    resized();
    repaint();
}

void BeatGangstaRackAudioProcessorEditor::switchTab (ActiveTab tab)
{
    currentTab = tab;

    auto styleTab = [this] (juce::TextButton& b, ActiveTab t)
    {
        const bool active = (currentTab == t);
        b.setColour (juce::TextButton::buttonColourId, active ? kGold : kPanelDark);
        b.setColour (juce::TextButton::textColourOffId, active ? juce::Colour (0xff051a12) : juce::Colours::lightgrey);
    };
    styleTab (tabGearBtn, ActiveTab::GearRack);
    styleTab (tabVaultBtn, ActiveTab::DrumVault);
    styleTab (tabChainsBtn, ActiveTab::Chains);
    styleTab (tabAdminBtn, ActiveTab::Admin);

    const bool isGear   = (tab == ActiveTab::GearRack);
    const bool isVault  = (tab == ActiveTab::DrumVault);
    const bool isChains = (tab == ActiveTab::Chains);
    const bool isAdmin  = (tab == ActiveTab::Admin);

    scanFoldersBtn.setVisible (isGear);
    addFolderBtn.setVisible (isGear);
    toggleFoldersBtn.setVisible (isGear);
    resetFoldersBtn.setVisible (isGear && folderDrawerOpen);
    folderListBox.setVisible (isGear && folderDrawerOpen);
    gearSearchEditor.setVisible (isGear);
    filterAllBtn.setVisible (isGear);
    filterNewBtn.setVisible (isGear);
    filterSyncedBtn.setVisible (isGear);
    syncAllBtn.setVisible (isGear);
    gearListBox.setVisible (isGear);

    refreshVaultBtn.setVisible (isVault);
    uploadOneShotsBtn.setVisible (isVault);
    vaultSearchEditor.setVisible (isVault);
    vaultSummaryLabel.setVisible (isVault);
    vaultCategoryBox.setVisible (isVault);
    vaultSampleBox.setVisible (isVault);

    loadChainBtn.setVisible (isChains);
    chainTitleLabel.setVisible (isChains);

    adminSearchEditor.setVisible (isAdmin);
    refreshAdminBtn.setVisible (isAdmin);
    adminUserVaultHeaderLabel.setVisible (isAdmin);
    adminUserBox.setVisible (isAdmin);
    adminSampleBox.setVisible (isAdmin);

    if (isVault && allVaultSamples.empty() && audioProcessor.getSessionState().vstToken.isNotEmpty())
        fetchDrumVaultAsync (false);
    if (isAdmin && allAdminUsers.empty() && audioProcessor.getSessionState().isAdmin)
        fetchAdminUsersAsync();

    resized();
    repaint();
}

// ============================================================================
// Google Sign-In Loopback & Token Auth
// ============================================================================
void BeatGangstaRackAudioProcessorEditor::startGoogleLoopbackLogin()
{
    auto sess = audioProcessor.getSessionState();
    sess.serverUrl = serverUrlEditor.getText().trim();
    audioProcessor.setSessionState (sess);

    updateStatusBanner ("Opening browser for Google Sign-In to BeatGangsta...");
    auto alive = aliveFlag;

    loopbackThread = std::make_unique<BgLoopbackAuthThread> (
        audioProcessor.getSessionState().serverUrl,
        [this, alive] (juce::String token, juce::String email, juce::String name, bool isAdmin)
        {
            if (!*alive) return;
            auto next = audioProcessor.getSessionState();
            next.vstToken = token;
            next.userEmail = email;
            next.userName = name;
            next.isAdmin = isAdmin;
            audioProcessor.setSessionState (next);
            refreshAuthUi();
            updateStatusBanner ("Signed in via Google as " + email + ". Loading Gear Rack & Drive Vault...");
            fetchWhoAmIAndInitialData();
        },
        [this, alive] (juce::String err)
        {
            if (!*alive) return;
            updateStatusBanner (err, true);
        });
    loopbackThread->startThread();
}

void BeatGangstaRackAudioProcessorEditor::promptPasteTokenLogin()
{
    auto* aw = new juce::AlertWindow ("Connect BeatGangsta Account",
                                      "Paste the VST Token copied from BeatGangsta Web:",
                                      juce::MessageBoxIconType::QuestionIcon);
    aw->addTextEditor ("token", "", "VST Login Token:");
    aw->addButton ("Connect", 1, juce::KeyPress (juce::KeyPress::returnKey));
    aw->addButton ("Cancel", 0, juce::KeyPress (juce::KeyPress::escapeKey));
    aw->enterModalState (true, juce::ModalCallbackFunction::create ([this, aw] (int r)
    {
        if (r == 1)
        {
            auto tok = aw->getTextEditorContents ("token").trim();
            if (tok.isNotEmpty())
            {
                auto next = audioProcessor.getSessionState();
                next.serverUrl = serverUrlEditor.getText().trim();
                next.vstToken = tok;
                audioProcessor.setSessionState (next);
                fetchWhoAmIAndInitialData();
            }
        }
        delete aw;
    }), false);
}

void BeatGangstaRackAudioProcessorEditor::fetchWhoAmIAndInitialData()
{
    auto sess = audioProcessor.getSessionState();
    if (sess.vstToken.isEmpty()) return;

    auto alive = aliveFlag;
    workerPool.addJob ([this, alive, sess]()
    {
        int status = 0;
        juce::String err;
        auto res = performHttpJson ("GET", sess.serverUrl + "/api/vst/me", sess.vstToken, {}, status, err);

        juce::MessageManager::callAsync ([this, alive, res, status, err]()
        {
            if (!*alive) return;
            if (status == 401)
            {
                audioProcessor.clearSessionToken();
                refreshAuthUi();
                updateStatusBanner ("Session expired. Please sign in with Google again.", true);
                return;
            }
            if (auto* uObj = res.getProperty ("user", juce::var()).getDynamicObject())
            {
                auto next = audioProcessor.getSessionState();
                next.userEmail = uObj->getProperty ("email").toString();
                next.userName  = uObj->getProperty ("name").toString();
                next.isAdmin   = (bool) uObj->getProperty ("isAdmin");
                next.credits   = (int) uObj->getProperty ("credits");
                next.driveConnected = (bool) res.getProperty ("driveConnected", false);
                audioProcessor.setSessionState (next);
                refreshAuthUi();
                fetchUserGearRackAsync();
            }
            else if (err.isNotEmpty())
            {
                updateStatusBanner (err, true);
            }
        });
    });
}

// ============================================================================
// Gear Rack & Scanner Actions
// ============================================================================
void BeatGangstaRackAudioProcessorEditor::fetchUserGearRackAsync()
{
    auto sess = audioProcessor.getSessionState();
    if (sess.vstToken.isEmpty()) return;

    auto alive = aliveFlag;
    workerPool.addJob ([this, alive, sess]()
    {
        int status = 0;
        juce::String err;
        auto res = performHttpJson ("GET", sess.serverUrl + "/api/vst/gear-rack", sess.vstToken, {}, status, err);

        juce::MessageManager::callAsync ([this, alive, res, status, err]()
        {
            if (!*alive) return;
            if (status >= 400)
            {
                updateStatusBanner (err.isNotEmpty() ? err : "Failed loading BeatGangsta Gear Rack.", true);
                return;
            }

            std::vector<beatgangsta::BeatGangstaGearItem> loaded;
            auto pluginsVar = res.getProperty ("plugins", juce::var());
            if (pluginsVar.isArray())
            {
                for (const auto& p : *pluginsVar.getArray())
                {
                    beatgangsta::BeatGangstaGearItem item;
                    item.vendor = p.getProperty ("vendor", "Unknown").toString();
                    item.name   = p.getProperty ("name", "").toString();
                    item.type   = p.getProperty ("type", "").toString();
                    item.version = p.getProperty ("version", "").toString();
                    item.canonicalKey  = beatgangsta::canonicalizePluginKey (item.vendor, item.name);
                    item.canonicalName = beatgangsta::canonicalizePluginName (item.name);
                    if (item.name.isNotEmpty())
                        loaded.push_back (item);
                }
            }

            audioProcessor.setServerGearRack (loaded);
            rebuildFilteredPlugins();
            updateStatusBanner ("Loaded " + juce::String ((int) loaded.size()) + " plugins from your BeatGangsta Gear Rack.");
        });
    });
}

void BeatGangstaRackAudioProcessorEditor::scanLocalFoldersNow()
{
    auto jsonFile = BeatGangstaRackAudioProcessor::getBridgeDataDir().getChildFile ("Gear_Preset_Map.json");
    updateStatusBanner ("Scanning enabled VST directories...");
    auto msg = audioProcessor.scanConfiguredDirectories (jsonFile);
    rebuildFilteredPlugins();
    updateStatusBanner (msg);
}

void BeatGangstaRackAudioProcessorEditor::rebuildFolderRows()
{
    scanFoldersCache = audioProcessor.getScanFolders();
    toggleFoldersBtn.setButtonText ("Folders (" + juce::String ((int) scanFoldersCache.size()) + ")");
    folderListBox.updateContent();
    folderListBox.repaint();
}

void BeatGangstaRackAudioProcessorEditor::rebuildFilteredPlugins()
{
    auto all = audioProcessor.getDiscoveredPlugins();
    const auto q = gearSearchEditor.getText().trim().toLowerCase();

    int newCount = 0, syncedCount = 0;
    filteredPlugins.clear();

    for (const auto& item : all)
    {
        if (item.inGearRack) ++syncedCount;
        else ++newCount;

        if (currentGearFilter == GearFilter::NotUploaded && item.inGearRack) continue;
        if (currentGearFilter == GearFilter::InGearRack && !item.inGearRack) continue;

        if (q.isNotEmpty())
        {
            if (!item.name.toLowerCase().contains (q) && !item.manufacturer.toLowerCase().contains (q))
                continue;
        }
        filteredPlugins.push_back (item);
    }

    filterAllBtn.setButtonText ("All (" + juce::String ((int) all.size()) + ")");
    filterNewBtn.setButtonText ("Not Uploaded (" + juce::String (newCount) + ")");
    filterSyncedBtn.setButtonText ("In Gear Rack (" + juce::String (syncedCount) + ")");
    syncAllBtn.setButtonText ("Sync All (" + juce::String (newCount) + ")");
    syncAllBtn.setEnabled (newCount > 0 && !isBusySync);

    filterAllBtn.setColour (juce::TextButton::buttonColourId,    currentGearFilter == GearFilter::All ? kGold : kPanelDark);
    filterAllBtn.setColour (juce::TextButton::textColourOffId, currentGearFilter == GearFilter::All ? kBgDark : juce::Colours::lightgrey);
    filterNewBtn.setColour (juce::TextButton::buttonColourId,    currentGearFilter == GearFilter::NotUploaded ? kGold : kPanelDark);
    filterNewBtn.setColour (juce::TextButton::textColourOffId, currentGearFilter == GearFilter::NotUploaded ? kBgDark : juce::Colours::lightgrey);
    filterSyncedBtn.setColour (juce::TextButton::buttonColourId,    currentGearFilter == GearFilter::InGearRack ? kGold : kPanelDark);
    filterSyncedBtn.setColour (juce::TextButton::textColourOffId, currentGearFilter == GearFilter::InGearRack ? kBgDark : juce::Colours::lightgrey);

    gearListBox.updateContent();
    gearListBox.repaint();
}

void BeatGangstaRackAudioProcessorEditor::syncSinglePluginToBeatGangsta (int filteredIndex)
{
    if (filteredIndex < 0 || filteredIndex >= (int) filteredPlugins.size()) return;
    auto sess = audioProcessor.getSessionState();
    if (sess.vstToken.isEmpty())
    {
        updateStatusBanner ("Please sign in with Google first to sync plugins to BeatGangsta.", true);
        return;
    }

    auto item = filteredPlugins[(size_t) filteredIndex];
    filteredPlugins[(size_t) filteredIndex].isSyncing = true;
    gearListBox.repaint();
    updateStatusBanner ("Researching & syncing " + item.name + " (" + item.manufacturer + ")...");

    auto alive = aliveFlag;
    workerPool.addJob ([this, alive, sess, item]()
    {
        juce::Array<juce::var> arr;
        auto* pObj = new juce::DynamicObject();
        pObj->setProperty ("name", item.name);
        pObj->setProperty ("vendor", item.manufacturer);
        pObj->setProperty ("version", item.version);
        pObj->setProperty ("category", item.category);
        pObj->setProperty ("format", item.format);
        pObj->setProperty ("uid", item.uidHex);
        pObj->setProperty ("parameters", item.parametersJson);
        arr.add (juce::var (pObj));

        auto* root = new juce::DynamicObject();
        root->setProperty ("plugins", arr);

        int status = 0;
        juce::String err;
        auto res = performHttpJson ("POST", sess.serverUrl + "/api/vst/research-and-sync",
                                    sess.vstToken, juce::JSON::toString (juce::var (root)), status, err);

        juce::MessageManager::callAsync ([this, alive, item, status, err]()
        {
            if (!*alive) return;
            if (status >= 400)
            {
                rebuildFilteredPlugins();
                updateStatusBanner ("Sync failed for " + item.name + ": " + err, true);
                return;
            }
            juce::StringArray keys;
            keys.add (item.canonicalKey);
            keys.add (item.canonicalName);
            audioProcessor.markPluginsUploadedToGearRack (keys);
            rebuildFilteredPlugins();
            fetchUserGearRackAsync();
            updateStatusBanner ("Researched & synced " + item.name + " to your BeatGangsta Gear Rack!");
        });
    });
}

void BeatGangstaRackAudioProcessorEditor::syncAllUnuploadedPlugins()
{
    auto sess = audioProcessor.getSessionState();
    if (sess.vstToken.isEmpty())
    {
        updateStatusBanner ("Please sign in with Google first before Sync All.", true);
        return;
    }

    std::vector<beatgangsta::DiscoveredVstItem> pending;
    for (const auto& d : audioProcessor.getDiscoveredPlugins())
        if (!d.inGearRack) pending.push_back (d);

    if (pending.empty())
    {
        updateStatusBanner ("All scanned plugins are already synced to your BeatGangsta Gear Rack!");
        return;
    }

    isBusySync = true;
    syncAllBtn.setEnabled (false);
    updateStatusBanner ("Researching & syncing " + juce::String ((int) pending.size()) + " unuploaded plugins...");

    auto alive = aliveFlag;
    workerPool.addJob ([this, alive, sess, pending]()
    {
        int totalSynced = 0;
        const size_t batchSize = 10;

        for (size_t offset = 0; offset < pending.size(); offset += batchSize)
        {
            if (!*alive) return;
            const size_t end = juce::jmin (pending.size(), offset + batchSize);
            juce::Array<juce::var> arr;
            juce::StringArray syncedKeys;

            for (size_t i = offset; i < end; ++i)
            {
                const auto& item = pending[i];
                auto* pObj = new juce::DynamicObject();
                pObj->setProperty ("name", item.name);
                pObj->setProperty ("vendor", item.manufacturer);
                pObj->setProperty ("version", item.version);
                pObj->setProperty ("category", item.category);
                pObj->setProperty ("format", item.format);
                pObj->setProperty ("uid", item.uidHex);
                pObj->setProperty ("parameters", item.parametersJson);
                arr.add (juce::var (pObj));
                syncedKeys.add (item.canonicalKey);
                syncedKeys.add (item.canonicalName);
            }

            auto* root = new juce::DynamicObject();
            root->setProperty ("plugins", arr);

            int status = 0;
            juce::String err;
            performHttpJson ("POST", sess.serverUrl + "/api/vst/research-and-sync",
                             sess.vstToken, juce::JSON::toString (juce::var (root)), status, err);

            if (status < 400)
                totalSynced += (int) (end - offset);

            juce::MessageManager::callAsync ([this, alive, syncedKeys, totalSynced, totalCount = (int) pending.size(), status, err]()
            {
                if (!*alive) return;
                if (status < 400)
                    audioProcessor.markPluginsUploadedToGearRack (syncedKeys);
                rebuildFilteredPlugins();
                updateStatusBanner ("Sync All progress: " + juce::String (totalSynced) + " / " + juce::String (totalCount)
                                    + (err.isNotEmpty() ? (" (" + err + ")") : ""));
            });
        }

        juce::MessageManager::callAsync ([this, alive, totalSynced]()
        {
            if (!*alive) return;
            isBusySync = false;
            fetchUserGearRackAsync();
            updateStatusBanner ("Completed Sync All: researched & synced " + juce::String (totalSynced) + " plugins to BeatGangsta Gear Rack!");
        });
    });
}

// ============================================================================
// Drum Vault (Google Drive Sample Vault + One-Shot Gate + Direct Audio Play)
// ============================================================================
void BeatGangstaRackAudioProcessorEditor::fetchDrumVaultAsync (bool forceDriveRefresh)
{
    auto sess = audioProcessor.getSessionState();
    if (sess.vstToken.isEmpty())
    {
        updateStatusBanner ("Sign in with Google first to connect your Drum Vault.", true);
        return;
    }

    updateStatusBanner (forceDriveRefresh ? "Syncing Google Drive Beatgangsta Sample Vault..." : "Loading Drum Vault...");
    auto alive = aliveFlag;

    workerPool.addJob ([this, alive, sess, forceDriveRefresh]()
    {
        int status = 0;
        juce::String err;
        const auto url = sess.serverUrl + "/api/vst/vault" + (forceDriveRefresh ? "?refresh=1" : "");
        auto res = performHttpJson ("GET", url, sess.vstToken, {}, status, err);

        juce::MessageManager::callAsync ([this, alive, res, status, err, sess]()
        {
            if (!*alive) return;
            if (status >= 400)
            {
                updateStatusBanner (err.isNotEmpty() ? err : "Failed connecting Drum Vault.", true);
                return;
            }

            allVaultSamples.clear();
            vaultCategoryCounts.clear();

            auto arr = res.getProperty ("samples", juce::var());
            if (arr.isArray())
            {
                for (const auto& s : *arr.getArray())
                {
                    beatgangsta::VaultSampleItem item;
                    item.id = s.getProperty ("id", "").toString();
                    item.name = s.getProperty ("name", "").toString();
                    item.category = s.getProperty ("category", "percs").toString().toLowerCase();
                    if (item.category == "hihats") item.category = "closed_hats";
                    item.exactType = s.getProperty ("exactType", "").toString();
                    item.detectedKey = s.getProperty ("detectedKey", "Atonal").toString();
                    item.fundamentalHz = (double) s.getProperty ("fundamentalHz", 0.0);
                    item.punchFrequencyHz = (double) s.getProperty ("punchFrequencyHz", 100.0);
                    item.attackMs = (double) s.getProperty ("attackMs", 5.0);
                    item.decayMs = (double) s.getProperty ("decayMs", 150.0);
                    item.durationSeconds = (double) s.getProperty ("durationSeconds", 0.5);
                    item.driveFileId = s.getProperty ("driveFileId", "").toString();
                    item.ownerEmail = sess.userEmail;
                    if (item.name.isNotEmpty())
                    {
                        allVaultSamples.push_back (item);
                        vaultCategoryCounts[item.category] = vaultCategoryCounts[item.category] + 1;
                    }
                }
            }

            vaultSummaryLabel.setText (juce::String ((int) allVaultSamples.size()) + " One-Shots in Drum Vault",
                                       juce::dontSendNotification);
            rebuildFilteredVaultSamples();
            vaultCategoryBox.updateContent();
            vaultCategoryBox.repaint();
            updateStatusBanner ("Drum Vault connected (" + juce::String ((int) allVaultSamples.size()) + " samples ready to play).");
        });
    });
}

void BeatGangstaRackAudioProcessorEditor::rebuildFilteredVaultSamples()
{
    const auto q = vaultSearchEditor.getText().trim().toLowerCase();
    filteredVaultSamples.clear();
    for (const auto& s : allVaultSamples)
    {
        if (activeVaultCategory != "all" && s.category != activeVaultCategory)
            continue;
        if (q.isNotEmpty())
        {
            const bool match = s.name.toLowerCase().contains (q)
                            || s.detectedKey.toLowerCase().contains (q)
                            || s.exactType.toLowerCase().contains (q);
            if (!match) continue;
        }
        filteredVaultSamples.push_back (s);
    }
    vaultSampleBox.updateContent();
    vaultSampleBox.repaint();
}

void BeatGangstaRackAudioProcessorEditor::uploadSelectedOneShotsAsync()
{
    auto sess = audioProcessor.getSessionState();
    if (sess.vstToken.isEmpty())
    {
        updateStatusBanner ("Please sign in with Google before uploading one-shots to Drive.", true);
        return;
    }

    fileChooser = std::make_unique<juce::FileChooser> (
        "Select Drum One-Shots to Analyze & Upload to Beatgangsta Sample Vault",
        juce::File::getSpecialLocation (juce::File::userDesktopDirectory),
        "*.wav;*.aiff;*.aif;*.flac;*.ogg;*.mp3");

    auto flags = juce::FileBrowserComponent::openMode
               | juce::FileBrowserComponent::canSelectFiles
               | juce::FileBrowserComponent::canSelectMultipleItems;

    fileChooser->launchAsync (flags, [this, sess] (const juce::FileChooser& chooser)
    {
        auto chosen = chooser.getResults();
        if (chosen.isEmpty()) return;

        updateStatusBanner ("Analyzing " + juce::String (chosen.size()) + " file(s) with BeatGangsta One-Shot Loop Guard...");
        auto alive = aliveFlag;

        workerPool.addJob ([this, alive, sess, chosen]()
        {
            int uploaded = 0;
            juce::StringArray rejected;

            for (const auto& f : chosen)
            {
                if (!*alive) return;
                auto analysis = beatgangsta::analyzeAudioFileForVault (f, audioProcessor.getAudioFormatManager());
                if (!analysis.isOneShot)
                {
                    rejected.add (f.getFileName() + ": " + analysis.rejectionReason);
                    continue;
                }

                juce::MemoryBlock mb;
                if (!f.loadFileAsData (mb) || mb.getSize() == 0)
                {
                    rejected.add (f.getFileName() + ": Could not read bytes.");
                    continue;
                }

                auto* acousticObj = new juce::DynamicObject();
                acousticObj->setProperty ("isOneShot", true);
                acousticObj->setProperty ("durationSeconds", analysis.durationSeconds);
                acousticObj->setProperty ("fundamentalHz", analysis.fundamentalHz);
                acousticObj->setProperty ("detectedKey", analysis.detectedKey);
                acousticObj->setProperty ("centsDetune", analysis.centsDetune);
                acousticObj->setProperty ("punchFrequencyHz", analysis.punchFrequencyHz);
                acousticObj->setProperty ("attackMs", analysis.attackMs);
                acousticObj->setProperty ("decayMs", analysis.decayMs);
                acousticObj->setProperty ("peakDb", analysis.peakDb);
                acousticObj->setProperty ("spectralCentroidHz", analysis.spectralCentroidHz);
                acousticObj->setProperty ("brightnessScore", analysis.brightnessScore);
                acousticObj->setProperty ("dynamicsScore", analysis.dynamicsScore);
                acousticObj->setProperty ("spaceScore", analysis.spaceScore);

                auto* body = new juce::DynamicObject();
                body->setProperty ("fileName", f.getFileName());
                body->setProperty ("mimeType", f.getFileExtension().equalsIgnoreCase (".mp3") ? "audio/mpeg" : "audio/wav");
                body->setProperty ("category", analysis.inferredCategory);
                body->setProperty ("audioBase64", juce::Base64::toBase64 (mb.getData(), mb.getSize()));
                body->setProperty ("acoustic", juce::var (acousticObj));

                int status = 0;
                juce::String err;
                performHttpJson ("POST", sess.serverUrl + "/api/vst/vault/upload-oneshot",
                                 sess.vstToken, juce::JSON::toString (juce::var (body)), status, err);
                if (status < 400)
                    ++uploaded;
                else
                    rejected.add (f.getFileName() + ": " + err);
            }

            juce::MessageManager::callAsync ([this, alive, uploaded, rejected]()
            {
                if (!*alive) return;
                if (uploaded > 0) fetchDrumVaultAsync (false);
                juce::String summary = "Uploaded " + juce::String (uploaded) + " one-shot(s) to Google Drive Vault.";
                if (!rejected.isEmpty())
                    summary << " Rejected " << juce::String (rejected.size()) << ": " << rejected[0];
                updateStatusBanner (summary, uploaded == 0 && !rejected.isEmpty());
            });
        });
    });
}

void BeatGangstaRackAudioProcessorEditor::auditionSample (const beatgangsta::VaultSampleItem& sample)
{
    const juce::String sampleKey = sample.driveFileId.isNotEmpty() ? sample.driveFileId : sample.id;
    if (audioProcessor.isSamplePlaying (sampleKey))
    {
        audioProcessor.stopSamplePlayback();
        vaultSampleBox.repaint();
        adminSampleBox.repaint();
        return;
    }

    if (sample.driveFileId.isEmpty())
    {
        updateStatusBanner ("Sample '" + sample.name + "' does not have a Google Drive audio file attached yet.", true);
        return;
    }

    const auto cachedFile = BeatGangstaRackAudioProcessor::getSampleCacheDir()
                                .getChildFile (sample.driveFileId + ".wav");
    if (cachedFile.existsAsFile() && cachedFile.getSize() > 64)
    {
        if (audioProcessor.playAudioFile (cachedFile, sampleKey))
        {
            updateStatusBanner ("Playing: " + sample.name);
            vaultSampleBox.repaint();
            adminSampleBox.repaint();
            return;
        }
    }

    auto sess = audioProcessor.getSessionState();
    updateStatusBanner ("Buffering '" + sample.name + "' from Google Drive...");
    auto alive = aliveFlag;

    workerPool.addJob ([this, alive, sess, sample, sampleKey, cachedFile]()
    {
        juce::String url = sess.serverUrl + "/api/vst/vault/stream/" + juce::URL::addEscapeChars (sample.driveFileId, true);
        if (sample.ownerEmail.isNotEmpty())
            url << "?ownerEmail=" << juce::URL::addEscapeChars (sample.ownerEmail, true);

        juce::MemoryBlock data;
        int status = 0;
        juce::String err;
        const bool ok = performHttpDownload (url, sess.vstToken, data, status, err);

        juce::MessageManager::callAsync ([this, alive, ok, data, cachedFile, sampleKey, sample, err]()
        {
            if (!*alive) return;
            if (!ok)
            {
                updateStatusBanner ("Could not stream '" + sample.name + "': " + err, true);
                return;
            }
            cachedFile.replaceWithData (data.getData(), data.getSize());
            if (!audioProcessor.playAudioFile (cachedFile, sampleKey))
            {
                updateStatusBanner ("Audio decode error playing " + sample.name, true);
                return;
            }
            updateStatusBanner ("Playing: " + sample.name + " (" + sample.detectedKey + ")");
            vaultSampleBox.repaint();
            adminSampleBox.repaint();
        });
    });
}

// ============================================================================
// Admin Users & Sample Vault Inspector
// ============================================================================
void BeatGangstaRackAudioProcessorEditor::fetchAdminUsersAsync()
{
    auto sess = audioProcessor.getSessionState();
    if (!sess.isAdmin || sess.vstToken.isEmpty()) return;

    updateStatusBanner ("Loading BeatGangsta Admin User Directory...");
    auto alive = aliveFlag;

    workerPool.addJob ([this, alive, sess]()
    {
        int status = 0;
        juce::String err;
        auto res = performHttpJson ("GET", sess.serverUrl + "/api/vst/admin/users", sess.vstToken, {}, status, err);

        juce::MessageManager::callAsync ([this, alive, res, status, err]()
        {
            if (!*alive) return;
            if (status >= 400)
            {
                updateStatusBanner ("Admin load failed: " + err, true);
                return;
            }

            allAdminUsers.clear();
            auto usersVar = res.getProperty ("users", juce::var());
            if (usersVar.isArray())
            {
                for (const auto& u : *usersVar.getArray())
                {
                    beatgangsta::AdminUserEntry e;
                    e.uid = u.getProperty ("uid", "").toString();
                    e.email = u.getProperty ("email", "").toString();
                    e.name = u.getProperty ("name", "").toString();
                    e.credits = (int) u.getProperty ("credits", 0);
                    e.role = u.getProperty ("role", "user").toString();
                    e.gearCount = (int) u.getProperty ("gearCount", 0);
                    e.vaultCount = (int) u.getProperty ("vaultCount", 0);
                    e.vaultFolderId = u.getProperty ("vaultFolderId", "").toString();
                    if (e.email.isNotEmpty())
                        allAdminUsers.push_back (e);
                }
            }
            rebuildFilteredAdminUsers();
            updateStatusBanner ("Admin Directory loaded (" + juce::String ((int) allAdminUsers.size()) + " BeatGangsta accounts).");
        });
    });
}

void BeatGangstaRackAudioProcessorEditor::rebuildFilteredAdminUsers()
{
    const auto q = adminSearchEditor.getText().trim().toLowerCase();
    filteredAdminUsers.clear();
    for (const auto& u : allAdminUsers)
    {
        if (q.isNotEmpty())
        {
            if (!u.email.toLowerCase().contains (q) && !u.name.toLowerCase().contains (q))
                continue;
        }
        filteredAdminUsers.push_back (u);
    }
    adminUserBox.updateContent();
    adminUserBox.repaint();
}

void BeatGangstaRackAudioProcessorEditor::fetchAdminUserVaultAsync (const beatgangsta::AdminUserEntry& user, bool forceDriveRefresh)
{
    selectedAdminUser = user;
    adminUserVaultHeaderLabel.setText ("Loading Sample Vault for " + user.email + "...", juce::dontSendNotification);
    auto sess = audioProcessor.getSessionState();
    auto alive = aliveFlag;

    workerPool.addJob ([this, alive, sess, user, forceDriveRefresh]()
    {
        juce::String url = sess.serverUrl + "/api/vst/admin/user-vault?email="
                         + juce::URL::addEscapeChars (user.email, true)
                         + "&uid=" + juce::URL::addEscapeChars (user.uid, true);
        if (forceDriveRefresh) url << "&refresh=1";

        int status = 0;
        juce::String err;
        auto res = performHttpJson ("GET", url, sess.vstToken, {}, status, err);

        juce::MessageManager::callAsync ([this, alive, user, res, status, err]()
        {
            if (!*alive) return;
            if (status >= 400)
            {
                adminUserVaultHeaderLabel.setText ("Failed loading vault for " + user.email + ": " + err, juce::dontSendNotification);
                return;
            }

            selectedAdminUserSamples.clear();
            auto arr = res.getProperty ("samples", juce::var());
            if (arr.isArray())
            {
                for (const auto& s : *arr.getArray())
                {
                    beatgangsta::VaultSampleItem item;
                    item.id = s.getProperty ("id", "").toString();
                    item.name = s.getProperty ("name", "").toString();
                    item.category = s.getProperty ("category", "percs").toString().toLowerCase();
                    if (item.category == "hihats") item.category = "closed_hats";
                    item.exactType = s.getProperty ("exactType", "").toString();
                    item.detectedKey = s.getProperty ("detectedKey", "Atonal").toString();
                    item.fundamentalHz = (double) s.getProperty ("fundamentalHz", 0.0);
                    item.punchFrequencyHz = (double) s.getProperty ("punchFrequencyHz", 100.0);
                    item.attackMs = (double) s.getProperty ("attackMs", 5.0);
                    item.decayMs = (double) s.getProperty ("decayMs", 150.0);
                    item.durationSeconds = (double) s.getProperty ("durationSeconds", 0.5);
                    item.driveFileId = s.getProperty ("driveFileId", "").toString();
                    item.ownerEmail = user.email;
                    if (item.name.isNotEmpty())
                        selectedAdminUserSamples.push_back (item);
                }
            }

            adminUserVaultHeaderLabel.setText (
                user.name + " (" + user.email + ")  |  " + juce::String ((int) selectedAdminUserSamples.size())
                + " Samples  |  " + juce::String (user.gearCount) + " Gear",
                juce::dontSendNotification);
            adminSampleBox.updateContent();
            adminSampleBox.repaint();
        });
    });
}

// ============================================================================
// ListBox Models
// ============================================================================
int BeatGangstaRackAudioProcessorEditor::FolderListModel::getNumRows()
{
    return (int) owner.scanFoldersCache.size();
}

juce::Component* BeatGangstaRackAudioProcessorEditor::FolderListModel::refreshComponentForRow (
    int row, bool, juce::Component* existing)
{
    auto* comp = dynamic_cast<FolderRowComp*> (existing);
    if (comp == nullptr)
    {
        comp = new FolderRowComp (
            [this] (int r, bool en)
            {
                owner.audioProcessor.setScanFolderEnabled (r, en);
                owner.rebuildFolderRows();
            },
            [this] (int r)
            {
                owner.audioProcessor.removeScanFolder (r);
                owner.rebuildFolderRows();
            });
    }
    if (row >= 0 && row < (int) owner.scanFoldersCache.size())
        comp->updateRow (row, owner.scanFoldersCache[(size_t) row]);
    return comp;
}

int BeatGangstaRackAudioProcessorEditor::GearListModel::getNumRows()
{
    return (int) owner.filteredPlugins.size();
}

juce::Component* BeatGangstaRackAudioProcessorEditor::GearListModel::refreshComponentForRow (
    int row, bool, juce::Component* existing)
{
    auto* comp = dynamic_cast<GearRowComp*> (existing);
    if (comp == nullptr)
        comp = new GearRowComp ([this] (int r) { owner.syncSinglePluginToBeatGangsta (r); });
    if (row >= 0 && row < (int) owner.filteredPlugins.size())
        comp->updateRow (row, owner.filteredPlugins[(size_t) row]);
    return comp;
}

int BeatGangstaRackAudioProcessorEditor::VaultCategoryModel::getNumRows()
{
    return (int) (sizeof (kVaultCategories) / sizeof (kVaultCategories[0]));
}

void BeatGangstaRackAudioProcessorEditor::VaultCategoryModel::paintListBoxItem (
    int row, juce::Graphics& g, int w, int h, bool)
{
    if (row < 0 || row >= getNumRows()) return;
    const auto& cat = kVaultCategories[row];
    const bool active = (owner.activeVaultCategory == cat.key);
    const int cnt = (juce::String (cat.key) == "all")
        ? (int) owner.allVaultSamples.size()
        : (owner.vaultCategoryCounts.count (cat.key) ? owner.vaultCategoryCounts.at (cat.key) : 0);

    auto area = juce::Rectangle<float> (2.0f, 1.0f, (float) (w - 4), (float) (h - 2));
    g.setColour (active ? juce::Colour (cat.colourHex).withAlpha (0.25f) : juce::Colours::transparentBlack);
    g.fillRoundedRectangle (area, 5.0f);
    if (active)
    {
        g.setColour (juce::Colour (cat.colourHex));
        g.drawRoundedRectangle (area, 5.0f, 1.0f);
    }

    g.setColour (active ? juce::Colours::white : juce::Colours::lightgrey);
    g.setFont (juce::FontOptions (11.5f, active ? juce::Font::bold : juce::Font::plain));
    g.drawFittedText (cat.label, 8, 2, w - 46, h - 4, juce::Justification::centredLeft, 1);

    g.setColour (juce::Colour (cat.colourHex));
    g.setFont (juce::FontOptions (10.5f, juce::Font::bold));
    g.drawFittedText (juce::String (cnt), w - 38, 2, 30, h - 4, juce::Justification::centredRight, 1);
}

void BeatGangstaRackAudioProcessorEditor::VaultCategoryModel::selectedRowsChanged (int lastRowSelected)
{
    if (lastRowSelected >= 0 && lastRowSelected < getNumRows())
    {
        owner.activeVaultCategory = kVaultCategories[lastRowSelected].key;
        owner.rebuildFilteredVaultSamples();
        owner.vaultCategoryBox.repaint();
    }
}

int BeatGangstaRackAudioProcessorEditor::VaultSampleModel::getNumRows()
{
    return adminPane ? (int) owner.selectedAdminUserSamples.size()
                     : (int) owner.filteredVaultSamples.size();
}

juce::Component* BeatGangstaRackAudioProcessorEditor::VaultSampleModel::refreshComponentForRow (
    int row, bool, juce::Component* existing)
{
    auto* comp = dynamic_cast<SampleRowComp*> (existing);
    if (comp == nullptr)
    {
        comp = new SampleRowComp ([this] (int r)
        {
            const auto& list = adminPane ? owner.selectedAdminUserSamples : owner.filteredVaultSamples;
            if (r >= 0 && r < (int) list.size())
                owner.auditionSample (list[(size_t) r]);
        });
    }
    const auto& list = adminPane ? owner.selectedAdminUserSamples : owner.filteredVaultSamples;
    if (row >= 0 && row < (int) list.size())
    {
        const auto& s = list[(size_t) row];
        const juce::String key = s.driveFileId.isNotEmpty() ? s.driveFileId : s.id;
        comp->updateRow (row, s, owner.audioProcessor.isSamplePlaying (key));
    }
    return comp;
}

int BeatGangstaRackAudioProcessorEditor::AdminUserModel::getNumRows()
{
    return (int) owner.filteredAdminUsers.size();
}

void BeatGangstaRackAudioProcessorEditor::AdminUserModel::paintListBoxItem (
    int row, juce::Graphics& g, int w, int h, bool selected)
{
    if (row < 0 || row >= (int) owner.filteredAdminUsers.size()) return;
    const auto& u = owner.filteredAdminUsers[(size_t) row];
    const bool isSel = selected || (u.email == owner.selectedAdminUser.email && u.email.isNotEmpty());

    auto area = juce::Rectangle<float> (2.0f, 1.0f, (float) (w - 4), (float) (h - 2));
    g.setColour (isSel ? kGold.withAlpha (0.18f) : kCardDark);
    g.fillRoundedRectangle (area, 5.0f);
    if (isSel)
    {
        g.setColour (kGold);
        g.drawRoundedRectangle (area, 5.0f, 1.0f);
    }

    g.setColour (juce::Colours::white);
    g.setFont (juce::FontOptions (12.0f, juce::Font::bold));
    g.drawFittedText (u.email, 8, 4, w - 16, 17, juce::Justification::centredLeft, 1);

    g.setColour (kTextMuted);
    g.setFont (juce::FontOptions (10.5f));
    g.drawFittedText (juce::String (u.vaultCount) + " Samples  |  " + juce::String (u.gearCount)
                          + " Gear  |  " + juce::String (u.credits) + " Cr",
                      8, 22, w - 16, 16, juce::Justification::centredLeft, 1);
}

void BeatGangstaRackAudioProcessorEditor::AdminUserModel::listBoxItemClicked (int row, const juce::MouseEvent&)
{
    if (row >= 0 && row < (int) owner.filteredAdminUsers.size())
    {
        owner.fetchAdminUserVaultAsync (owner.filteredAdminUsers[(size_t) row], true);
        owner.adminUserBox.repaint();
    }
}

// ============================================================================
// Paint & Layout
// ============================================================================
void BeatGangstaRackAudioProcessorEditor::paint (juce::Graphics& g)
{
    g.fillAll (kBgDark);

    // Top Studio Header Bar
    g.setColour (juce::Colour (0xff030e0a));
    g.fillRect (0, 0, getWidth(), 64);
    g.setColour (kBorderDark);
    g.drawLine (0.0f, 64.0f, (float) getWidth(), 64.0f, 1.0f);

    // Embedded Default BeatGangsta Mascot PNG
    if (mascotImage.isValid())
    {
        g.drawImageWithin (mascotImage, 12, 8, 48, 48, juce::RectanglePlacement::centred);
    }

    // Nav Bar backdrop
    g.setColour (kPanelDark.withAlpha (0.65f));
    g.fillRect (0, 64, getWidth(), 36);
    g.setColour (kBorderDark);
    g.drawLine (0.0f, 100.0f, (float) getWidth(), 100.0f, 1.0f);

    // Footer bar
    g.setColour (juce::Colour (0xff030e0a));
    g.fillRect (0, getHeight() - 32, getWidth(), 32);
    g.setColour (kBorderDark);
    g.drawLine (0.0f, (float) (getHeight() - 32), (float) getWidth(), (float) (getHeight() - 32), 1.0f);

    // Tab 3 Hosted Slots Visual Cards
    if (currentTab == ActiveTab::Chains)
    {
        int y = 186;
        const auto slots = audioProcessor.getRackSlots();
        if (slots.empty())
        {
            g.setColour (kTextMuted);
            g.setFont (juce::FontOptions (13.0f));
            g.drawFittedText ("No .bgchain loaded yet. Export any Studio Session MIDI ZIP and load its .bgchain preset bundle here.",
                              24, y + 20, getWidth() - 48, 40, juce::Justification::centred, 2);
        }
        else
        {
            for (const auto& slot : slots)
            {
                g.setColour (kPanelDark);
                g.fillRoundedRectangle (20.0f, (float) y, (float) (getWidth() - 40), 34.0f, 6.0f);
                g.setColour (kBorderDark);
                g.drawRoundedRectangle (20.0f, (float) y, (float) (getWidth() - 40), 34.0f, 6.0f, 1.0f);
                g.setColour (juce::Colours::white);
                g.setFont (juce::FontOptions (12.5f, juce::Font::bold));
                g.drawFittedText (slot.pluginName + "  (" + slot.paramSummary.joinIntoString (", ") + ")",
                                  30, y + 6, getWidth() - 60, 22, juce::Justification::centredLeft, 1);
                y += 40;
            }
        }
    }
}

void BeatGangstaRackAudioProcessorEditor::resized()
{
    const int w = getWidth();
    const int h = getHeight();
    const bool signedIn = audioProcessor.getSessionState().vstToken.isNotEmpty();

    // Header
    brandTitleLabel.setBounds (68, 8, 220, 24);
    userBadgeLabel.setBounds  (68, 34, 340, 20);

    if (signedIn)
    {
        signOutBtn.setBounds (w - 86, 16, 74, 28);
        serverUrlEditor.setBounds (w - 280, 18, 186, 24);
    }
    else
    {
        googleSignInBtn.setBounds (w - 156, 16, 144, 28);
        pasteTokenBtn.setBounds   (w - 224, 16, 60, 28);
        serverUrlEditor.setBounds (w - 400, 18, 168, 24);
    }

    // Navigation Tabs
    int tx = 14;
    tabGearBtn.setBounds   (tx, 69, 134, 26); tx += 140;
    tabVaultBtn.setBounds  (tx, 69, 114, 26); tx += 120;
    tabChainsBtn.setBounds (tx, 69, 114, 26); tx += 120;
    if (tabAdminBtn.isVisible())
        tabAdminBtn.setBounds (tx, 69, 120, 26);

    // Content Bounds
    auto content = juce::Rectangle<int> (14, 108, w - 28, h - 146);

    // Tab 1: Gear Rack & Scanner
    if (currentTab == ActiveTab::GearRack)
    {
        auto topBar = content.removeFromTop (30);
        scanFoldersBtn.setBounds (topBar.removeFromLeft (142));
        topBar.removeFromLeft (6);
        addFolderBtn.setBounds (topBar.removeFromLeft (106));
        topBar.removeFromLeft (6);
        toggleFoldersBtn.setBounds (topBar.removeFromLeft (104));
        syncAllBtn.setBounds (topBar.removeFromRight (146));

        content.removeFromTop (6);
        if (folderDrawerOpen)
        {
            auto drawer = content.removeFromTop (110);
            auto drawerHead = drawer.removeFromTop (24);
            resetFoldersBtn.setBounds (drawerHead.removeFromRight (116));
            drawer.removeFromTop (4);
            folderListBox.setBounds (drawer);
            content.removeFromTop (6);
        }

        auto filterRow = content.removeFromTop (28);
        filterAllBtn.setBounds (filterRow.removeFromLeft (88));
        filterRow.removeFromLeft (4);
        filterNewBtn.setBounds (filterRow.removeFromLeft (124));
        filterRow.removeFromLeft (4);
        filterSyncedBtn.setBounds (filterRow.removeFromLeft (118));
        filterRow.removeFromLeft (8);
        gearSearchEditor.setBounds (filterRow);

        content.removeFromTop (6);
        gearListBox.setBounds (content);
    }
    // Tab 2: Drum Vault
    else if (currentTab == ActiveTab::DrumVault)
    {
        auto topBar = content.removeFromTop (30);
        refreshVaultBtn.setBounds (topBar.removeFromLeft (178));
        topBar.removeFromLeft (8);
        uploadOneShotsBtn.setBounds (topBar.removeFromLeft (162));
        topBar.removeFromLeft (10);
        vaultSummaryLabel.setBounds (topBar);

        content.removeFromTop (6);
        vaultSearchEditor.setBounds (content.removeFromTop (26));
        content.removeFromTop (6);

        vaultCategoryBox.setBounds (content.removeFromLeft (156));
        content.removeFromLeft (8);
        vaultSampleBox.setBounds (content);
    }
    // Tab 3: Chains
    else if (currentTab == ActiveTab::Chains)
    {
        loadChainBtn.setBounds (content.removeFromTop (34).removeFromLeft (240));
        content.removeFromTop (8);
        chainTitleLabel.setBounds (content.removeFromTop (24));
    }
    // Tab 4: Admin Users & Sample Inspector
    else if (currentTab == ActiveTab::Admin)
    {
        auto topBar = content.removeFromTop (28);
        adminSearchEditor.setBounds (topBar.removeFromLeft (230));
        topBar.removeFromLeft (6);
        refreshAdminBtn.setBounds (topBar.removeFromLeft (124));
        topBar.removeFromLeft (10);
        adminUserVaultHeaderLabel.setBounds (topBar);

        content.removeFromTop (6);
        adminUserBox.setBounds (content.removeFromLeft (280));
        content.removeFromLeft (8);
        adminSampleBox.setBounds (content);
    }

    statusLabel.setBounds (14, h - 28, w - 28, 22);
}
