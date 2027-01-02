#include "PluginProcessor.h"
#include "PluginEditor.h"
#include "BinaryData.h"
#include <cstring>

namespace
{
struct VaultCategoryDef
{
    const char* key;
    const char* label;
    juce::uint32 colourHex;
};

static const VaultCategoryDef kVaultCategories[] = {
    { "all",         "All One-Shots", 0xff0ea5e9 },
    { "kicks",       "Kicks",         0xffef4444 },
    { "808s",        "808s & Sub",    0xfff97316 },
    { "snares",      "Snares",        0xffeab308 },
    { "claps",       "Claps & Snaps", 0xffec4899 },
    { "closed_hats", "Closed Hats",   0xff10b981 },
    { "open_hats",   "Open Hats",     0xff34d399 },
    { "cymbals",     "Cymbals",       0xff06b6d4 },
    { "percs",       "Percs",         0xff8b5cf6 },
    { "toms",        "Toms",          0xfff97316 },
    { "vox",         "Vox Chops",     0xffa855f7 },
    { "fx",          "FX & Impacts",  0xff6366f1 }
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
                          juce::String& outAudioExt,
                          int& outStatus,
                          juce::String& outError)
{
    outStatus = 0;
    outAudioExt = "wav";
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

    if (auto* webStream = dynamic_cast<juce::WebInputStream*> (stream.get()))
    {
        const auto respHeaders = webStream->getResponseHeaders();
        auto hdrExt = respHeaders.getValue ("X-BG-Audio-Ext", "").trim().toLowerCase();
        if (hdrExt.isEmpty())
            hdrExt = respHeaders.getValue ("x-bg-audio-ext", "").trim().toLowerCase();
        if (hdrExt.isNotEmpty())
            outAudioExt = hdrExt.trimCharactersAtStart (".");
        else
        {
            const auto ct = respHeaders.getValue ("Content-Type", "").toLowerCase();
            if (ct.contains ("mpeg") || ct.contains ("mp3")) outAudioExt = "mp3";
            else if (ct.contains ("flac")) outAudioExt = "flac";
            else if (ct.contains ("aiff")) outAudioExt = "aiff";
            else if (ct.contains ("ogg"))  outAudioExt = "ogg";
            else if (ct.contains ("mp4") || ct.contains ("m4a")) outAudioExt = "m4a";
        }
    }

    stream->readIntoMemoryBlock (dest);
    return dest.getSize() > 0;
}

juce::File findExistingCachedSampleFile (const juce::String& fileId)
{
    const auto dir = BeatGangstaRackAudioProcessor::getSampleCacheDir();
    const char* exts[] = { ".wav", ".mp3", ".flac", ".aiff", ".ogg", ".m4a" };
    for (const auto* ext : exts)
    {
        auto candidate = dir.getChildFile (fileId + ext);
        if (candidate.existsAsFile() && candidate.getSize() > 64)
            return candidate;
    }
    return {};
}

class FolderRowComp : public juce::Component
{
public:
    FolderRowComp (std::function<const beatgangsta::VstThemePalette&()> palFn,
                   std::function<void (int, bool)> onToggle,
                   std::function<void (int)> onRemove)
        : getPalette (std::move (palFn)), toggleCb (std::move (onToggle)), removeCb (std::move (onRemove))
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

        pathLabel.setFont (juce::FontOptions (11.5f));
        pathLabel.setMinimumHorizontalScale (0.7f);

        removeBtn.onClick = [this]()
        {
            if (rowIdx >= 0 && removeCb)
                removeCb (rowIdx);
        };
    }

    void updateRow (int row, const beatgangsta::ScanFolderItem& item)
    {
        rowIdx = row;
        const auto& pal = getPalette();
        enabledBtn.setToggleState (item.enabled, juce::dontSendNotification);
        pathLabel.setColour (juce::Label::textColourId, pal.heading);
        pathLabel.setText (item.path + (item.isDefault ? "  (OS Default)" : "  (Custom)"), juce::dontSendNotification);
        pathLabel.setAlpha (item.enabled ? 1.0f : 0.45f);
        removeBtn.setColour (juce::TextButton::buttonColourId, pal.badgeErrorBg);
        removeBtn.setColour (juce::TextButton::textColourOffId, pal.badgeErrorFg);
        repaint();
    }

    void paint (juce::Graphics& g) override
    {
        const auto& pal = getPalette();
        auto b = getLocalBounds().reduced (2, 1).toFloat();
        g.setColour (pal.innerCard);
        g.fillRoundedRectangle (b, 6.0f);
        g.setColour (pal.border.withAlpha (0.65f));
        g.drawRoundedRectangle (b, 6.0f, 1.0f);
    }

    void resized() override
    {
        auto b = getLocalBounds().reduced (6, 2);
        enabledBtn.setBounds (b.removeFromLeft (24));
        removeBtn.setBounds (b.removeFromRight (64));
        b.removeFromRight (4);
        pathLabel.setBounds (b);
    }

private:
    int rowIdx = -1;
    std::function<const beatgangsta::VstThemePalette&()> getPalette;
    juce::ToggleButton enabledBtn;
    juce::Label pathLabel;
    juce::TextButton removeBtn { "Remove" };
    std::function<void (int, bool)> toggleCb;
    std::function<void (int)> removeCb;
};

class GearRowComp : public juce::Component
{
public:
    GearRowComp (std::function<const beatgangsta::VstThemePalette&()> palFn,
                 std::function<void (int)> onSyncSingle,
                 std::function<void (int)> onOpenPreset)
        : getPalette (std::move (palFn)), syncCb (std::move (onSyncSingle)), presetCb (std::move (onOpenPreset))
    {
        addAndMakeVisible (presetBtn);
        presetBtn.onClick = [this]()
        {
            if (rowIdx >= 0 && presetCb)
                presetCb (rowIdx);
        };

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
        const auto& pal = getPalette();

        presetBtn.setColour (juce::TextButton::buttonColourId, pal.secondaryBtnBg);
        presetBtn.setColour (juce::TextButton::textColourOffId, pal.secondaryBtnFg);

        syncBtn.setVisible (!item.inGearRack);
        syncBtn.setEnabled (!item.isSyncing);
        syncBtn.setButtonText (item.isSyncing ? "Syncing..." : "Sync");
        syncBtn.setPalette (pal.primaryBtnBg, pal.primaryBtnFg);
        resized();
        repaint();
    }

    void paint (juce::Graphics& g) override
    {
        const auto& pal = getPalette();
        auto area = getLocalBounds().reduced (2, 2).toFloat();
        g.setColour (plugin.inGearRack ? pal.shellCard : pal.elevatedCard);
        g.fillRoundedRectangle (area, 8.0f);
        g.setColour (plugin.inGearRack ? pal.border.withAlpha (0.7f) : pal.accent.withAlpha (0.65f));
        g.drawRoundedRectangle (area, 8.0f, 1.0f);

        auto textArea = getLocalBounds().reduced (10, 4);
        const int rightReserve = plugin.inGearRack ? 226 : 306;
        auto mainArea = textArea.withTrimmedRight (rightReserve);

        g.setColour (pal.heading);
        g.setFont (juce::FontOptions (13.0f, juce::Font::bold));
        g.drawFittedText (plugin.name, mainArea.removeFromTop (18), juce::Justification::centredLeft, 1);

        g.setColour (pal.muted);
        g.setFont (juce::FontOptions (11.0f));
        juce::String sub = plugin.manufacturer + "  |  " + plugin.format + "  |  " + juce::String (plugin.parameterCount) + " params";
        if (plugin.schemaLearned)
            sub << "  |  " << plugin.presetExt << " Ready";
        g.drawFittedText (sub, mainArea, juce::Justification::centredLeft, 1);

        // Status Pill Badge (strictly non-overlapping with Preset & Sync buttons)
        const int badgeX = getWidth() - (plugin.inGearRack ? 210 : 290);
        auto badgeArea = juce::Rectangle<float> ((float) badgeX, ((float) getHeight() - 22.0f) * 0.5f, 112.0f, 22.0f);
        g.setColour (plugin.inGearRack ? pal.badgeSuccessBg : pal.badgeWarnBg);
        g.fillRoundedRectangle (badgeArea, 6.0f);
        g.setColour (plugin.inGearRack ? pal.badgeSuccessFg : pal.badgeWarnFg);
        g.setFont (juce::FontOptions (10.0f, juce::Font::bold));
        g.drawFittedText (plugin.inGearRack ? "IN GEAR RACK" : "NOT UPLOADED",
                          badgeArea.toNearestInt(), juce::Justification::centred, 1);
    }

    void resized() override
    {
        if (plugin.inGearRack)
        {
            syncBtn.setVisible (false);
            presetBtn.setBounds (getWidth() - 86, (getHeight() - 26) / 2, 76, 26);
        }
        else
        {
            syncBtn.setVisible (true);
            syncBtn.setBounds (getWidth() - 82, (getHeight() - 26) / 2, 72, 26);
            presetBtn.setBounds (getWidth() - 166, (getHeight() - 26) / 2, 76, 26);
        }
    }

private:
    int rowIdx = -1;
    beatgangsta::DiscoveredVstItem plugin;
    std::function<const beatgangsta::VstThemePalette&()> getPalette;
    juce::TextButton presetBtn { "Preset" };
    BgIconButton syncBtn { "Sync", BgIconButton::IconKind::UpArrow, juce::Colour (0xff0ea5e9), juce::Colours::white };
    std::function<void (int)> syncCb;
    std::function<void (int)> presetCb;
};

class HostedParamRowComp : public juce::Component
{
public:
    HostedParamRowComp (std::function<const beatgangsta::VstThemePalette&()> palFn,
                        std::function<void (int, float)> onChange)
        : getPalette (std::move (palFn)), changeCb (std::move (onChange))
    {
        addAndMakeVisible (nameLabel);
        addAndMakeVisible (slider);
        addAndMakeVisible (valLabel);

        nameLabel.setFont (juce::FontOptions (12.0f, juce::Font::bold));
        valLabel.setFont (juce::FontOptions (11.0f));
        valLabel.setJustificationType (juce::Justification::centredRight);

        slider.setSliderStyle (juce::Slider::LinearHorizontal);
        slider.setTextBoxStyle (juce::Slider::NoTextBox, false, 0, 0);
        slider.setRange (0.0, 1.0, 0.001);
        slider.onValueChange = [this]()
        {
            if (!updating && paramIndex >= 0 && changeCb)
                changeCb (paramIndex, (float) slider.getValue());
        };
    }

    void updateRow (const beatgangsta::HostedParamSnapshot& snap)
    {
        updating = true;
        paramIndex = snap.index;
        const auto& pal = getPalette();

        nameLabel.setColour (juce::Label::textColourId, pal.heading);
        nameLabel.setText (juce::String (snap.index + 1) + ". " + snap.name, juce::dontSendNotification);
        slider.setValue (snap.value, juce::dontSendNotification);

        valLabel.setColour (juce::Label::textColourId, pal.subtext);
        valLabel.setText (snap.label.isNotEmpty() ? snap.label : juce::String (snap.value, 2),
                          juce::dontSendNotification);
        updating = false;
        repaint();
    }

    void paint (juce::Graphics& g) override
    {
        const auto& pal = getPalette();
        auto b = getLocalBounds().reduced (2, 2).toFloat();
        g.setColour (pal.shellCard);
        g.fillRoundedRectangle (b, 6.0f);
        g.setColour (pal.border.withAlpha (0.55f));
        g.drawRoundedRectangle (b, 6.0f, 1.0f);
    }

    void resized() override
    {
        auto b = getLocalBounds().reduced (10, 4);
        nameLabel.setBounds (b.removeFromLeft (200));
        valLabel.setBounds (b.removeFromRight (84));
        slider.setBounds (b.reduced (6, 2));
    }

private:
    bool updating = false;
    int paramIndex = -1;
    std::function<const beatgangsta::VstThemePalette&()> getPalette;
    std::function<void (int, float)> changeCb;
    juce::Label nameLabel;
    juce::Slider slider;
    juce::Label valLabel;
};

class SampleRowComp : public juce::Component
{
public:
    SampleRowComp (std::function<const beatgangsta::VstThemePalette&()> palFn,
                   std::function<void (int)> onPlayClick)
        : getPalette (std::move (palFn)), playCb (std::move (onPlayClick))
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
        const auto& pal = getPalette();
        playBtn.setIconKind (playingNow ? BgIconButton::IconKind::Stop : BgIconButton::IconKind::Play);
        playBtn.setPalette (playingNow ? pal.badgeErrorFg : pal.primaryBtnBg,
                            playingNow ? pal.badgeErrorBg : pal.primaryBtnFg);
        playBtn.setButtonText (playingNow ? "Stop" : "Play");
        repaint();
    }

    void paint (juce::Graphics& g) override
    {
        const auto& pal = getPalette();
        auto area = getLocalBounds().reduced (2, 2).toFloat();
        g.setColour (isPlaying ? pal.accent.withAlpha (0.14f) : pal.shellCard);
        g.fillRoundedRectangle (area, 8.0f);
        g.setColour (isPlaying ? pal.accent : pal.border.withAlpha (0.75f));
        g.drawRoundedRectangle (area, 8.0f, isPlaying ? 1.5f : 1.0f);

        auto textArea = getLocalBounds().reduced (10, 4);
        textArea.removeFromLeft (72);
        auto badgeZone = textArea.removeFromRight (210);

        g.setColour (pal.heading);
        g.setFont (juce::FontOptions (12.8f, juce::Font::bold));
        g.drawFittedText (sample.name, textArea.removeFromTop (18), juce::Justification::centredLeft, 1);

        g.setColour (pal.muted);
        g.setFont (juce::FontOptions (10.5f));
        auto sub = sample.exactType.isNotEmpty() ? sample.exactType : (sample.category.toUpperCase() + " One-Shot");
        g.drawFittedText (sub, textArea, juce::Justification::centredLeft, 1);

        // Source Badge (DRIVE AUDIO vs SYNTH PREVIEW) + Key Pill
        auto topPills = badgeZone.removeFromTop (18);
        const bool hasDrive = sample.driveFileId.isNotEmpty();

        auto srcPill = topPills.removeFromRight (94).reduced (1, 1);
        g.setColour (hasDrive ? pal.badgeSuccessBg : pal.badgeWarnBg);
        g.fillRoundedRectangle (srcPill.toFloat(), 5.0f);
        g.setColour (hasDrive ? pal.badgeSuccessFg : pal.badgeWarnFg);
        g.setFont (juce::FontOptions (9.5f, juce::Font::bold));
        g.drawFittedText (hasDrive ? "DRIVE AUDIO" : "SYNTH PREVIEW", srcPill, juce::Justification::centred, 1);

        auto catPill = topPills.reduced (2, 1);
        g.setColour (pal.secondaryBtnBg);
        g.fillRoundedRectangle (catPill.toFloat(), 5.0f);
        g.setColour (pal.secondaryBtnFg);
        g.setFont (juce::FontOptions (9.8f, juce::Font::bold));
        g.drawFittedText (sample.category.toUpperCase() + " | " + sample.detectedKey, catPill, juce::Justification::centred, 1);

        g.setColour (pal.muted);
        g.setFont (juce::FontOptions (10.0f));
        juce::String metrics = juce::String (juce::roundToInt (sample.punchFrequencyHz > 0 ? sample.punchFrequencyHz : sample.fundamentalHz))
                             + "Hz  |  " + juce::String (juce::roundToInt (sample.decayMs)) + "ms";
        g.drawFittedText (metrics, badgeZone, juce::Justification::centredRight, 1);
    }

    void resized() override
    {
        playBtn.setBounds (8, (getHeight() - 26) / 2, 64, 26);
    }

private:
    int rowIdx = -1;
    beatgangsta::VaultSampleItem sample;
    bool isPlaying = false;
    std::function<const beatgangsta::VstThemePalette&()> getPalette;
    BgIconButton playBtn { "Play", BgIconButton::IconKind::Play, juce::Colour (0xff0ea5e9), juce::Colours::white };
    std::function<void (int)> playCb;
};

} // namespace

// ============================================================================
// BgWebLookAndFeel (Web App Theme & Pill Styling Clone)
// ============================================================================
BgWebLookAndFeel::BgWebLookAndFeel()
{
    setPalette (beatgangsta::getVstThemePalette (beatgangsta::VstTheme::Coldest));
}

void BgWebLookAndFeel::setPalette (const beatgangsta::VstThemePalette& next)
{
    palette = next;
    setColour (juce::ResizableWindow::backgroundColourId, palette.canvasBg);
    setColour (juce::PopupMenu::backgroundColourId, palette.shellCard);
    setColour (juce::PopupMenu::textColourId, palette.heading);
    setColour (juce::PopupMenu::highlightedBackgroundColourId, palette.accent.withAlpha (0.22f));
    setColour (juce::PopupMenu::highlightedTextColourId, palette.heading);
    setColour (juce::ComboBox::backgroundColourId, palette.inputBg);
    setColour (juce::ComboBox::textColourId, palette.inputFg);
    setColour (juce::ComboBox::outlineColourId, palette.border);
    setColour (juce::ComboBox::arrowColourId, palette.accent);
    setColour (juce::ScrollBar::thumbColourId, palette.border);
}

void BgWebLookAndFeel::drawButtonBackground (juce::Graphics& g,
                                             juce::Button& button,
                                             const juce::Colour& backgroundColour,
                                             bool highlighted,
                                             bool down)
{
    auto bounds = button.getLocalBounds().toFloat().reduced (0.5f);
    auto base = backgroundColour;
    if (!button.isEnabled()) base = base.withAlpha (0.45f);
    else if (down)           base = base.darker (0.14f);
    else if (highlighted)    base = base.brighter (0.08f);

    g.setColour (base);
    g.fillRoundedRectangle (bounds, 8.0f);
    g.setColour (palette.border.withAlpha (0.7f));
    g.drawRoundedRectangle (bounds, 8.0f, 1.0f);
}

void BgWebLookAndFeel::fillTextEditorBackground (juce::Graphics& g, int width, int height, juce::TextEditor& ed)
{
    g.setColour (ed.findColour (juce::TextEditor::backgroundColourId));
    g.fillRoundedRectangle (0.5f, 0.5f, (float) width - 1.0f, (float) height - 1.0f, 8.0f);
}

void BgWebLookAndFeel::drawTextEditorOutline (juce::Graphics& g, int width, int height, juce::TextEditor& ed)
{
    const auto col = ed.hasKeyboardFocus (true)
        ? palette.accent
        : ed.findColour (juce::TextEditor::outlineColourId);
    g.setColour (col);
    g.drawRoundedRectangle (0.5f, 0.5f, (float) width - 1.0f, (float) height - 1.0f, 8.0f, ed.hasKeyboardFocus (true) ? 1.5f : 1.0f);
}

void BgWebLookAndFeel::drawComboBox (juce::Graphics& g, int width, int height, bool,
                                     int, int, int, int, juce::ComboBox& box)
{
    auto area = juce::Rectangle<float> (0.5f, 0.5f, (float) width - 1.0f, (float) height - 1.0f);
    g.setColour (palette.inputBg);
    g.fillRoundedRectangle (area, 8.0f);
    g.setColour (box.hasKeyboardFocus (true) ? palette.accent : palette.border);
    g.drawRoundedRectangle (area, 8.0f, 1.0f);

    juce::Path arrow;
    const float cx = (float) width - 14.0f;
    const float cy = (float) height * 0.5f;
    arrow.startNewSubPath (cx - 4.0f, cy - 2.0f);
    arrow.lineTo (cx, cy + 3.0f);
    arrow.lineTo (cx + 4.0f, cy - 2.0f);
    g.setColour (palette.accent);
    g.strokePath (arrow, juce::PathStrokeType (1.8f, juce::PathStrokeType::curved, juce::PathStrokeType::rounded));
}

void BgWebLookAndFeel::drawLinearSlider (juce::Graphics& g, int x, int y, int width, int height,
                                         float sliderPos, float, float,
                                         juce::Slider::SliderStyle, juce::Slider&)
{
    const float cy = (float) y + (float) height * 0.5f;
    const float trackX = (float) x + 4.0f;
    const float trackW = juce::jmax (10.0f, (float) width - 8.0f);

    g.setColour (palette.barBg);
    g.fillRoundedRectangle (trackX, cy - 3.0f, trackW, 6.0f, 3.0f);

    const float fillW = juce::jlimit (0.0f, trackW, sliderPos - trackX);
    if (fillW > 0.0f)
    {
        juce::ColourGradient grad (palette.barFillStart, trackX, cy, palette.barFillEnd, trackX + trackW, cy, false);
        g.setGradientFill (grad);
        g.fillRoundedRectangle (trackX, cy - 3.0f, fillW, 6.0f, 3.0f);
    }

    const float thumbX = juce::jlimit (trackX, trackX + trackW, sliderPos);
    g.setColour (palette.accent);
    g.fillEllipse (thumbX - 6.0f, cy - 6.0f, 12.0f, 12.0f);
    g.setColour (palette.heading);
    g.drawEllipse (thumbX - 6.0f, cy - 6.0f, 12.0f, 12.0f, 1.0f);
}

void BgWebLookAndFeel::drawScrollbar (juce::Graphics& g, juce::ScrollBar&,
                                      int x, int y, int width, int height,
                                      bool isVertical, int thumbStart, int thumbSize,
                                      bool mouseOver, bool)
{
    if (thumbSize <= 0) return;
    g.setColour (palette.border.withAlpha (mouseOver ? 0.95f : 0.65f));
    if (isVertical)
        g.fillRoundedRectangle ((float) x + 3.0f, (float) thumbStart, (float) juce::jmax (4, width - 6), (float) thumbSize, 4.0f);
    else
        g.fillRoundedRectangle ((float) thumbStart, (float) y + 3.0f, (float) thumbSize, (float) juce::jmax (4, height - 6), 4.0f);
}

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
    auto fill = down ? bgColour.darker (0.18f) : (highlighted ? bgColour.brighter (0.08f) : bgColour);
    if (!isEnabled()) fill = fill.withAlpha (0.45f);

    g.setColour (fill);
    g.fillRoundedRectangle (b, 8.0f);

    g.setColour (fgColour);
    auto iconBox = b.removeFromLeft (22.0f).reduced (5.0f);

    if (iconKind == IconKind::Refresh)
    {
        juce::Path p;
        p.addCentredArc (iconBox.getCentreX(), iconBox.getCentreY(),
                         iconBox.getWidth() * 0.42f, iconBox.getHeight() * 0.42f,
                         0.0f, 0.4f, 5.3f, true);
        g.strokePath (p, juce::PathStrokeType (1.8f, juce::PathStrokeType::curved, juce::PathStrokeType::rounded));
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
// HostedPluginWindow (Native PC VST GUI Host Window)
// ============================================================================
HostedPluginWindow::HostedPluginWindow (const juce::String& title,
                                        juce::Colour bgColour,
                                        std::function<void()> onCloseCb)
    : juce::DocumentWindow (title, bgColour, juce::DocumentWindow::allButtons),
      onClose (std::move (onCloseCb))
{
    setUsingNativeTitleBar (true);
    setResizable (true, true);
}

HostedPluginWindow::~HostedPluginWindow()
{
    clearContentComponent();
}

void HostedPluginWindow::closeButtonPressed()
{
    if (onClose)
        onClose();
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
            if (cb) cb ("[BG-AUTH-201] Could not bind localhost OAuth port (49152-49178). Use the 'Token' button to paste your BeatGangsta VST token.");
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
                        ? "<html><body style='background:#eef7ff;color:#0c4a6e;font-family:sans-serif;text-align:center;padding:48px;'>"
                          "<h1 style='color:#0ea5e9;'>BeatGangsta Connected</h1>"
                          "<p>Signed in as <b>" + email + "</b>. You can return to your DAW now.</p></body></html>"
                        : "<html><body style='background:#eef7ff;color:#b91c1c;font-family:sans-serif;text-align:center;padding:48px;'>"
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
    setLookAndFeel (&bgLookAndFeel);
    setSize (940, 680);
    setResizable (true, true);
    setResizeLimits (800, 560, 1480, 1000);

    mascotImage = juce::ImageCache::getFromMemory (BinaryData::beatgangsta_mascot_png,
                                                   BinaryData::beatgangsta_mascot_pngSize);

    auto sess = audioProcessor.getSessionState();

    // Header
    addAndMakeVisible (userBadgeLabel);
    userBadgeLabel.setFont (juce::FontOptions (11.0f, juce::Font::bold));

    addAndMakeVisible (themeSelectorBox);
    themeSelectorBox.addItem ("Coldest", 1);
    themeSelectorBox.addItem ("Crazy Bird", 2);
    themeSelectorBox.addItem ("Hustle Time", 3);
    themeSelectorBox.addItem ("Chef Mode", 4);
    themeSelectorBox.onChange = [this]()
    {
        const int id = themeSelectorBox.getSelectedId();
        beatgangsta::VstTheme next = beatgangsta::VstTheme::Coldest;
        if (id == 2) next = beatgangsta::VstTheme::CrazyBird;
        else if (id == 3) next = beatgangsta::VstTheme::HustleTime;
        else if (id == 4) next = beatgangsta::VstTheme::ChefMode;
        applyTheme (next, true);
    };

    addAndMakeVisible (serverUrlEditor);
    serverUrlEditor.setText (sess.serverUrl, false);
    serverUrlEditor.onReturnKey = [this]()
    {
        auto s = audioProcessor.getSessionState();
        s.serverUrl = serverUrlEditor.getText().trim();
        audioProcessor.setSessionState (s);
        updateStatusBanner ("Server URL set to " + s.serverUrl);
    };

    addAndMakeVisible (googleSignInBtn);
    googleSignInBtn.onClick = [this]() { startGoogleLoopbackLogin(); };

    addAndMakeVisible (pasteTokenBtn);
    pasteTokenBtn.onClick = [this]() { promptPasteTokenLogin(); };

    addAndMakeVisible (signOutBtn);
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
        updateStatusBanner ("Signed out of BeatGangsta.");
    };

    // Nav Tabs
    auto setupNavBtn = [this] (juce::TextButton& btn, ActiveTab t)
    {
        addAndMakeVisible (btn);
        btn.onClick = [this, t]() { switchTab (t); };
    };
    setupNavBtn (tabGearBtn, ActiveTab::GearRack);
    setupNavBtn (tabPresetBtn, ActiveTab::PresetCreator);
    setupNavBtn (tabVaultBtn, ActiveTab::DrumVault);
    setupNavBtn (tabChainsBtn, ActiveTab::Chains);
    setupNavBtn (tabAdminBtn, ActiveTab::Admin);

    // Tab 1: Gear Rack & Two-Pass Scanner
    addAndMakeVisible (scanFoldersBtn);
    scanFoldersBtn.onClick = [this]() { scanLocalFoldersNow(); };

    addChildComponent (skipPluginBtn);
    skipPluginBtn.onClick = [this]() { audioProcessor.skipCurrentScanPlugin(); };

    addAndMakeVisible (addFolderBtn);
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
    toggleFoldersBtn.onClick = [this]()
    {
        folderDrawerOpen = !folderDrawerOpen;
        resized();
    };

    addAndMakeVisible (resetFoldersBtn);
    resetFoldersBtn.onClick = [this]()
    {
        audioProcessor.resetDefaultScanFolders();
        rebuildFolderRows();
        updateStatusBanner ("Reset VST scan directories to OS defaults.");
    };

    addAndMakeVisible (gearSearchEditor);
    gearSearchEditor.onTextChange = [this]() { rebuildFilteredPlugins(); };

    addAndMakeVisible (filterAllBtn);
    addAndMakeVisible (filterNewBtn);
    addAndMakeVisible (filterSyncedBtn);
    filterAllBtn.onClick    = [this]() { currentGearFilter = GearFilter::All; rebuildFilteredPlugins(); };
    filterNewBtn.onClick    = [this]() { currentGearFilter = GearFilter::NotUploaded; rebuildFilteredPlugins(); };
    filterSyncedBtn.onClick = [this]() { currentGearFilter = GearFilter::InGearRack; rebuildFilteredPlugins(); };

    addAndMakeVisible (learnAllDriveBtn);
    learnAllDriveBtn.onClick = [this]() { learnAndSyncAllToDrive(); };

    addAndMakeVisible (syncAllBtn);
    syncAllBtn.onClick = [this]() { syncAllUnuploadedPlugins(); };

    addAndMakeVisible (folderListBox);
    folderListBox.setRowHeight (28);

    addAndMakeVisible (gearListBox);
    gearListBox.setRowHeight (46);

    // Tab 2: Preset Creator
    addAndMakeVisible (presetPluginSelector);
    addAndMakeVisible (loadPresetPluginBtn);
    loadPresetPluginBtn.onClick = [this]()
    {
        const int idx = presetPluginSelector.getSelectedItemIndex();
        if (idx >= 0 && idx < (int) presetPickerPlugins.size())
            loadSelectedPluginForPresetCreator (presetPickerPlugins[(size_t) idx]);
    };

    addAndMakeVisible (openNativeGuiBtn);
    openNativeGuiBtn.onClick = [this]() { openNativePluginGuiWindow(); };

    addAndMakeVisible (refreshParamsBtn);
    refreshParamsBtn.onClick = [this]() { refreshHostedParamsUi(); };

    addAndMakeVisible (presetNameEditor);
    presetNameEditor.setText ("BeatGangsta_Custom_Preset", false);

    addAndMakeVisible (captureAndSyncBtn);
    captureAndSyncBtn.onClick = [this]() { captureAndSyncPresetAsync(); };

    addAndMakeVisible (presetHostSummaryLabel);
    presetHostSummaryLabel.setFont (juce::FontOptions (11.5f, juce::Font::bold));
    presetHostSummaryLabel.setText ("Select a scanned PC VST3 plugin above and click Load VST to open its live knobs or native GUI.",
                                    juce::dontSendNotification);

    addAndMakeVisible (paramSearchEditor);
    paramSearchEditor.onTextChange = [this]() { refreshHostedParamsUi(); };

    addAndMakeVisible (hostedParamBox);
    hostedParamBox.setRowHeight (34);

    addAndMakeVisible (capturedPresetBox);
    capturedPresetBox.setRowHeight (42);

    // Tab 3: Drum Vault
    addAndMakeVisible (refreshVaultBtn);
    refreshVaultBtn.onClick = [this]() { fetchDrumVaultAsync (true); };

    addAndMakeVisible (uploadOneShotsBtn);
    uploadOneShotsBtn.onClick = [this]() { uploadSelectedOneShotsAsync(); };

    addAndMakeVisible (vaultSearchEditor);
    vaultSearchEditor.onTextChange = [this]() { rebuildFilteredVaultSamples(); };

    addAndMakeVisible (vaultSummaryLabel);
    vaultSummaryLabel.setFont (juce::FontOptions (11.5f, juce::Font::bold));

    addAndMakeVisible (vaultCategoryBox);
    vaultCategoryBox.setRowHeight (28);

    addAndMakeVisible (vaultSampleBox);
    vaultSampleBox.setRowHeight (48);

    // Tab 4: Rack Chains
    addAndMakeVisible (loadChainBtn);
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
                lastLoadedChainFile = file;
                juce::String msg;
                const bool ok = audioProcessor.loadBgChainFile (file, msg);
                chainTitleLabel.setText ("Active Chain: " + audioProcessor.getLastChainTitle(), juce::dontSendNotification);
                updateStatusBanner (msg, !ok);
                repaint();
            }
        });
    };

    addAndMakeVisible (renderChainPresetsBtn);
    renderChainPresetsBtn.onClick = [this]() { exportLoadedChainPresets(); };

    addAndMakeVisible (chainTitleLabel);
    chainTitleLabel.setText ("Active Chain: " + audioProcessor.getLastChainTitle(), juce::dontSendNotification);
    chainTitleLabel.setFont (juce::FontOptions (14.0f, juce::Font::bold));

    // Tab 5: Admin Users
    addAndMakeVisible (adminSearchEditor);
    adminSearchEditor.onTextChange = [this]() { rebuildFilteredAdminUsers(); };

    addAndMakeVisible (refreshAdminBtn);
    refreshAdminBtn.onClick = [this]() { fetchAdminUsersAsync(); };

    addAndMakeVisible (adminUserVaultHeaderLabel);
    adminUserVaultHeaderLabel.setText ("Select a producer on the left to inspect & play their Sample Vault.", juce::dontSendNotification);
    adminUserVaultHeaderLabel.setFont (juce::FontOptions (12.5f, juce::Font::bold));

    addAndMakeVisible (adminUserBox);
    adminUserBox.setRowHeight (44);

    addAndMakeVisible (adminSampleBox);
    adminSampleBox.setRowHeight (48);

    // Status footer & Copyable Diagnostics Drawer
    addAndMakeVisible (statusLabel);
    statusLabel.setFont (juce::FontOptions (11.5f));
    statusLabel.setText (audioProcessor.getScanStatusText(), juce::dontSendNotification);

    addAndMakeVisible (copyErrorBtn);
    copyErrorBtn.onClick = [this]() { copyDiagnosticsToClipboard(); };

    addAndMakeVisible (toggleLogsBtn);
    toggleLogsBtn.onClick = [this]()
    {
        diagnosticsDrawerOpen = !diagnosticsDrawerOpen;
        diagnosticsEditor.setVisible (diagnosticsDrawerOpen);
        clearQuarantineBtn.setVisible (diagnosticsDrawerOpen);
        clearLogsBtn.setVisible (diagnosticsDrawerOpen);
        if (diagnosticsDrawerOpen)
            refreshDiagnosticsUi();
        resized();
        repaint();
    };

    addChildComponent (diagnosticsEditor);
    diagnosticsEditor.setMultiLine (true);
    diagnosticsEditor.setReadOnly (true);
    diagnosticsEditor.setScrollbarsShown (true);
    diagnosticsEditor.setCaretVisible (false);
    diagnosticsEditor.setFont (juce::FontOptions (juce::Font::getDefaultMonospacedFontName(), 11.5f, juce::Font::plain));

    addChildComponent (clearQuarantineBtn);
    clearQuarantineBtn.onClick = [this]()
    {
        audioProcessor.clearQuarantinedFiles();
        refreshDiagnosticsUi();
        updateStatusBanner ("Cleared skipped plugin quarantine. Next scan will retry all plugins.");
    };

    addChildComponent (clearLogsBtn);
    clearLogsBtn.onClick = [this]()
    {
        audioProcessor.clearDiagnostics();
        refreshDiagnosticsUi();
        updateStatusBanner ("Cleared diagnostic log.");
    };

    capturedPresetsCache = audioProcessor.getCapturedPresets();
    applyTheme (sess.theme, false);
    rebuildFolderRows();
    rebuildFilteredPlugins();
    refreshPresetCreatorPluginList();
    refreshAuthUi();
    refreshDiagnosticsUi();
    switchTab (ActiveTab::GearRack);
    startTimerHz (6);

    if (audioProcessor.getErrorDiagnosticCount() > 0)
        updateStatusBanner (audioProcessor.getScanStatusText(), true);

    if (sess.vstToken.isNotEmpty())
        fetchWhoAmIAndInitialData();
}

BeatGangstaRackAudioProcessorEditor::~BeatGangstaRackAudioProcessorEditor()
{
    *aliveFlag = false;
    stopTimer();
    closeNativePluginGuiWindow();
    loopbackThread.reset();
    workerPool.removeAllJobs (true, 2500);
    setLookAndFeel (nullptr);
}

void BeatGangstaRackAudioProcessorEditor::applyTheme (beatgangsta::VstTheme theme, bool persistToProcessor)
{
    currentTheme = theme;
    themePalette = beatgangsta::getVstThemePalette (theme);
    bgLookAndFeel.setPalette (themePalette);

    if (persistToProcessor)
        audioProcessor.setTheme (theme);

    int selId = 1;
    if (theme == beatgangsta::VstTheme::CrazyBird) selId = 2;
    else if (theme == beatgangsta::VstTheme::HustleTime) selId = 3;
    else if (theme == beatgangsta::VstTheme::ChefMode) selId = 4;
    themeSelectorBox.setSelectedId (selId, juce::dontSendNotification);

    // Apply palette colors across controls
    auto applyInput = [this] (juce::TextEditor& ed, const juce::String& placeholder)
    {
        ed.setColour (juce::TextEditor::backgroundColourId, themePalette.inputBg);
        ed.setColour (juce::TextEditor::outlineColourId, themePalette.border);
        ed.setColour (juce::TextEditor::textColourId, themePalette.inputFg);
        if (placeholder.isNotEmpty())
            ed.setTextToShowWhenEmpty (placeholder, themePalette.muted);
    };

    applyInput (serverUrlEditor, "https://www.beatgangsta.com");
    applyInput (gearSearchEditor, "Filter plugins by name or vendor...");
    applyInput (presetNameEditor, "Preset file name...");
    applyInput (paramSearchEditor, "Filter hosted VST parameters...");
    applyInput (vaultSearchEditor, "Search Drum Vault one-shots (key, name, tag)...");
    applyInput (adminSearchEditor, "Search all BeatGangsta users...");

    googleSignInBtn.setColour (juce::TextButton::buttonColourId, themePalette.primaryBtnBg);
    googleSignInBtn.setColour (juce::TextButton::textColourOffId, themePalette.primaryBtnFg);
    pasteTokenBtn.setColour (juce::TextButton::buttonColourId, themePalette.secondaryBtnBg);
    pasteTokenBtn.setColour (juce::TextButton::textColourOffId, themePalette.secondaryBtnFg);
    signOutBtn.setColour (juce::TextButton::buttonColourId, themePalette.badgeErrorBg);
    signOutBtn.setColour (juce::TextButton::textColourOffId, themePalette.badgeErrorFg);

    const bool scanning = audioProcessor.isScanning();
    scanFoldersBtn.setColour (juce::TextButton::buttonColourId, scanning ? themePalette.badgeErrorBg : themePalette.primaryBtnBg);
    scanFoldersBtn.setColour (juce::TextButton::textColourOffId, scanning ? themePalette.badgeErrorFg : themePalette.primaryBtnFg);
    skipPluginBtn.setColour (juce::TextButton::buttonColourId, themePalette.badgeWarnBg);
    skipPluginBtn.setColour (juce::TextButton::textColourOffId, themePalette.badgeWarnFg);

    addFolderBtn.setColour (juce::TextButton::buttonColourId, themePalette.secondaryBtnBg);
    addFolderBtn.setColour (juce::TextButton::textColourOffId, themePalette.secondaryBtnFg);
    toggleFoldersBtn.setColour (juce::TextButton::buttonColourId, themePalette.secondaryBtnBg);
    toggleFoldersBtn.setColour (juce::TextButton::textColourOffId, themePalette.secondaryBtnFg);
    resetFoldersBtn.setColour (juce::TextButton::buttonColourId, themePalette.secondaryBtnBg);
    resetFoldersBtn.setColour (juce::TextButton::textColourOffId, themePalette.secondaryBtnFg);
    learnAllDriveBtn.setPalette (themePalette.accentSecondary, themePalette.primaryBtnFg);
    syncAllBtn.setPalette (themePalette.primaryBtnBg, themePalette.primaryBtnFg);

    loadPresetPluginBtn.setColour (juce::TextButton::buttonColourId, themePalette.primaryBtnBg);
    loadPresetPluginBtn.setColour (juce::TextButton::textColourOffId, themePalette.primaryBtnFg);
    openNativeGuiBtn.setColour (juce::TextButton::buttonColourId, themePalette.secondaryBtnBg);
    openNativeGuiBtn.setColour (juce::TextButton::textColourOffId, themePalette.secondaryBtnFg);
    refreshParamsBtn.setColour (juce::TextButton::buttonColourId, themePalette.secondaryBtnBg);
    refreshParamsBtn.setColour (juce::TextButton::textColourOffId, themePalette.secondaryBtnFg);
    captureAndSyncBtn.setPalette (themePalette.primaryBtnBg, themePalette.primaryBtnFg);
    presetHostSummaryLabel.setColour (juce::Label::textColourId, themePalette.subtext);

    refreshVaultBtn.setPalette (themePalette.primaryBtnBg, themePalette.primaryBtnFg);
    uploadOneShotsBtn.setPalette (themePalette.secondaryBtnBg, themePalette.secondaryBtnFg);
    vaultSummaryLabel.setColour (juce::Label::textColourId, themePalette.subtext);

    loadChainBtn.setColour (juce::TextButton::buttonColourId, themePalette.primaryBtnBg);
    loadChainBtn.setColour (juce::TextButton::textColourOffId, themePalette.primaryBtnFg);
    renderChainPresetsBtn.setPalette (themePalette.secondaryBtnBg, themePalette.secondaryBtnFg);
    chainTitleLabel.setColour (juce::Label::textColourId, themePalette.heading);

    refreshAdminBtn.setPalette (themePalette.primaryBtnBg, themePalette.primaryBtnFg);
    adminUserVaultHeaderLabel.setColour (juce::Label::textColourId, themePalette.accent);

    folderListBox.setColour (juce::ListBox::backgroundColourId, themePalette.innerCard);
    gearListBox.setColour (juce::ListBox::backgroundColourId, juce::Colours::transparentBlack);
    hostedParamBox.setColour (juce::ListBox::backgroundColourId, juce::Colours::transparentBlack);
    capturedPresetBox.setColour (juce::ListBox::backgroundColourId, themePalette.innerCard);
    vaultCategoryBox.setColour (juce::ListBox::backgroundColourId, themePalette.shellCard);
    vaultSampleBox.setColour (juce::ListBox::backgroundColourId, juce::Colours::transparentBlack);
    adminUserBox.setColour (juce::ListBox::backgroundColourId, themePalette.shellCard);
    adminSampleBox.setColour (juce::ListBox::backgroundColourId, juce::Colours::transparentBlack);

    diagnosticsEditor.setColour (juce::TextEditor::backgroundColourId, themePalette.innerCard);
    diagnosticsEditor.setColour (juce::TextEditor::outlineColourId, themePalette.border);
    diagnosticsEditor.setColour (juce::TextEditor::textColourId, themePalette.heading);
    clearQuarantineBtn.setColour (juce::TextButton::buttonColourId, themePalette.secondaryBtnBg);
    clearQuarantineBtn.setColour (juce::TextButton::textColourOffId, themePalette.secondaryBtnFg);
    clearLogsBtn.setColour (juce::TextButton::buttonColourId, themePalette.secondaryBtnBg);
    clearLogsBtn.setColour (juce::TextButton::textColourOffId, themePalette.secondaryBtnFg);

    switchTab (currentTab);
    refreshAuthUi();
    rebuildFilteredPlugins();
    refreshDiagnosticsUi();
    repaint();
}

void BeatGangstaRackAudioProcessorEditor::timerCallback()
{
    if (!appliedWindowIcon && mascotImage.isValid())
    {
        if (auto* top = getTopLevelComponent())
        {
            if (auto* peer = top->getPeer())
            {
                peer->setIcon (mascotImage);
                appliedWindowIcon = true;
            }
        }
    }

    const bool scanningNow = audioProcessor.isScanning();
    const auto rev = audioProcessor.getScanRevision();

    if (scanningNow != lastScanWasRunning || rev != lastSeenRevision)
    {
        lastScanWasRunning = scanningNow;
        lastSeenRevision = rev;

        scanFoldersBtn.setButtonText (scanningNow ? "Stop Scan" : "Scan VST Folders");
        scanFoldersBtn.setColour (juce::TextButton::buttonColourId, scanningNow ? themePalette.badgeErrorBg : themePalette.primaryBtnBg);
        scanFoldersBtn.setColour (juce::TextButton::textColourOffId, scanningNow ? themePalette.badgeErrorFg : themePalette.primaryBtnFg);
        skipPluginBtn.setVisible (currentTab == ActiveTab::GearRack && scanningNow);

        const auto st = audioProcessor.getScanStatusText();
        const bool isErr = st.startsWith ("[BG-");
        if (scanningNow || rev > 0)
            updateStatusBanner (st, isErr);

        rebuildFilteredPlugins();
        if (!scanningNow)
            refreshPresetCreatorPluginList();

        refreshDiagnosticsUi();
        resized();
        repaint();
    }
    else if (scanningNow)
    {
        repaint();
        const auto elapsedMs = audioProcessor.getCurrentScanFileElapsedMs();
        if (elapsedMs > 4500)
        {
            const auto stuckName = juce::File (audioProcessor.getCurrentScanningFile()).getFileName();
            updateStatusBanner ("[BG-SCAN-104] Slow VST3 (" + juce::String ((int) (elapsedMs / 1000)) + "s): "
                                + stuckName + " — click Skip Plugin or Stop Scan", true);
        }
    }

    if (currentTab == ActiveTab::DrumVault)
        vaultSampleBox.repaint();
    else if (currentTab == ActiveTab::Admin)
        adminSampleBox.repaint();
}

void BeatGangstaRackAudioProcessorEditor::updateStatusBanner (const juce::String& text, bool isError)
{
    statusIsError = isError;
    statusLabel.setColour (juce::Label::textColourId, isError ? themePalette.badgeErrorFg : themePalette.subtext);
    statusLabel.setText (text, juce::dontSendNotification);
    refreshDiagnosticsUi();
}

void BeatGangstaRackAudioProcessorEditor::refreshDiagnosticsUi()
{
    const auto count = (int) audioProcessor.getDiagnostics().size();
    const auto errCount = audioProcessor.getErrorDiagnosticCount();
    toggleLogsBtn.setButtonText ("Logs (" + juce::String (count) + ")");
    toggleLogsBtn.setColour (juce::TextButton::buttonColourId, errCount > 0 ? themePalette.badgeWarnBg : themePalette.secondaryBtnBg);
    toggleLogsBtn.setColour (juce::TextButton::textColourOffId, errCount > 0 ? themePalette.badgeWarnFg : themePalette.secondaryBtnFg);

    copyErrorBtn.setColour (juce::TextButton::buttonColourId, errCount > 0 ? themePalette.badgeErrorBg : themePalette.secondaryBtnBg);
    copyErrorBtn.setColour (juce::TextButton::textColourOffId, errCount > 0 ? themePalette.badgeErrorFg : themePalette.secondaryBtnFg);

    if (diagnosticsDrawerOpen)
        diagnosticsEditor.setText (audioProcessor.buildDiagnosticReportText(), false);
}

void BeatGangstaRackAudioProcessorEditor::copyDiagnosticsToClipboard()
{
    const auto report = audioProcessor.buildDiagnosticReportText();
    juce::SystemClipboard::copyTextToClipboard (report);
    statusLabel.setColour (juce::Label::textColourId, themePalette.accent);
    statusLabel.setText ("Copied Error Code & Diagnostic Report to clipboard — paste it straight into chat!", juce::dontSendNotification);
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
        if (sess.isAdmin) badge << " [ADMIN]";
        badge << " | " << (sess.driveConnected ? "Drive OK" : "Drive Pending");
        userBadgeLabel.setText (badge, juce::dontSendNotification);
        userBadgeLabel.setColour (juce::Label::textColourId, themePalette.badgeSuccessFg);
    }
    else
    {
        userBadgeLabel.setText ("Not signed in (local VST scan mode)", juce::dontSendNotification);
        userBadgeLabel.setColour (juce::Label::textColourId, themePalette.muted);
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
        b.setColour (juce::TextButton::buttonColourId, active ? themePalette.primaryBtnBg : themePalette.shellCard);
        b.setColour (juce::TextButton::textColourOffId, active ? themePalette.primaryBtnFg : themePalette.subtext);
    };
    styleTab (tabGearBtn, ActiveTab::GearRack);
    styleTab (tabPresetBtn, ActiveTab::PresetCreator);
    styleTab (tabVaultBtn, ActiveTab::DrumVault);
    styleTab (tabChainsBtn, ActiveTab::Chains);
    styleTab (tabAdminBtn, ActiveTab::Admin);

    const bool isGear   = (tab == ActiveTab::GearRack);
    const bool isPreset = (tab == ActiveTab::PresetCreator);
    const bool isVault  = (tab == ActiveTab::DrumVault);
    const bool isChains = (tab == ActiveTab::Chains);
    const bool isAdmin  = (tab == ActiveTab::Admin);

    scanFoldersBtn.setVisible (isGear);
    skipPluginBtn.setVisible (isGear && audioProcessor.isScanning());
    addFolderBtn.setVisible (isGear);
    toggleFoldersBtn.setVisible (isGear);
    resetFoldersBtn.setVisible (isGear && folderDrawerOpen);
    folderListBox.setVisible (isGear && folderDrawerOpen);
    gearSearchEditor.setVisible (isGear);
    filterAllBtn.setVisible (isGear);
    filterNewBtn.setVisible (isGear);
    filterSyncedBtn.setVisible (isGear);
    learnAllDriveBtn.setVisible (isGear);
    syncAllBtn.setVisible (isGear);
    gearListBox.setVisible (isGear);

    presetPluginSelector.setVisible (isPreset);
    loadPresetPluginBtn.setVisible (isPreset);
    openNativeGuiBtn.setVisible (isPreset);
    refreshParamsBtn.setVisible (isPreset);
    presetNameEditor.setVisible (isPreset);
    captureAndSyncBtn.setVisible (isPreset);
    presetHostSummaryLabel.setVisible (isPreset);
    paramSearchEditor.setVisible (isPreset);
    hostedParamBox.setVisible (isPreset);
    capturedPresetBox.setVisible (isPreset);

    refreshVaultBtn.setVisible (isVault);
    uploadOneShotsBtn.setVisible (isVault);
    vaultSearchEditor.setVisible (isVault);
    vaultSummaryLabel.setVisible (isVault);
    vaultCategoryBox.setVisible (isVault);
    vaultSampleBox.setVisible (isVault);

    loadChainBtn.setVisible (isChains);
    renderChainPresetsBtn.setVisible (isChains);
    chainTitleLabel.setVisible (isChains);

    adminSearchEditor.setVisible (isAdmin);
    refreshAdminBtn.setVisible (isAdmin);
    adminUserVaultHeaderLabel.setVisible (isAdmin);
    adminUserBox.setVisible (isAdmin);
    adminSampleBox.setVisible (isAdmin);

    if (isPreset)
        refreshPresetCreatorPluginList();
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
            audioProcessor.logDiagnostic ("BG-AUTH-201", "Google Loopback Auth Error",
                                          "Could not complete browser sign-in over localhost.",
                                          err, true);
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

        juce::MessageManager::callAsync ([this, alive, res, status, err, sess]()
        {
            if (!*alive) return;
            if (status == 401)
            {
                audioProcessor.clearSessionToken();
                refreshAuthUi();
                audioProcessor.logDiagnostic ("BG-AUTH-202", "Session Expired (HTTP 401)",
                                              "Your BeatGangsta VST sign-in token expired or is invalid. Click Sign in with Google or paste a new VST Token.",
                                              sess.serverUrl + "/api/vst/me", true);
                updateStatusBanner ("[BG-AUTH-202] Session expired. Please sign in with Google again.", true);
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
                audioProcessor.logDiagnostic ("BG-NET-301", "Account Check Failed",
                                              "Could not connect to BeatGangsta server to verify your account.",
                                              sess.serverUrl + "/api/vst/me | " + err, true);
                updateStatusBanner ("[BG-NET-301] " + err, true);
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

        juce::MessageManager::callAsync ([this, alive, res, status, err, sess]()
        {
            if (!*alive) return;
            if (status >= 400 || err.isNotEmpty())
            {
                const auto msg = err.isNotEmpty() ? err : "Failed loading BeatGangsta Gear Rack.";
                audioProcessor.logDiagnostic ("BG-NET-302", "Gear Rack Fetch Failed",
                                              "Could not fetch your BeatGangsta Gear Rack list from the server.",
                                              sess.serverUrl + "/api/vst/gear-rack | HTTP " + juce::String (status) + " | " + msg, true);
                updateStatusBanner ("[BG-NET-302] " + msg, true);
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
    if (audioProcessor.isScanning())
    {
        audioProcessor.cancelDirectoryScan();
        updateStatusBanner ("Stopping VST scan...", true);
        return;
    }

    auto jsonFile = BeatGangstaRackAudioProcessor::getBridgeDataDir().getChildFile ("Gear_Preset_Map.json");
    updateStatusBanner ("Starting 2-Pass VST3 Scan (Discover + Learn Parameter Schemas)...");
    audioProcessor.startAsyncDirectoryScan (jsonFile);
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
    syncAllBtn.setEnabled (newCount > 0 && !isBusySync && !isBusyLearnAll);
    learnAllDriveBtn.setButtonText (isBusyLearnAll ? "Stop Learn" : "Learn All -> Drive (" + juce::String ((int) all.size()) + ")");
    learnAllDriveBtn.setEnabled (!all.empty() && !isBusySync);

    filterAllBtn.setColour (juce::TextButton::buttonColourId,    currentGearFilter == GearFilter::All ? themePalette.primaryBtnBg : themePalette.shellCard);
    filterAllBtn.setColour (juce::TextButton::textColourOffId, currentGearFilter == GearFilter::All ? themePalette.primaryBtnFg : themePalette.subtext);
    filterNewBtn.setColour (juce::TextButton::buttonColourId,    currentGearFilter == GearFilter::NotUploaded ? themePalette.primaryBtnBg : themePalette.shellCard);
    filterNewBtn.setColour (juce::TextButton::textColourOffId, currentGearFilter == GearFilter::NotUploaded ? themePalette.primaryBtnFg : themePalette.subtext);
    filterSyncedBtn.setColour (juce::TextButton::buttonColourId,    currentGearFilter == GearFilter::InGearRack ? themePalette.primaryBtnBg : themePalette.shellCard);
    filterSyncedBtn.setColour (juce::TextButton::textColourOffId, currentGearFilter == GearFilter::InGearRack ? themePalette.primaryBtnFg : themePalette.subtext);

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
    updateStatusBanner ("Researching & syncing " + item.name + " (" + item.manufacturer + ") + schema...");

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
        pObj->setProperty ("uid", item.vst3Cid32.isNotEmpty() ? item.vst3Cid32 : item.uidHex);
        pObj->setProperty ("vst3Cid", item.vst3Cid32);
        pObj->setProperty ("presetExt", item.presetExt);
        if (item.presetTemplateB64.isNotEmpty())
            pObj->setProperty ("templateB64", item.presetTemplateB64);
        pObj->setProperty ("parameters", item.parametersJson);
        arr.add (juce::var (pObj));

        auto* root = new juce::DynamicObject();
        root->setProperty ("plugins", arr);

        int status = 0;
        juce::String err;
        performHttpJson ("POST", sess.serverUrl + "/api/vst/research-and-sync",
                         sess.vstToken, juce::JSON::toString (juce::var (root)), status, err);

        juce::MessageManager::callAsync ([this, alive, item, status, err]()
        {
            if (!*alive) return;
            if (status >= 400 || err.isNotEmpty())
            {
                rebuildFilteredPlugins();
                audioProcessor.logDiagnostic ("BG-SYNC-302", "Plugin Research & Sync Failed",
                                              "BeatGangsta could not sync this plugin to your Gear Rack.",
                                              item.name + " | HTTP " + juce::String (status) + " | " + err, true);
                updateStatusBanner ("[BG-SYNC-302] Sync failed for " + item.name + ": " + err, true);
                return;
            }
            juce::StringArray keys;
            keys.add (item.canonicalKey);
            keys.add (item.canonicalName);
            audioProcessor.markPluginsUploadedToGearRack (keys);
            rebuildFilteredPlugins();
            fetchUserGearRackAsync();
            updateStatusBanner ("Synced " + item.name + " + exact preset schema to BeatGangsta!");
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
    updateStatusBanner ("Syncing " + juce::String ((int) pending.size()) + " plugins + preset templates...");

    auto alive = aliveFlag;
    workerPool.addJob ([this, alive, sess, pending]()
    {
        int totalSynced = 0;
        const size_t batchSize = 5;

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
                pObj->setProperty ("uid", item.vst3Cid32.isNotEmpty() ? item.vst3Cid32 : item.uidHex);
                pObj->setProperty ("vst3Cid", item.vst3Cid32);
                pObj->setProperty ("presetExt", item.presetExt);
                if (item.presetTemplateB64.isNotEmpty())
                    pObj->setProperty ("templateB64", item.presetTemplateB64);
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
            updateStatusBanner ("Completed Sync All: synced " + juce::String (totalSynced) + " plugins + preset schemas!");
        });
    });
}

void BeatGangstaRackAudioProcessorEditor::learnAndSyncAllToDrive()
{
    if (isBusyLearnAll)
    {
        learnCancelFlag.store (true);
        updateStatusBanner ("Stopping 1-by-1 preset learner cleanly after current plugin...");
        return;
    }

    auto sess = audioProcessor.getSessionState();
    if (sess.vstToken.isEmpty())
    {
        updateStatusBanner ("Please sign in with Google first so BeatGangsta can save presets into your Google Drive.", true);
        return;
    }

    auto allPlugins = audioProcessor.getDiscoveredPlugins();
    if (allPlugins.empty())
    {
        updateStatusBanner ("Click 'Scan VST Folders' first so BeatGangsta can find your installed VST3 plugins.", true);
        return;
    }

    closeNativePluginGuiWindow();
    audioProcessor.closeHostedPluginForPreset();

    isBusyLearnAll = true;
    learnCancelFlag.store (false);
    learnAllDriveBtn.setPalette (themePalette.badgeErrorBg, themePalette.badgeErrorFg);
    rebuildFilteredPlugins();

    auto alive = aliveFlag;
    workerPool.addJob ([this, alive, sess, allPlugins]()
    {
        int learnedCount = 0;
        int driveSavedCount = 0;
        int skippedCount = 0;
        const int totalCount = (int) allPlugins.size();

        for (int idx = 0; idx < totalCount; ++idx)
        {
            if (!*alive || learnCancelFlag.load())
                break;

            auto item = allPlugins[(size_t) idx];
            if (audioProcessor.getQuarantinedFiles().contains (item.identifier))
            {
                ++skippedCount;
                continue;
            }

            juce::MessageManager::callAsync ([this, alive, idx, totalCount, name = item.name]()
            {
                if (!*alive) return;
                updateStatusBanner ("Learning & Auto-Closing [" + juce::String (idx + 1) + "/" + juce::String (totalCount)
                                    + "]: " + name + " -> saving preset & schema to Drive...");
            });

            // Prepare local default preset file path
            juce::String cleanSeg;
            for (int c = 0; c < item.name.length(); ++c)
            {
                auto ch = item.name[c];
                if (juce::CharacterFunctions::isLetterOrDigit (ch) || ch == '_' || ch == '-') cleanSeg << ch;
                else if (ch == ' ') cleanSeg << '_';
            }
            if (cleanSeg.isEmpty()) cleanSeg = "Plugin";

            auto outDir = BeatGangstaRackAudioProcessor::getCapturedPresetsDir().getChildFile (cleanSeg);
            auto presetFile = outDir.getChildFile (cleanSeg + "_BG_Default.vst3preset");

            // Open 1 plugin in isolated subprocess -> extract params + .vst3preset/.ffp -> immediately close/unload
            juce::String capErr;
            if (!item.schemaLearned || item.presetTemplateB64.isEmpty() || !presetFile.existsAsFile())
            {
                if (!audioProcessor.capturePluginSchemaIsolated (item, presetFile, capErr, &learnCancelFlag))
                {
                    if (learnCancelFlag.load())
                        break;
                    ++skippedCount;
                    audioProcessor.logDiagnostic ("BG-LEARN-701", "Skipped Faulty VST in Batch",
                                                  "BeatGangsta closed/quarantined this plugin cleanly without crashing the Rack.",
                                                  item.name + " | " + capErr, true);
                    continue;
                }
            }
            else
            {
                // Already learned: still materialize local preset file cleanly if missing
                auto target = presetFile.withFileExtension (item.presetExt.isNotEmpty() ? item.presetExt : ".vst3preset");
                if (!target.existsAsFile() && item.presetTemplateB64.isNotEmpty())
                {
                    juce::MemoryBlock decoded;
                    juce::MemoryOutputStream mos (decoded, false);
                    if (juce::Base64::convertFromBase64 (mos, item.presetTemplateB64) && decoded.getSize() > 0)
                    {
                        target.getParentDirectory().createDirectory();
                        target.replaceWithData (decoded.getData(), decoded.getSize());
                    }
                }
            }

            if (item.presetExt.isNotEmpty())
                presetFile = presetFile.withFileExtension (item.presetExt);

            audioProcessor.updateDiscoveredPluginSchema (item);
            ++learnedCount;

            // 1) Sync into BeatGangsta Gear Rack (user_plugins + vst_cache + exact parameter names)
            {
                juce::Array<juce::var> arr;
                auto* pObj = new juce::DynamicObject();
                pObj->setProperty ("name", item.name);
                pObj->setProperty ("vendor", item.manufacturer);
                pObj->setProperty ("version", item.version);
                pObj->setProperty ("category", item.category);
                pObj->setProperty ("format", item.format);
                pObj->setProperty ("uid", item.vst3Cid32.isNotEmpty() ? item.vst3Cid32 : item.uidHex);
                pObj->setProperty ("vst3Cid", item.vst3Cid32);
                pObj->setProperty ("presetExt", item.presetExt);
                if (item.presetTemplateB64.isNotEmpty())
                    pObj->setProperty ("templateB64", item.presetTemplateB64);
                pObj->setProperty ("parameters", item.parametersJson);
                arr.add (juce::var (pObj));

                auto* root = new juce::DynamicObject();
                root->setProperty ("plugins", arr);
                int rStatus = 0;
                juce::String rErr;
                performHttpJson ("POST", sess.serverUrl + "/api/vst/research-and-sync",
                                 sess.vstToken, juce::JSON::toString (juce::var (root)), rStatus, rErr);
            }

            // 2) Upload binary preset + full parameter schema -> BeatGangsta DB + Google Drive BeatGangsta_Presets/
            bool syncedDrive = false;
            {
                auto* body = new juce::DynamicObject();
                body->setProperty ("pluginName", item.name);
                body->setProperty ("vendor", item.manufacturer);
                body->setProperty ("vst3Cid", item.vst3Cid32);
                body->setProperty ("presetName", cleanSeg + "_BG_Default");
                body->setProperty ("presetExt", item.presetExt.isNotEmpty() ? item.presetExt : ".vst3preset");
                body->setProperty ("pluginVersion", item.version);
                body->setProperty ("version", item.version);
                if (item.presetTemplateB64.isNotEmpty())
                    body->setProperty ("templateB64", item.presetTemplateB64);
                body->setProperty ("parameters", item.parametersJson);

                int tStatus = 0;
                juce::String tErr;
                auto tRes = performHttpJson ("POST", sess.serverUrl + "/api/vst/preset-templates",
                                             sess.vstToken, juce::JSON::toString (juce::var (body)), tStatus, tErr);
                if (tStatus < 400)
                {
                    syncedDrive = (bool) tRes.getProperty ("driveSynced", false);
                    if (syncedDrive)
                        ++driveSavedCount;
                }
            }

            audioProcessor.recordCapturedPresetEntry (
                item,
                cleanSeg + "_BG_Default",
                presetFile,
                item.parameterCount,
                item.presetExt,
                syncedDrive);

            juce::StringArray keys;
            keys.add (item.canonicalKey);
            keys.add (item.canonicalName);

            juce::MessageManager::callAsync ([this, alive, keys]()
            {
                if (!*alive) return;
                audioProcessor.markPluginsUploadedToGearRack (keys);
                capturedPresetsCache = audioProcessor.getCapturedPresets();
                capturedPresetBox.updateContent();
                rebuildFilteredPlugins();
            });
        }

        // 3) Upload Gear_Preset_Map.json manifest to Google Drive BeatGangsta_Presets/
        auto mapFile = BeatGangstaRackAudioProcessor::getBridgeDataDir().getChildFile ("Gear_Preset_Map.json");
        if (mapFile.existsAsFile())
        {
            auto* mapBody = new juce::DynamicObject();
            mapBody->setProperty ("mapJsonText", mapFile.loadFileAsString());
            int mStatus = 0;
            juce::String mErr;
            performHttpJson ("POST", sess.serverUrl + "/api/vst/preset-map",
                             sess.vstToken, juce::JSON::toString (juce::var (mapBody)), mStatus, mErr);
        }

        const bool wasCancelled = learnCancelFlag.load();
        juce::MessageManager::callAsync ([this, alive, learnedCount, driveSavedCount, skippedCount, wasCancelled]()
        {
            if (!*alive) return;
            isBusyLearnAll = false;
            learnCancelFlag.store (false);
            learnAllDriveBtn.setPalette (themePalette.accentSecondary, themePalette.primaryBtnFg);
            rebuildFilteredPlugins();
            capturedPresetsCache = audioProcessor.getCapturedPresets();
            capturedPresetBox.updateContent();
            capturedPresetBox.repaint();
            fetchUserGearRackAsync();

            juce::String msg = wasCancelled ? "Stopped preset learning early: " : "All Done! ";
            msg << "Learned " << juce::String (learnedCount) << " plugin(s), saved "
                << juce::String (driveSavedCount) << " preset(s) to Google Drive BeatGangsta_Presets/";
            if (skippedCount > 0)
                msg << " (" << juce::String (skippedCount) << " skipped/quarantined safely)";
            msg << ".";
            updateStatusBanner (msg);
        });
    });
}

void BeatGangstaRackAudioProcessorEditor::exportLoadedChainPresets()
{
    if (!lastLoadedChainFile.existsAsFile())
    {
        updateStatusBanner ("Load a .bgchain file first, then click Export .vst3preset Files.", true);
        return;
    }

    const auto outDir = BeatGangstaRackAudioProcessor::getCapturedPresetsDir()
                            .getChildFile ("Chain_Exports")
                            .getChildFile (lastLoadedChainFile.getFileNameWithoutExtension());
    updateStatusBanner ("Rendering dialed .vst3preset / .ffp files one-by-one from " + lastLoadedChainFile.getFileName() + "...");

    auto alive = aliveFlag;
    auto chainFile = lastLoadedChainFile;
    workerPool.addJob ([this, alive, chainFile, outDir]()
    {
        int exported = 0;
        juce::String msg;
        const bool ok = audioProcessor.exportChainPresetsIsolated (chainFile, outDir, exported, msg);
        juce::MessageManager::callAsync ([this, alive, ok, msg]()
        {
            if (!*alive) return;
            updateStatusBanner (msg, !ok);
        });
    });
}

void BeatGangstaRackAudioProcessorEditor::openPluginInPresetCreator (int filteredIndex)
{
    if (filteredIndex < 0 || filteredIndex >= (int) filteredPlugins.size()) return;
    const auto item = filteredPlugins[(size_t) filteredIndex];
    switchTab (ActiveTab::PresetCreator);
    refreshPresetCreatorPluginList();
    for (int i = 0; i < (int) presetPickerPlugins.size(); ++i)
    {
        if (presetPickerPlugins[(size_t) i].canonicalKey == item.canonicalKey)
        {
            presetPluginSelector.setSelectedItemIndex (i, juce::dontSendNotification);
            break;
        }
    }
    loadSelectedPluginForPresetCreator (item);
}

// ============================================================================
// Preset Creator (Live PC VST Hosting + Native GUI + Capture & Drive Sync)
// ============================================================================
void BeatGangstaRackAudioProcessorEditor::refreshPresetCreatorPluginList()
{
    presetPickerPlugins = audioProcessor.getDiscoveredPlugins();
    const int prevSel = presetPluginSelector.getSelectedItemIndex();
    presetPluginSelector.clear (juce::dontSendNotification);

    for (int i = 0; i < (int) presetPickerPlugins.size(); ++i)
    {
        const auto& p = presetPickerPlugins[(size_t) i];
        presetPluginSelector.addItem (p.name + " (" + p.manufacturer + ")", i + 1);
    }

    if (audioProcessor.hasHostedPresetPlugin())
    {
        const auto info = audioProcessor.getHostedPresetPluginInfo();
        for (int i = 0; i < (int) presetPickerPlugins.size(); ++i)
        {
            if (presetPickerPlugins[(size_t) i].canonicalKey == info.canonicalKey)
            {
                presetPluginSelector.setSelectedItemIndex (i, juce::dontSendNotification);
                return;
            }
        }
    }
    if (prevSel >= 0 && prevSel < (int) presetPickerPlugins.size())
        presetPluginSelector.setSelectedItemIndex (prevSel, juce::dontSendNotification);
    else if (!presetPickerPlugins.empty())
        presetPluginSelector.setSelectedItemIndex (0, juce::dontSendNotification);
}

void BeatGangstaRackAudioProcessorEditor::loadSelectedPluginForPresetCreator (const beatgangsta::DiscoveredVstItem& item)
{
    closeNativePluginGuiWindow();
    juce::String err;
    if (!audioProcessor.openHostedPluginForPreset (item, err))
    {
        presetHostSummaryLabel.setText ("Failed loading " + item.name + ": " + err, juce::dontSendNotification);
        updateStatusBanner (err, true);
        return;
    }

    const auto hosted = audioProcessor.getHostedPresetPluginInfo();
    presetNameEditor.setText (hosted.name + "_BG_Preset", false);
    presetHostSummaryLabel.setText (
        hosted.name + "  |  CID: " + hosted.vst3Cid32.substring (0, 8) + "...  |  "
        + juce::String ((int) audioProcessor.getHostedParamsSnapshot().size()) + " live parameters",
        juce::dontSendNotification);
    refreshHostedParamsUi();
    updateStatusBanner ("Loaded " + hosted.name + " into BeatGangsta Preset Creator.");
}

void BeatGangstaRackAudioProcessorEditor::refreshHostedParamsUi()
{
    allHostedParams = audioProcessor.getHostedParamsSnapshot();
    const auto q = paramSearchEditor.getText().trim().toLowerCase();
    filteredHostedParams.clear();
    for (const auto& p : allHostedParams)
    {
        if (q.isEmpty() || p.name.toLowerCase().contains (q) || p.id.toLowerCase().contains (q))
            filteredHostedParams.push_back (p);
    }
    hostedParamBox.updateContent();
    hostedParamBox.repaint();
}

void BeatGangstaRackAudioProcessorEditor::openNativePluginGuiWindow()
{
    if (!audioProcessor.hasHostedPresetPlugin())
    {
        updateStatusBanner ("Load a VST3 plugin first before opening its native GUI.", true);
        return;
    }

    if (nativePluginWindow != nullptr)
    {
        nativePluginWindow->toFront (true);
        return;
    }

    auto* ed = audioProcessor.createHostedPluginEditor();
    if (ed == nullptr)
    {
        updateStatusBanner ("This plugin does not expose a native GUI editor — tweak sliders directly below.", true);
        return;
    }

    const auto info = audioProcessor.getHostedPresetPluginInfo();
    nativePluginWindow = std::make_unique<HostedPluginWindow> (
        info.name + " — BeatGangsta Preset Capture",
        themePalette.canvasBg,
        [this]()
        {
            closeNativePluginGuiWindow();
            refreshHostedParamsUi();
        });

    nativePluginWindow->setContentOwned (ed, true);
    nativePluginWindow->centreAroundComponent (this, ed->getWidth(), ed->getHeight());
    nativePluginWindow->setVisible (true);
    updateStatusBanner ("Opened native GUI for " + info.name + ". Tweak knobs, then click Save Preset & Sync!");
}

void BeatGangstaRackAudioProcessorEditor::closeNativePluginGuiWindow()
{
    nativePluginWindow.reset();
}

void BeatGangstaRackAudioProcessorEditor::captureAndSyncPresetAsync()
{
    if (!audioProcessor.hasHostedPresetPlugin())
    {
        updateStatusBanner ("Load a VST3 plugin first before capturing a preset.", true);
        return;
    }

    const auto presetName = presetNameEditor.getText().trim();
    juce::File outFile;
    juce::String templateB64;
    juce::var paramsJson;
    juce::String errOut;

    if (!audioProcessor.captureActivePluginPreset (presetName, outFile, templateB64, paramsJson, errOut))
    {
        updateStatusBanner (errOut, true);
        return;
    }

    capturedPresetsCache = audioProcessor.getCapturedPresets();
    capturedPresetBox.updateContent();
    capturedPresetBox.repaint();
    rebuildFilteredPlugins();

    const auto info = audioProcessor.getHostedPresetPluginInfo();
    auto sess = audioProcessor.getSessionState();
    if (sess.vstToken.isEmpty())
    {
        updateStatusBanner ("Saved local preset to " + outFile.getFileName() + " (sign in with Google to sync to BeatGangsta & Drive).");
        return;
    }

    updateStatusBanner ("Saved " + outFile.getFileName() + " locally. Uploading preset schema & binary to BeatGangsta + Drive...");
    auto alive = aliveFlag;
    const auto filePath = outFile.getFullPathName();
    const auto ext = outFile.getFileExtension();

    workerPool.addJob ([this, alive, sess, info, presetName, ext, templateB64, paramsJson, filePath]()
    {
        auto* body = new juce::DynamicObject();
        body->setProperty ("pluginName", info.name);
        body->setProperty ("vendor", info.manufacturer);
        body->setProperty ("vst3Cid", info.vst3Cid32);
        body->setProperty ("presetName", presetName);
        body->setProperty ("presetExt", ext);
        body->setProperty ("pluginVersion", info.version);
        body->setProperty ("version", info.version);
        body->setProperty ("templateB64", templateB64);
        body->setProperty ("parameters", paramsJson);

        int status = 0;
        juce::String err;
        auto res = performHttpJson ("POST", sess.serverUrl + "/api/vst/preset-templates",
                                    sess.vstToken, juce::JSON::toString (juce::var (body)), status, err);

        juce::MessageManager::callAsync ([this, alive, res, status, err, filePath, outName = juce::File (filePath).getFileName()]()
        {
            if (!*alive) return;
            if (status >= 400 || err.isNotEmpty())
            {
                audioProcessor.logDiagnostic ("BG-PRESET-606", "Preset Cloud Sync Failed",
                                              "Preset was saved locally, but uploading to BeatGangsta / Drive returned an error.",
                                              outName + " | HTTP " + juce::String (status) + " | " + err, true);
                updateStatusBanner ("Saved locally (" + outName + "), cloud upload error: " + err, true);
                return;
            }
            const bool syncedDrive = (bool) res.getProperty ("driveSynced", false);
            if (syncedDrive)
                audioProcessor.markCapturedPresetSynced (filePath);
            capturedPresetsCache = audioProcessor.getCapturedPresets();
            capturedPresetBox.updateContent();
            capturedPresetBox.repaint();
            updateStatusBanner ("Captured & synced " + outName + (syncedDrive ? " to BeatGangsta + Google Drive!" : " to BeatGangsta DB!"));
        });
    });
}

// ============================================================================
// Drum Vault (Google Drive Sample Vault + Extension Cache + Synth Fallback)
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
            if (status >= 400 || err.isNotEmpty())
            {
                const auto msg = err.isNotEmpty() ? err : "Failed connecting Drum Vault.";
                audioProcessor.logDiagnostic ("BG-VAULT-401", "Drum Vault Connection Failed",
                                              "Could not fetch your Google Drive Sample Vault list.",
                                              "HTTP " + juce::String (status) + " | " + msg, true);
                updateStatusBanner ("[BG-VAULT-401] " + msg, true);
                return;
            }

            allVaultSamples.clear();
            vaultCategoryCounts.clear();
            int driveAudioCount = 0;
            int synthOnlyCount = 0;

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
                        if (item.driveFileId.isNotEmpty()) ++driveAudioCount;
                        else ++synthOnlyCount;
                    }
                }
            }

            vaultSummaryLabel.setText (juce::String ((int) allVaultSamples.size()) + " One-Shots  |  "
                                       + juce::String (driveAudioCount) + " Drive Audio  |  "
                                       + juce::String (synthOnlyCount) + " Synth Preview",
                                       juce::dontSendNotification);
            rebuildFilteredVaultSamples();
            vaultCategoryBox.updateContent();
            vaultCategoryBox.repaint();
            updateStatusBanner ("Drum Vault connected (" + juce::String (driveAudioCount) + " Drive Audio, "
                                + juce::String (synthOnlyCount) + " Synth Preview).");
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
        audioProcessor.playSynthesizedPreview (sample);
        updateStatusBanner ("Synth Preview: " + sample.name + " (" + sample.detectedKey + " — upload file to Drive for real WAV/MP3)");
        vaultSampleBox.repaint();
        adminSampleBox.repaint();
        return;
    }

    const auto existingCached = findExistingCachedSampleFile (sample.driveFileId);
    if (existingCached.existsAsFile())
    {
        if (audioProcessor.playAudioFile (existingCached, sampleKey))
        {
            updateStatusBanner ("Playing Drive Audio: " + sample.name);
            vaultSampleBox.repaint();
            adminSampleBox.repaint();
            return;
        }
    }

    auto sess = audioProcessor.getSessionState();
    updateStatusBanner ("Buffering '" + sample.name + "' from Google Drive...");
    auto alive = aliveFlag;

    workerPool.addJob ([this, alive, sess, sample, sampleKey]()
    {
        juce::String url = sess.serverUrl + "/api/vst/vault/stream/" + juce::URL::addEscapeChars (sample.driveFileId, true);
        if (sample.ownerEmail.isNotEmpty())
            url << "?ownerEmail=" << juce::URL::addEscapeChars (sample.ownerEmail, true);

        juce::MemoryBlock data;
        juce::String audioExt;
        int status = 0;
        juce::String err;
        const bool ok = performHttpDownload (url, sess.vstToken, data, audioExt, status, err);

        juce::MessageManager::callAsync ([this, alive, ok, data, audioExt, sampleKey, sample, err]()
        {
            if (!*alive) return;
            if (!ok)
            {
                audioProcessor.logDiagnostic ("BG-VAULT-402", "Sample Stream Failed",
                                              "Could not stream sample audio from Google Drive (playing DSP synth preview instead).",
                                              sample.name + " (" + sample.driveFileId + ") | " + err, true);
                audioProcessor.playSynthesizedPreview (sample);
                updateStatusBanner ("[BG-VAULT-402] Drive stream unavailable — playing Synth Preview for " + sample.name, true);
                vaultSampleBox.repaint();
                adminSampleBox.repaint();
                return;
            }

            const auto cachedFile = BeatGangstaRackAudioProcessor::getSampleCacheDir()
                                        .getChildFile (sample.driveFileId + "." + audioExt);
            cachedFile.replaceWithData (data.getData(), data.getSize());
            if (!audioProcessor.playAudioFile (cachedFile, sampleKey))
            {
                audioProcessor.logDiagnostic ("BG-VAULT-403", "Audio Decode Error",
                                              "Downloaded audio bytes could not be decoded by the JUCE audio player.",
                                              sample.name + " (." + audioExt + ") | bytes=" + juce::String ((int) data.getSize()), true);
                audioProcessor.playSynthesizedPreview (sample);
                updateStatusBanner ("[BG-VAULT-403] Format fallback: playing Synth Preview for " + sample.name, true);
                vaultSampleBox.repaint();
                adminSampleBox.repaint();
                return;
            }
            updateStatusBanner ("Playing Drive Audio: " + sample.name + " (" + sample.detectedKey + ")");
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
            [this]() -> const beatgangsta::VstThemePalette& { return owner.getThemePalette(); },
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
    {
        comp = new GearRowComp (
            [this]() -> const beatgangsta::VstThemePalette& { return owner.getThemePalette(); },
            [this] (int r) { owner.syncSinglePluginToBeatGangsta (r); },
            [this] (int r) { owner.openPluginInPresetCreator (r); });
    }
    if (row >= 0 && row < (int) owner.filteredPlugins.size())
        comp->updateRow (row, owner.filteredPlugins[(size_t) row]);
    return comp;
}

int BeatGangstaRackAudioProcessorEditor::HostedParamModel::getNumRows()
{
    return (int) owner.filteredHostedParams.size();
}

juce::Component* BeatGangstaRackAudioProcessorEditor::HostedParamModel::refreshComponentForRow (
    int row, bool, juce::Component* existing)
{
    auto* comp = dynamic_cast<HostedParamRowComp*> (existing);
    if (comp == nullptr)
    {
        comp = new HostedParamRowComp (
            [this]() -> const beatgangsta::VstThemePalette& { return owner.getThemePalette(); },
            [this] (int paramIndex, float normVal)
            {
                owner.audioProcessor.setHostedParameterNormalized (paramIndex, normVal);
            });
    }
    if (row >= 0 && row < (int) owner.filteredHostedParams.size())
        comp->updateRow (owner.filteredHostedParams[(size_t) row]);
    return comp;
}

int BeatGangstaRackAudioProcessorEditor::CapturedPresetModel::getNumRows()
{
    return (int) owner.capturedPresetsCache.size();
}

void BeatGangstaRackAudioProcessorEditor::CapturedPresetModel::paintListBoxItem (
    int row, juce::Graphics& g, int w, int h, bool)
{
    if (row < 0 || row >= (int) owner.capturedPresetsCache.size()) return;
    const auto& c = owner.capturedPresetsCache[(size_t) row];
    const auto& pal = owner.getThemePalette();

    auto area = juce::Rectangle<float> (3.0f, 2.0f, (float) (w - 6), (float) (h - 4));
    g.setColour (pal.shellCard);
    g.fillRoundedRectangle (area, 6.0f);
    g.setColour (pal.border.withAlpha (0.7f));
    g.drawRoundedRectangle (area, 6.0f, 1.0f);

    g.setColour (pal.heading);
    g.setFont (juce::FontOptions (11.5f, juce::Font::bold));
    g.drawFittedText (c.presetName + c.presetExt, 10, 4, w - 98, 16, juce::Justification::centredLeft, 1);

    g.setColour (pal.muted);
    g.setFont (juce::FontOptions (10.0f));
    g.drawFittedText (c.pluginName + "  (" + juce::String (c.paramCount) + " params)", 10, 20, w - 98, 14, juce::Justification::centredLeft, 1);

    auto badge = juce::Rectangle<float> ((float) (w - 84), ((float) h - 18.0f) * 0.5f, 74.0f, 18.0f);
    g.setColour (c.syncedToDrive ? pal.badgeSuccessBg : pal.badgeWarnBg);
    g.fillRoundedRectangle (badge, 5.0f);
    g.setColour (c.syncedToDrive ? pal.badgeSuccessFg : pal.badgeWarnFg);
    g.setFont (juce::FontOptions (9.0f, juce::Font::bold));
    g.drawFittedText (c.syncedToDrive ? "DRIVE OK" : "LOCAL", badge.toNearestInt(), juce::Justification::centred, 1);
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
    const auto& pal = owner.getThemePalette();
    const bool active = (owner.activeVaultCategory == cat.key);
    const int cnt = (juce::String (cat.key) == "all")
        ? (int) owner.allVaultSamples.size()
        : (owner.vaultCategoryCounts.count (cat.key) ? owner.vaultCategoryCounts.at (cat.key) : 0);

    auto area = juce::Rectangle<float> (2.0f, 1.0f, (float) (w - 4), (float) (h - 2));
    g.setColour (active ? pal.primaryBtnBg : juce::Colours::transparentBlack);
    g.fillRoundedRectangle (area, 6.0f);
    if (active)
    {
        g.setColour (pal.accent);
        g.drawRoundedRectangle (area, 6.0f, 1.0f);
    }

    g.setColour (active ? pal.primaryBtnFg : pal.heading);
    g.setFont (juce::FontOptions (11.5f, active ? juce::Font::bold : juce::Font::plain));
    g.drawFittedText (cat.label, 8, 2, w - 46, h - 4, juce::Justification::centredLeft, 1);

    g.setColour (active ? pal.primaryBtnFg : juce::Colour (cat.colourHex));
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
        comp = new SampleRowComp (
            [this]() -> const beatgangsta::VstThemePalette& { return owner.getThemePalette(); },
            [this] (int r)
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
    const auto& pal = owner.getThemePalette();
    const bool isSel = selected || (u.email == owner.selectedAdminUser.email && u.email.isNotEmpty());

    auto area = juce::Rectangle<float> (2.0f, 1.0f, (float) (w - 4), (float) (h - 2));
    g.setColour (isSel ? pal.accent.withAlpha (0.18f) : pal.innerCard);
    g.fillRoundedRectangle (area, 6.0f);
    if (isSel)
    {
        g.setColour (pal.accent);
        g.drawRoundedRectangle (area, 6.0f, 1.0f);
    }

    g.setColour (pal.heading);
    g.setFont (juce::FontOptions (12.0f, juce::Font::bold));
    g.drawFittedText (u.email, 8, 4, w - 16, 17, juce::Justification::centredLeft, 1);

    g.setColour (pal.muted);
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
// Paint & Layout (BeatGangsta Web App Clone)
// ============================================================================
void BeatGangstaRackAudioProcessorEditor::paint (juce::Graphics& g)
{
    g.fillAll (themePalette.canvasBg);

    // Top Studio Header Bar (cloning beatgangsta.com Header)
    g.setColour (themePalette.headerBg);
    g.fillRect (0, 0, getWidth(), 68);
    g.setColour (themePalette.border);
    g.drawLine (0.0f, 68.0f, (float) getWidth(), 68.0f, 1.0f);

    // BeatGangsta Mascot PNG
    if (mascotImage.isValid())
        g.drawImageWithin (mascotImage, 12, 10, 48, 48, juce::RectanglePlacement::centred);

    // Exact Mixed-Case Brand Lockup: "BeatGangsta" + "COLDESTCONCEPT"
    g.setColour (themePalette.heading);
    g.setFont (juce::FontOptions (21.5f, juce::Font::bold));
    g.drawText ("BeatGangsta", 68, 7, 190, 24, juce::Justification::centredLeft, false);

    juce::Colour conceptCol = themePalette.subtext;
    if (currentTheme == beatgangsta::VstTheme::CrazyBird)       conceptCol = juce::Colour (0xffef4444);
    else if (currentTheme == beatgangsta::VstTheme::HustleTime) conceptCol = juce::Colour (0xffeab308);
    else if (currentTheme == beatgangsta::VstTheme::ChefMode)   conceptCol = juce::Colour (0xffea580c);
    else                                                        conceptCol = juce::Colour (0xff0369a1);

    g.setColour (conceptCol);
    g.setFont (juce::FontOptions (9.0f, juce::Font::bold));
    g.drawText ("C O L D E S T C O N C E P T", 68, 30, 220, 12, juce::Justification::centredLeft, false);

    // Nav Bar backdrop
    g.setColour (themePalette.shellCard.withAlpha (0.85f));
    g.fillRect (0, 68, getWidth(), 38);
    g.setColour (themePalette.border);
    g.drawLine (0.0f, 106.0f, (float) getWidth(), 106.0f, 1.0f);

    // Visual 2-Pass Scan Progress Card (Tab 1 when scanning)
    if (currentTab == ActiveTab::GearRack && audioProcessor.isScanning())
    {
        const int cardX = 14;
        const int cardY = 152;
        const int cardW = getWidth() - 28;
        const int cardH = 60;

        auto card = juce::Rectangle<float> ((float) cardX, (float) cardY, (float) cardW, (float) cardH);
        g.setColour (themePalette.elevatedCard);
        g.fillRoundedRectangle (card, 10.0f);
        g.setColour (themePalette.accent.withAlpha (0.7f));
        g.drawRoundedRectangle (card, 10.0f, 1.2f);

        const int phase = audioProcessor.getScanPhase();
        const int cur = audioProcessor.getScanCurrentIndex();
        const int tot = juce::jmax (1, audioProcessor.getScanTotalCount());
        const float pct = juce::jlimit (0.0f, 1.0f, (float) cur / (float) tot);
        const auto curFile = juce::File (audioProcessor.getCurrentScanningFile()).getFileName();
        const int sec = (int) (audioProcessor.getCurrentScanFileElapsedMs() / 1000);

        // Phase pill
        auto phasePill = juce::Rectangle<float> ((float) (cardX + 10), (float) (cardY + 8), 162.0f, 20.0f);
        g.setColour (themePalette.primaryBtnBg.withAlpha (0.16f));
        g.fillRoundedRectangle (phasePill, 6.0f);
        g.setColour (themePalette.accent);
        g.setFont (juce::FontOptions (10.0f, juce::Font::bold));
        g.drawFittedText (phase == 2 ? "PASS 2/2: LEARN PARAMS" : "PASS 1/2: DISCOVER VST3",
                          phasePill.toNearestInt(), juce::Justification::centred, 1);

        // Current file & counter
        g.setColour (themePalette.heading);
        g.setFont (juce::FontOptions (12.0f, juce::Font::bold));
        juce::String fileText = curFile.isNotEmpty() ? curFile : "Scanning...";
        if (sec >= 1) fileText << "  (" << juce::String (sec) << "s)";
        g.drawFittedText (fileText, cardX + 180, cardY + 8, cardW - 390, 20, juce::Justification::centredLeft, 1);

        g.setColour (themePalette.subtext);
        g.setFont (juce::FontOptions (11.0f, juce::Font::bold));
        g.drawFittedText ("[" + juce::String (cur) + " / " + juce::String (tot) + "]  "
                              + juce::String (juce::roundToInt (pct * 100.0f)) + "%",
                          cardX + cardW - 210, cardY + 8, 92, 20, juce::Justification::centredRight, 1);

        // Progress Bar Track
        auto track = juce::Rectangle<float> ((float) (cardX + 10), (float) (cardY + 36), (float) (cardW - 130), 12.0f);
        g.setColour (themePalette.barBg);
        g.fillRoundedRectangle (track, 6.0f);
        if (pct > 0.0f)
        {
            auto fill = track.withWidth (track.getWidth() * pct);
            juce::ColourGradient grad (themePalette.barFillStart, fill.getX(), fill.getCentreY(),
                                       themePalette.barFillEnd, fill.getRight(), fill.getCentreY(), false);
            g.setGradientFill (grad);
            g.fillRoundedRectangle (fill, 6.0f);
        }
    }

    // Tab 2 Right Pane Header for Captured Presets
    if (currentTab == ActiveTab::PresetCreator)
    {
        const int rightW = juce::jmax (240, (getWidth() - 28) * 38 / 100);
        const int rightX = getWidth() - 14 - rightW;
        g.setColour (themePalette.heading);
        g.setFont (juce::FontOptions (12.0f, juce::Font::bold));
        g.drawText ("Captured Presets (.vst3preset / .ffp)", rightX + 2, 210, rightW - 4, 20, juce::Justification::centredLeft, false);
    }

    // Tab 4 Hosted Slots Visual Cards
    if (currentTab == ActiveTab::Chains)
    {
        int y = 194;
        const auto slots = audioProcessor.getRackSlots();
        if (slots.empty())
        {
            g.setColour (themePalette.muted);
            g.setFont (juce::FontOptions (13.0f));
            g.drawFittedText ("No .bgchain loaded yet. Export any Studio Session MIDI ZIP and load its .bgchain multi-plugin preset bundle here.",
                              24, y + 20, getWidth() - 48, 40, juce::Justification::centred, 2);
        }
        else
        {
            for (const auto& slot : slots)
            {
                g.setColour (themePalette.shellCard);
                g.fillRoundedRectangle (20.0f, (float) y, (float) (getWidth() - 40), 36.0f, 8.0f);
                g.setColour (themePalette.border);
                g.drawRoundedRectangle (20.0f, (float) y, (float) (getWidth() - 40), 36.0f, 8.0f, 1.0f);
                g.setColour (themePalette.heading);
                g.setFont (juce::FontOptions (12.5f, juce::Font::bold));
                g.drawFittedText (slot.pluginName + "  (" + slot.paramSummary.joinIntoString (", ") + ")",
                                  30, y + 7, getWidth() - 60, 22, juce::Justification::centredLeft, 1);
                y += 42;
            }
        }
    }

    // Footer bar
    g.setColour (themePalette.headerBg);
    g.fillRect (0, getHeight() - 34, getWidth(), 34);
    g.setColour (themePalette.border);
    g.drawLine (0.0f, (float) (getHeight() - 34), (float) getWidth(), (float) (getHeight() - 34), 1.0f);
}

void BeatGangstaRackAudioProcessorEditor::resized()
{
    const int w = getWidth();
    const int h = getHeight();
    const bool signedIn = audioProcessor.getSessionState().vstToken.isNotEmpty();

    // Header
    userBadgeLabel.setBounds (68, 44, 290, 18);

    int rightCursor = w - 12;
    if (signedIn)
    {
        signOutBtn.setBounds (rightCursor - 74, 18, 74, 28);
        rightCursor -= 80;
    }
    else
    {
        googleSignInBtn.setBounds (rightCursor - 144, 18, 144, 28);
        rightCursor -= 150;
        pasteTokenBtn.setBounds (rightCursor - 58, 18, 58, 28);
        rightCursor -= 64;
    }

    themeSelectorBox.setBounds (rightCursor - 122, 18, 118, 28);
    rightCursor -= 128;

    const int urlW = juce::jlimit (120, 190, rightCursor - 365);
    serverUrlEditor.setBounds (rightCursor - urlW, 20, urlW, 24);

    // Navigation Tabs
    int tx = 14;
    tabGearBtn.setBounds   (tx, 73, 134, 28); tx += 140;
    tabPresetBtn.setBounds (tx, 73, 120, 28); tx += 126;
    tabVaultBtn.setBounds  (tx, 73, 112, 28); tx += 118;
    tabChainsBtn.setBounds (tx, 73, 112, 28); tx += 118;
    if (tabAdminBtn.isVisible())
        tabAdminBtn.setBounds (tx, 73, 114, 28);

    const int diagHeight = diagnosticsDrawerOpen ? 168 : 0;
    auto content = juce::Rectangle<int> (14, 114, w - 28, h - 154 - diagHeight);

    // Tab 1: Gear Rack & Scanner
    if (currentTab == ActiveTab::GearRack)
    {
        auto topBar = content.removeFromTop (30);
        scanFoldersBtn.setBounds (topBar.removeFromLeft (134));
        topBar.removeFromLeft (6);
        addFolderBtn.setBounds (topBar.removeFromLeft (98));
        topBar.removeFromLeft (6);
        toggleFoldersBtn.setBounds (topBar.removeFromLeft (96));
        syncAllBtn.setBounds (topBar.removeFromRight (126));
        topBar.removeFromRight (6);
        learnAllDriveBtn.setBounds (topBar.removeFromRight (184));

        content.removeFromTop (8);

        if (audioProcessor.isScanning())
        {
            auto progRect = content.removeFromTop (60);
            skipPluginBtn.setBounds (progRect.getRight() - 108, progRect.getBottom() - 32, 98, 24);
            content.removeFromTop (8);
        }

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
    // Tab 2: Preset Creator
    else if (currentTab == ActiveTab::PresetCreator)
    {
        auto row1 = content.removeFromTop (30);
        openNativeGuiBtn.setBounds (row1.removeFromRight (136));
        row1.removeFromRight (6);
        refreshParamsBtn.setBounds (row1.removeFromRight (120));
        row1.removeFromRight (6);
        loadPresetPluginBtn.setBounds (row1.removeFromRight (92));
        row1.removeFromRight (6);
        presetPluginSelector.setBounds (row1);

        content.removeFromTop (6);
        auto row2 = content.removeFromTop (30);
        captureAndSyncBtn.setBounds (row2.removeFromRight (174));
        row2.removeFromRight (8);
        presetNameEditor.setBounds (row2);

        content.removeFromTop (4);
        presetHostSummaryLabel.setBounds (content.removeFromTop (20));
        content.removeFromTop (6);

        const int rightW = juce::jmax (240, content.getWidth() * 38 / 100);
        auto rightPane = content.removeFromRight (rightW);
        content.removeFromRight (10);

        paramSearchEditor.setBounds (content.removeFromTop (26));
        content.removeFromTop (6);
        hostedParamBox.setBounds (content);

        rightPane.removeFromTop (24); // space for header text in paint()
        capturedPresetBox.setBounds (rightPane);
    }
    // Tab 3: Drum Vault
    else if (currentTab == ActiveTab::DrumVault)
    {
        auto topBar = content.removeFromTop (30);
        refreshVaultBtn.setBounds (topBar.removeFromLeft (182));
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
    // Tab 4: Chains
    else if (currentTab == ActiveTab::Chains)
    {
        auto topBar = content.removeFromTop (34);
        loadChainBtn.setBounds (topBar.removeFromLeft (230));
        topBar.removeFromLeft (8);
        renderChainPresetsBtn.setBounds (topBar.removeFromLeft (206));
        content.removeFromTop (8);
        chainTitleLabel.setBounds (content.removeFromTop (24));
    }
    // Tab 5: Admin Users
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

    if (diagnosticsDrawerOpen)
    {
        auto diagBox = juce::Rectangle<int> (14, h - 36 - diagHeight + 4, w - 28, diagHeight - 8);
        auto diagControls = diagBox.removeFromTop (24);
        clearLogsBtn.setBounds (diagControls.removeFromRight (88));
        diagControls.removeFromRight (6);
        clearQuarantineBtn.setBounds (diagControls.removeFromRight (106));
        diagBox.removeFromTop (4);
        diagnosticsEditor.setBounds (diagBox);
    }

    auto footer = juce::Rectangle<int> (14, h - 29, w - 28, 22);
    toggleLogsBtn.setBounds (footer.removeFromRight (86));
    footer.removeFromRight (6);
    copyErrorBtn.setBounds (footer.removeFromRight (90));
    footer.removeFromRight (8);
    statusLabel.setBounds (footer);
}
