#include "PluginProcessor.h"
#include "PluginEditor.h"
#include "SteinbergPresetWriter.h"
#include <algorithm>
#include <cmath>
#include <cstring>
#include <map>

#if JUCE_WINDOWS
#include <windows.h>
#include <tlhelp32.h>
#include <objbase.h>
#endif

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

int readModuleInfoClassCount (const juce::File& vst3Entry)
{
    if (!vst3Entry.isDirectory()) return 0;
    auto modJson = vst3Entry.getChildFile ("Contents").getChildFile ("Resources").getChildFile ("moduleinfo.json");
    if (!modJson.existsAsFile()) return 0;
    auto parsed = juce::JSON::parse (modJson);
    auto classesVar = parsed.getProperty ("Classes", juce::var());
    if (classesVar.isArray())
        return classesVar.getArray()->size();
    return 0;
}

juce::String sanitizeFileSegment (const juce::String& raw)
{
    juce::String out;
    for (int i = 0; i < raw.length(); ++i)
    {
        const auto c = raw[i];
        if (juce::CharacterFunctions::isLetterOrDigit (c) || c == '_' || c == '-' || c == ' ')
            out << (c == ' ' ? '_' : c);
    }
    out = out.trim();
    return out.isNotEmpty() ? out : "Preset";
}

juce::var buildParamsArrayFromInstance (juce::AudioPluginInstance& instance)
{
    juce::Array<juce::var> arr;
    const auto& params = instance.getParameters();
    const int limit = juce::jmin (512, params.size());

    for (int i = 0; i < limit; ++i)
    {
        auto* p = params[i];
        if (p == nullptr) continue;

        auto* pObj = new juce::DynamicObject();
        pObj->setProperty ("index", i);
        juce::String pid = "p" + juce::String (i);
        if (auto* withId = dynamic_cast<juce::AudioProcessorParameterWithID*> (p))
        {
            if (withId->paramID.isNotEmpty())
                pid = withId->paramID;
        }
        pObj->setProperty ("id", pid);
        pObj->setProperty ("name", p->getName (64));
        pObj->setProperty ("label", p->getLabel());
        pObj->setProperty ("value", p->getValue());
        pObj->setProperty ("defaultValue", p->getDefaultValue());
        pObj->setProperty ("steps", p->getNumSteps());
        arr.add (juce::var (pObj));
    }
    return juce::var (arr);
}

// Offline-rendered DSP preview buffer for metadata-only Vault samples
class VaultSynthPreviewSource : public juce::PositionableAudioSource
{
public:
    VaultSynthPreviewSource (const beatgangsta::VaultSampleItem& sample, double targetSampleRate)
        : sampleRate (targetSampleRate > 0.0 ? targetSampleRate : 44100.0)
    {
        renderSample (sample);
    }

    void prepareToPlay (int, double) override {}
    void releaseResources() override {}

    void getNextAudioBlock (const juce::AudioSourceChannelInfo& info) override
    {
        info.clearActiveBufferRegion();
        const int total = buffer.getNumSamples();
        if (readPos >= total)
            return;

        const int available = total - (int) readPos;
        const int toCopy = juce::jmin (info.numSamples, available);
        for (int ch = 0; ch < info.buffer->getNumChannels(); ++ch)
        {
            const int srcCh = juce::jmin (ch, buffer.getNumChannels() - 1);
            info.buffer->copyFrom (ch, info.startSample, buffer, srcCh, (int) readPos, toCopy);
        }
        readPos += toCopy;
    }

    void setNextReadPosition (juce::int64 newPosition) override
    {
        readPos = juce::jlimit<juce::int64> (0, buffer.getNumSamples(), newPosition);
    }

    juce::int64 getNextReadPosition() const override { return readPos; }
    juce::int64 getTotalLength() const override { return buffer.getNumSamples(); }
    bool isLooping() const override { return false; }
    void setLooping (bool) override {}

private:
    void renderSample (const beatgangsta::VaultSampleItem& s)
    {
        const auto cat = s.category.toLowerCase();
        const double rawDecaySec = juce::jlimit (0.08, 2.5, (s.decayMs > 0.0 ? s.decayMs : 160.0) / 1000.0);
        const double punch = s.punchFrequencyHz > 0.0 ? s.punchFrequencyHz : (s.fundamentalHz > 0.0 ? s.fundamentalHz : 100.0);
        const double fund = s.fundamentalHz > 0.0 ? s.fundamentalHz : punch;

        double lenSec = rawDecaySec;
        if (cat == "closed_hats") lenSec = juce::jmin (0.14, rawDecaySec);
        else if (cat == "open_hats" || cat == "cymbals") lenSec = juce::jmax (0.42, rawDecaySec);

        const int numSamples = juce::jmax (256, (int) std::ceil ((lenSec + 0.05) * sampleRate));
        buffer.setSize (2, numSamples);
        buffer.clear();

        auto* left = buffer.getWritePointer (0);
        auto* right = buffer.getWritePointer (1);
        juce::Random rng (s.name.hashCode64() + 1337);

        double phase1 = 0.0;
        double phase2 = 0.0;
        double hpPrevIn = 0.0;
        double hpPrevOut = 0.0;
        double lpOut = 0.0;

        for (int i = 0; i < numSamples; ++i)
        {
            const double t = (double) i / sampleRate;
            float sampleVal = 0.0f;

            if (cat == "808s")
            {
                const double env = std::exp (-t / (lenSec * 0.36));
                const double f = 30.0 + (juce::jmax (30.0, fund) - 30.0) + 15.0 * std::exp (-t / 0.018);
                phase1 += juce::MathConstants<double>::twoPi * f / sampleRate;
                sampleVal = (float) (std::sin (phase1) * env * 0.92);
            }
            else if (cat == "kicks")
            {
                const double fStart = juce::jmax (140.0, punch * 2.2);
                const double fEnd = 35.0;
                const double f = fEnd + (fStart - fEnd) * std::exp (-t / 0.032);
                phase1 += juce::MathConstants<double>::twoPi * f / sampleRate;
                const double bodyEnv = std::exp (-t / (lenSec * 0.32));

                phase2 += juce::MathConstants<double>::twoPi * 750.0 / sampleRate;
                const double tri = 2.0 * std::abs (2.0 * (phase2 / juce::MathConstants<double>::twoPi - std::floor (phase2 / juce::MathConstants<double>::twoPi + 0.5))) - 1.0;
                const double clickEnv = t < 0.02 ? std::exp (-t / 0.004) : 0.0;

                sampleVal = (float) (std::sin (phase1) * bodyEnv * 0.95 + tri * clickEnv * 0.45);
            }
            else if (cat == "snares")
            {
                const double f = punch * (0.75 + 0.25 * std::exp (-t / 0.04));
                phase1 += juce::MathConstants<double>::twoPi * f / sampleRate;
                const double tri = 2.0 * std::abs (2.0 * (phase1 / juce::MathConstants<double>::twoPi - std::floor (phase1 / juce::MathConstants<double>::twoPi + 0.5))) - 1.0;
                const double toneEnv = t < 0.14 ? std::exp (-t / 0.035) : 0.0;

                const double noise = rng.nextDouble() * 2.0 - 1.0;
                const double hpAlpha = 0.86;
                hpPrevOut = hpAlpha * (hpPrevOut + noise - hpPrevIn);
                hpPrevIn = noise;
                const double noiseEnv = std::exp (-t / (lenSec * 0.30));

                sampleVal = (float) (tri * toneEnv * 0.65 + hpPrevOut * noiseEnv * 0.78);
            }
            else if (cat == "claps")
            {
                const double noise = rng.nextDouble() * 2.0 - 1.0;
                const double hpAlpha = 0.84;
                hpPrevOut = hpAlpha * (hpPrevOut + noise - hpPrevIn);
                hpPrevIn = noise;
                lpOut += 0.28 * (hpPrevOut - lpOut);

                double env = 0.0;
                if (t < 0.011)      env = 0.55 * std::exp (-t / 0.004);
                else if (t < 0.024) env = 0.55 * std::exp (-(t - 0.011) / 0.004);
                else                env = 0.92 * std::exp (-(t - 0.024) / (lenSec * 0.28));

                sampleVal = (float) (lpOut * env * 1.35);
            }
            else if (cat == "closed_hats" || cat == "open_hats" || cat == "cymbals")
            {
                const double noise = rng.nextDouble() * 2.0 - 1.0;
                const double hpAlpha = 0.52;
                hpPrevOut = hpAlpha * (hpPrevOut + noise - hpPrevIn);
                hpPrevIn = noise;
                const double env = std::exp (-t / (lenSec * 0.26));
                sampleVal = (float) (hpPrevOut * env * 0.75);
            }
            else
            {
                const double f = juce::jmax (40.0, punch * (0.7 + 0.3 * std::exp (-t / (lenSec * 0.4))));
                phase1 += juce::MathConstants<double>::twoPi * f / sampleRate;
                const double wave = (cat == "toms")
                    ? std::sin (phase1)
                    : (2.0 * std::abs (2.0 * (phase1 / juce::MathConstants<double>::twoPi - std::floor (phase1 / juce::MathConstants<double>::twoPi + 0.5))) - 1.0);
                const double env = std::exp (-t / (lenSec * 0.32));
                sampleVal = (float) (wave * env * 0.85);
            }

            // Smooth 2ms fade-in & 10ms tail fade-out
            const double fadeIn = t < 0.002 ? (t / 0.002) : 1.0;
            const double rem = (double) (numSamples - 1 - i) / sampleRate;
            const double fadeOut = rem < 0.012 ? (rem / 0.012) : 1.0;
            const float clipped = juce::jlimit (-0.98f, 0.98f, (float) (sampleVal * fadeIn * fadeOut));
            left[i] = clipped;
            right[i] = clipped;
        }
    }

    double sampleRate = 44100.0;
    juce::AudioBuffer<float> buffer;
    juce::int64 readPos = 0;
};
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
    loadCachedScanFromDisk();
    loadCapturedPresetsFromDisk();
    checkPreviousScanDeadman();
    runWindowsSelfUpgradeIfBundled();
}

BeatGangstaRackAudioProcessor::~BeatGangstaRackAudioProcessor()
{
    cancelDirectoryScan();
    if (scanThread != nullptr)
    {
        scanThread->signalThreadShouldExit();
        scanThread->stopThread (3000);
        scanThread.reset();
    }

    closeHostedPluginForPreset();

    const juce::ScopedLock asl (auditionLock);
    auditionTransport.stop();
    auditionTransport.setSource (nullptr);
    auditionSource.reset();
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

juce::File BeatGangstaRackAudioProcessor::getCapturedPresetsDir()
{
    auto dir = getBridgeDataDir().getChildFile ("Captured");
    if (!dir.isDirectory())
        dir.createDirectory();
    return dir;
}

// ============================================================================
// Diagnostics & Quarantine (Copy/Paste Error Codes + Explanations)
// ============================================================================
void BeatGangstaRackAudioProcessor::logDiagnostic (const juce::String& code,
                                                   const juce::String& title,
                                                   const juce::String& explanation,
                                                   const juce::String& detail,
                                                   bool isError)
{
    beatgangsta::DiagnosticEntry entry;
    entry.timestamp = juce::Time::getCurrentTime().formatted ("%Y-%m-%d %H:%M:%S");
    entry.code = code;
    entry.title = title;
    entry.explanation = explanation;
    entry.detail = detail;
    entry.isError = isError;

    {
        const juce::ScopedLock sl (dataLock);
        diagnostics.push_back (entry);
        if (diagnostics.size() > 200)
            diagnostics.erase (diagnostics.begin());
        scanRevision.fetch_add (1);
    }

    auto logFile = getBridgeDataDir().getChildFile ("beatgangsta_diagnostics.log");
    juce::String line = "[" + entry.timestamp + "] [" + code + "] " + title + " | " + explanation;
    if (detail.isNotEmpty())
        line << " | Detail: " << detail;
    line << "\n";
    logFile.appendText (line);
}

std::vector<beatgangsta::DiagnosticEntry> BeatGangstaRackAudioProcessor::getDiagnostics() const
{
    const juce::ScopedLock sl (dataLock);
    return diagnostics;
}

int BeatGangstaRackAudioProcessor::getErrorDiagnosticCount() const
{
    const juce::ScopedLock sl (dataLock);
    int c = 0;
    for (const auto& d : diagnostics)
        if (d.isError) ++c;
    return c;
}

void BeatGangstaRackAudioProcessor::clearDiagnostics()
{
    {
        const juce::ScopedLock sl (dataLock);
        diagnostics.clear();
        scanRevision.fetch_add (1);
    }
    auto logFile = getBridgeDataDir().getChildFile ("beatgangsta_diagnostics.log");
    if (logFile.existsAsFile())
        logFile.deleteFile();
}

juce::String BeatGangstaRackAudioProcessor::buildDiagnosticReportText() const
{
    const juce::ScopedLock sl (dataLock);
    juce::String out;
    out << "=== BEATGANGSTA RACK DIAGNOSTIC REPORT ===\n";
    out << "Version: 2.1.0 | OS: " << juce::SystemStats::getOperatingSystemName()
        << " | 64-bit: " << (juce::SystemStats::isOperatingSystem64Bit() ? "Yes" : "No") << "\n";
    out << "Theme: " << beatgangsta::vstThemeToLabel (sessionState.theme)
        << " | Server: " << sessionState.serverUrl
        << " | User: " << (sessionState.userEmail.isNotEmpty() ? sessionState.userEmail : "Guest") << "\n";
    out << "Enabled Scan Folders:\n";
    for (const auto& f : scanFolders)
    {
        if (!f.enabled) continue;
        juce::File dir (f.path);
        out << "  - " << f.path << (dir.isDirectory() ? " [EXISTS]" : " [MISSING]") << "\n";
    }

    auto qList = getQuarantinedFiles();
    if (!qList.isEmpty())
    {
        out << "Quarantined (Auto-Skipped) Plugins:\n";
        for (const auto& q : qList)
            out << "  * " << q << "\n";
    }

    out << "\nEvents & Error Codes (" << juce::String ((int) diagnostics.size()) << "):\n";
    if (diagnostics.empty())
    {
        out << "  (No errors recorded. Last status: " << scanStatusText << ")\n";
    }
    else
    {
        for (int i = (int) diagnostics.size() - 1; i >= 0; --i)
        {
            const auto& d = diagnostics[(size_t) i];
            out << "\n[" << d.code << "] " << d.title << " (" << d.timestamp << ")\n";
            out << "  Explanation: " << d.explanation << "\n";
            if (d.detail.isNotEmpty())
                out << "  Detail: " << d.detail << "\n";
        }
    }
    return out;
}

juce::StringArray BeatGangstaRackAudioProcessor::getQuarantinedFiles() const
{
    auto qFile = getBridgeDataDir().getChildFile ("scan_quarantine.txt");
    if (!qFile.existsAsFile()) return {};
    juce::StringArray lines;
    qFile.readLines (lines);
    lines.removeEmptyStrings (true);
    lines.removeDuplicates (false);
    return lines;
}

void BeatGangstaRackAudioProcessor::addQuarantinedFile (const juce::String& filePath)
{
    if (filePath.trim().isEmpty()) return;
    auto existing = getQuarantinedFiles();
    if (existing.contains (filePath.trim())) return;
    existing.add (filePath.trim());
    getBridgeDataDir().getChildFile ("scan_quarantine.txt").replaceWithText (existing.joinIntoString ("\n") + "\n");
}

void BeatGangstaRackAudioProcessor::clearQuarantinedFiles()
{
    auto qFile = getBridgeDataDir().getChildFile ("scan_quarantine.txt");
    if (qFile.existsAsFile()) qFile.deleteFile();
    auto dFile = getBridgeDataDir().getChildFile ("scan_deadman.txt");
    if (dFile.existsAsFile()) dFile.deleteFile();
    logDiagnostic ("BG-SCAN-000", "Quarantine Cleared",
                   "All previously skipped plugins will be scanned again on the next VST folder scan.",
                   {}, false);
}

void BeatGangstaRackAudioProcessor::checkPreviousScanDeadman()
{
    auto deadFile = getBridgeDataDir().getChildFile ("scan_deadman.txt");
    if (!deadFile.existsAsFile()) return;
    auto culprit = deadFile.loadFileAsString().trim();
    deadFile.deleteFile();
    if (culprit.isEmpty()) return;

    addQuarantinedFile (culprit);
    logDiagnostic ("BG-SCAN-103",
                   "Previous VST Scan Froze or Crashed",
                   "BeatGangsta Rack stopped responding while inspecting a third-party VST plugin on your previous run, so that file was quarantined and will be skipped automatically on future scans.",
                   culprit,
                   true);
    {
        const juce::ScopedLock sl (dataLock);
        scanStatusText = "[BG-SCAN-103] Auto-skipped plugin that froze last scan: " + juce::File (culprit).getFileName();
    }
}

void BeatGangstaRackAudioProcessor::runWindowsSelfUpgradeIfBundled()
{
#if JUCE_WINDOWS
    if (!juce::JUCEApplicationBase::isStandaloneApp())
        return;

    const auto currentExe = juce::File::getSpecialLocation (juce::File::currentExecutableFile);
    const auto bundledVst3 = currentExe.getSiblingFile ("BeatGangsta Rack.vst3");
    if (!bundledVst3.isDirectory())
        return;

    const auto localAppData = juce::SystemStats::getEnvironmentVariable ("LOCALAPPDATA", "");
    const auto commonProgFiles = juce::SystemStats::getEnvironmentVariable ("CommonProgramFiles", "C:\\Program Files\\Common Files");
    const auto commonProgFiles86 = juce::SystemStats::getEnvironmentVariable ("CommonProgramFiles(x86)", "C:\\Program Files (x86)\\Common Files");
    const auto progFiles = juce::SystemStats::getEnvironmentVariable ("ProgramFiles", "C:\\Program Files");

    if (localAppData.isEmpty())
        return;

    const auto installedAppDir = juce::File (localAppData).getChildFile ("Programs").getChildFile ("BeatGangsta Rack");
    if (currentExe.getParentDirectory() == installedAppDir)
        return;

    // 1. Terminate any OTHER older BeatGangsta Rack.exe process so binary replacement never hits a file lock
    const DWORD selfPid = GetCurrentProcessId();
    HANDLE snap = CreateToolhelp32Snapshot (TH32CS_SNAPPROCESS, 0);
    if (snap != INVALID_HANDLE_VALUE)
    {
        PROCESSENTRY32W pe {};
        pe.dwSize = sizeof (pe);
        if (Process32FirstW (snap, &pe))
        {
            do
            {
                if (pe.th32ProcessID != selfPid)
                {
                    juce::String procName (pe.szExeFile);
                    if (procName.equalsIgnoreCase ("BeatGangsta Rack.exe"))
                    {
                        if (HANDLE hProc = OpenProcess (PROCESS_TERMINATE, FALSE, pe.th32ProcessID))
                        {
                            TerminateProcess (hProc, 0);
                            WaitForSingleObject (hProc, 1500);
                            CloseHandle (hProc);
                        }
                    }
                }
            } while (Process32NextW (snap, &pe));
        }
        CloseHandle (snap);
    }

    // 2. Remove ALL older BeatGangsta*.vst3 copies from standard Windows plugin folders
    auto cleanMatchingVst3In = [] (const juce::File& dir)
    {
        if (!dir.isDirectory()) return true;
        bool allRemoved = true;
        for (const auto& entry : dir.findChildFiles (juce::File::findFilesAndDirectories, false, "BeatGangsta*.vst3"))
        {
            if (!entry.deleteRecursively())
                allRemoved = false;
        }
        return allRemoved;
    };

    const juce::File sysVst3Dir = juce::File (commonProgFiles).getChildFile ("VST3");
    const juce::File sys86Vst3Dir = juce::File (commonProgFiles86).getChildFile ("VST3");
    const juce::File usrVst3Dir = juce::File (localAppData).getChildFile ("Programs").getChildFile ("Common").getChildFile ("VST3");
    const juce::File vst2Dir = juce::File (progFiles).getChildFile ("VSTPlugins");

    cleanMatchingVst3In (usrVst3Dir);
    cleanMatchingVst3In (vst2Dir);
    cleanMatchingVst3In (sys86Vst3Dir);
    const bool sysCleaned = cleanMatchingVst3In (sysVst3Dir);

    // 3. Install ONE clean copy of BeatGangsta Rack.vst3
    juce::File installedVst3;
    bool installedInSystem = false;
    if (sysCleaned)
    {
        sysVst3Dir.createDirectory();
        const auto targetSys = sysVst3Dir.getChildFile ("BeatGangsta Rack.vst3");
        if (bundledVst3.copyDirectoryTo (targetSys))
        {
            installedVst3 = targetSys;
            installedInSystem = true;
        }
    }
    if (!installedInSystem)
    {
        usrVst3Dir.createDirectory();
        const auto targetUsr = usrVst3Dir.getChildFile ("BeatGangsta Rack.vst3");
        targetUsr.deleteRecursively();
        if (bundledVst3.copyDirectoryTo (targetUsr))
            installedVst3 = targetUsr;
    }

    // Check if a protected old system copy still remains when non-admin
    const auto leftoverSys = sysVst3Dir.getChildFile ("BeatGangsta Rack.vst3");
    const bool duplicateProtected = (!installedInSystem && leftoverSys.isDirectory());

    // 4. Replace Standalone EXE in %LOCALAPPDATA%\Programs\BeatGangsta Rack
    installedAppDir.createDirectory();
    for (const auto& oldExe : installedAppDir.findChildFiles (juce::File::findFiles, false, "BeatGangsta*.exe"))
        oldExe.deleteFile();
    const auto destExe = installedAppDir.getChildFile ("BeatGangsta Rack.exe");
    currentExe.copyFileTo (destExe);
    const auto scannerSrc = currentExe.getSiblingFile ("BeatGangstaVST3Scanner.exe");
    if (scannerSrc.existsAsFile())
        scannerSrc.copyFileTo (installedAppDir.getChildFile ("BeatGangstaVST3Scanner.exe"));

    logDiagnostic (duplicateProtected ? "BG-UPD-002" : "BG-UPD-001",
                   duplicateProtected ? "Old System VST3 Requires Admin" : "Replaced Older BeatGangsta Rack Version",
                   duplicateProtected
                       ? "Installed Standalone EXE and User VST3, but an older copy in Program Files\\Common Files\\VST3 requires Administrator permission. Run Install_BeatGangsta_Rack_Windows.bat to remove the older system copy."
                       : "Automatically replaced older BeatGangsta Rack (.vst3 + .exe) copies with v2.1.0 at " + installedVst3.getFullPathName(),
                   destExe.getFullPathName(),
                   duplicateProtected);

    {
        const juce::ScopedLock sl (dataLock);
        scanStatusText = duplicateProtected
            ? "[BG-UPD-002] Updated User VST3; run Install_BeatGangsta_Rack_Windows.bat to replace Admin copy in Program Files."
            : "Upgraded & replaced older versions with BeatGangsta Rack v2.1.0 (" + installedVst3.getFileName() + ").";
    }
#endif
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
        const juce::ScopedLock phl (presetHostLock);
        if (presetHostPlugin != nullptr)
        {
            presetHostPlugin->setPlayConfigDetails (2, 2, currentSampleRate, currentBlockSize);
            presetHostPlugin->prepareToPlay (currentSampleRate, currentBlockSize);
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
        const juce::ScopedLock phl (presetHostLock);
        if (presetHostPlugin != nullptr)
            presetHostPlugin->releaseResources();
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

    bool hasChain = false;
    {
        const juce::ScopedLock sl (chainLock);
        hasChain = hostedPlugins.size() > 0;
        for (int i = 0; i < hostedPlugins.size(); ++i)
        {
            if (i < (int) rackSlots.size() && rackSlots[(size_t) i].bypassed)
                continue;
            hostedPlugins.getUnchecked (i)->processBlock (buffer, midiMessages);
        }
    }

    if (!hasChain)
    {
        const juce::ScopedTryLock phl (presetHostLock);
        if (phl.isLocked() && presetHostPlugin != nullptr)
            presetHostPlugin->processBlock (buffer, midiMessages);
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
    auditionSource = std::move (newReaderSource);
    auditionTransport.setSource (auditionSource.get(), 0, nullptr, srcRate, 2);
    auditionTransport.prepareToPlay (currentBlockSize, currentSampleRate);
    auditionTransport.setPosition (0.0);
    auditionTransport.start();
    currentPlayingSampleId = sampleId;
    return true;
}

bool BeatGangstaRackAudioProcessor::playSynthesizedPreview (const beatgangsta::VaultSampleItem& sample)
{
    const juce::String sampleKey = sample.driveFileId.isNotEmpty() ? sample.driveFileId : sample.id;
    const double sr = currentSampleRate > 0.0 ? currentSampleRate : 44100.0;
    auto synthSrc = std::make_unique<VaultSynthPreviewSource> (sample, sr);

    const juce::ScopedLock asl (auditionLock);
    auditionTransport.stop();
    auditionTransport.setSource (nullptr);
    auditionSource = std::move (synthSrc);
    auditionTransport.setSource (auditionSource.get(), 0, nullptr, sr, 2);
    auditionTransport.prepareToPlay (currentBlockSize, sr);
    auditionTransport.setPosition (0.0);
    auditionTransport.start();
    currentPlayingSampleId = sampleKey;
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
// Persistent Auth Session, Server URL & Theme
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

beatgangsta::VstTheme BeatGangstaRackAudioProcessor::getTheme() const
{
    const juce::ScopedLock sl (dataLock);
    return sessionState.theme;
}

void BeatGangstaRackAudioProcessor::setTheme (beatgangsta::VstTheme nextTheme)
{
    {
        const juce::ScopedLock sl (dataLock);
        sessionState.theme = nextTheme;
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
        const auto themeKey = obj->getProperty ("theme").toString();
        sessionState.theme = themeKey.isNotEmpty()
            ? beatgangsta::vstThemeFromKey (themeKey)
            : beatgangsta::VstTheme::Coldest;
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
    obj->setProperty ("theme", beatgangsta::vstThemeToKey (sessionState.theme));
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
// Two-Pass Deduplicated Scanner + Schema Learning (with Skip & Quarantine)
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
    scanRevision.fetch_add (1);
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
    scanRevision.fetch_add (1);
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

juce::int64 BeatGangstaRackAudioProcessor::getCurrentScanFileElapsedMs() const
{
    const auto start = currentFileStartMs.load();
    if (!scanRunning.load() || start <= 0) return 0;
    return (juce::int64) juce::Time::currentTimeMillis() - start;
}

juce::String BeatGangstaRackAudioProcessor::getScanStatusText() const
{
    const juce::ScopedLock sl (dataLock);
    return scanStatusText;
}

juce::String BeatGangstaRackAudioProcessor::getCurrentScanningFile() const
{
    const juce::ScopedLock sl (dataLock);
    return currentScanningFile;
}

bool BeatGangstaRackAudioProcessor::startAsyncDirectoryScan (const juce::File& outputJsonFile)
{
    if (scanRunning.load())
        return false;

    if (scanThread != nullptr)
    {
        scanThread->signalThreadShouldExit();
        scanThread->stopThread (1500);
        scanThread.reset();
    }

    scanCancelFlag.store (false);
    scanSkipFlag.store (false);
    scanPhase.store (1);
    scanIndex.store (0);
    scanTotal.store (0);
    currentFileStartMs.store (0);
    scanRunning.store (true);

    {
        const juce::ScopedLock sl (dataLock);
        scanStatusText = "Pass 1: Indexing VST3/AU folders on disk...";
        currentScanningFile.clear();
    }
    scanRevision.fetch_add (1);

    scanThread = std::make_unique<ScanWorkerThread> (*this);
    scanThread->targetOutputJson = outputJsonFile;
    scanThread->startThread();
    return true;
}

void BeatGangstaRackAudioProcessor::cancelDirectoryScan()
{
    if (!scanRunning.load()) return;
    scanCancelFlag.store (true);
    juce::String stuckFile;
    {
        const juce::ScopedLock sl (dataLock);
        stuckFile = currentScanningFile;
        scanStatusText = "Stopping scan...";
    }
    if (stuckFile.isNotEmpty())
    {
        logDiagnostic ("BG-SCAN-106",
                       "Scan Cancelled by User",
                       "You stopped the VST scan manually. Partial results and learned schemas are saved.",
                       "Active file when stopped: " + stuckFile,
                       false);
    }
    scanRevision.fetch_add (1);
}

void BeatGangstaRackAudioProcessor::skipCurrentScanPlugin()
{
    if (!scanRunning.load()) return;
    scanSkipFlag.store (true);

    juce::String file;
    {
        const juce::ScopedLock sl (dataLock);
        file = currentScanningFile;
        scanStatusText = "Skipping " + (file.isNotEmpty() ? juce::File (file).getFileName() : juce::String ("plugin")) + "...";
    }

    if (file.isNotEmpty())
    {
        addQuarantinedFile (file);
        auto deadFile = getBridgeDataDir().getChildFile ("scan_deadman.txt");
        if (deadFile.existsAsFile()) deadFile.deleteFile();

        logDiagnostic ("BG-SCAN-107",
                       "Plugin Skipped & Quarantined by User",
                       "You clicked Skip Plugin during scanning. This plugin was added to quarantine so future scans bypass it cleanly.",
                       file,
                       false);
    }
    scanRevision.fetch_add (1);
}

void BeatGangstaRackAudioProcessor::saveGearPresetMapJson (const juce::File& outputJsonFile,
                                                           const std::vector<beatgangsta::DiscoveredVstItem>& list) const
{
    juce::Array<juce::var> pluginEntries;
    for (const auto& item : list)
    {
        auto* obj = new juce::DynamicObject();
        obj->setProperty ("name", item.name);
        obj->setProperty ("manufacturer", item.manufacturer);
        obj->setProperty ("identifier", item.identifier);
        obj->setProperty ("uid", item.uidHex);
        obj->setProperty ("vst3Cid", item.vst3Cid32);
        obj->setProperty ("format", item.format);
        obj->setProperty ("category", item.category);
        obj->setProperty ("version", item.version);
        obj->setProperty ("parameterCount", item.parameterCount);
        obj->setProperty ("schemaLearned", item.schemaLearned);
        obj->setProperty ("presetExt", item.presetExt);
        if (item.presetTemplateB64.isNotEmpty())
            obj->setProperty ("templateB64", item.presetTemplateB64);
        obj->setProperty ("parameters", item.parametersJson);
        pluginEntries.add (juce::var (obj));
    }

    auto* root = new juce::DynamicObject();
    root->setProperty ("version", 3);
    root->setProperty ("scanner", "BeatGangsta Rack");
    root->setProperty ("scannedAt", juce::Time::getCurrentTime().toISO8601 (true));
    root->setProperty ("plugins", pluginEntries);

    outputJsonFile.getParentDirectory().createDirectory();
    outputJsonFile.replaceWithText (juce::JSON::toString (juce::var (root)));
}

void BeatGangstaRackAudioProcessor::loadCachedScanFromDisk()
{
    auto knownXmlFile = getBridgeDataDir().getChildFile ("known_plugins.xml");
    if (knownXmlFile.existsAsFile())
    {
        if (auto xml = juce::parseXML (knownXmlFile))
            knownPlugins.recreateFromXml (*xml);
    }

    auto jsonFile = getBridgeDataDir().getChildFile ("Gear_Preset_Map.json");
    if (!jsonFile.existsAsFile()) return;
    auto parsed = juce::JSON::parse (jsonFile);
    auto pluginsVar = parsed.getProperty ("plugins", juce::var());
    if (!pluginsVar.isArray()) return;

    std::vector<beatgangsta::DiscoveredVstItem> loaded;
    for (const auto& entry : *pluginsVar.getArray())
    {
        beatgangsta::DiscoveredVstItem item;
        item.name = entry.getProperty ("name", "").toString();
        if (item.name.isEmpty()) continue;
        item.manufacturer = entry.getProperty ("manufacturer", "Unknown").toString();
        item.identifier = entry.getProperty ("identifier", "").toString();
        item.uidHex = entry.getProperty ("uid", "").toString();
        item.vst3Cid32 = entry.getProperty ("vst3Cid", "").toString();
        item.format = entry.getProperty ("format", "VST3").toString();
        item.category = entry.getProperty ("category", "Effect").toString();
        item.version = entry.getProperty ("version", "").toString();
        item.canonicalKey = beatgangsta::canonicalizePluginKey (item.manufacturer, item.name);
        item.canonicalName = beatgangsta::canonicalizePluginName (item.name);
        item.parameterCount = (int) entry.getProperty ("parameterCount", 0);
        item.schemaLearned = (bool) entry.getProperty ("schemaLearned", false);
        item.presetExt = entry.getProperty ("presetExt", ".vst3preset").toString();
        item.presetTemplateB64 = entry.getProperty ("templateB64", "").toString();
        item.parametersJson = entry.getProperty ("parameters", juce::var (juce::Array<juce::var>()));

        for (const auto& kd : knownPlugins.getTypes())
        {
            if (kd.fileOrIdentifier == item.identifier
                && (kd.name == item.name || (item.uidHex.isNotEmpty() && juce::String::toHexString (kd.uniqueId).equalsIgnoreCase (item.uidHex))))
            {
                item.description = kd;
                if (item.vst3Cid32.isEmpty())
                    item.vst3Cid32 = beatgangsta::extractVst3Cid32 (kd, juce::File (kd.fileOrIdentifier));
                break;
            }
        }
        loaded.push_back (item);
    }

    if (!loaded.empty())
    {
        const juce::ScopedLock sl (dataLock);
        discoveredPlugins = std::move (loaded);
        recomputeUploadFlagsLocked();
        scanStatusText = "Loaded " + juce::String ((int) discoveredPlugins.size()) + " cached VST plugins. Click Scan VST Folders to refresh.";
    }
}

void BeatGangstaRackAudioProcessor::ScanWorkerThread::run()
{
   #if JUCE_WINDOWS
    struct ScopedComInit
    {
        HRESULT hr = E_FAIL;
        ScopedComInit()  { hr = CoInitializeEx (nullptr, COINIT_APARTMENTTHREADED); }
        ~ScopedComInit() { if (SUCCEEDED (hr)) CoUninitialize(); }
    } comInit;
   #endif

    owner.runScanJob (targetOutputJson);
}

void BeatGangstaRackAudioProcessor::runScanJob (const juce::File& outputJsonFile)
{
    checkPreviousScanDeadman();

    // Preserve previously learned schemas so repeated scans stay super fast
    std::map<juce::String, beatgangsta::DiscoveredVstItem> prevLearnedMap;
    {
        const juce::ScopedLock sl (dataLock);
        for (const auto& prev : discoveredPlugins)
        {
            if (prev.schemaLearned && prev.parametersJson.isArray() && prev.parametersJson.getArray()->size() > 0)
                prevLearnedMap[prev.canonicalKey] = prev;
        }
    }

    std::vector<beatgangsta::ScanFolderItem> activeDirs;
    {
        const juce::ScopedLock sl (dataLock);
        activeDirs = scanFolders;
    }

    juce::FileSearchPath path;
    juce::StringArray checkedPaths;
    for (const auto& item : activeDirs)
    {
        if (!item.enabled) continue;
        checkedPaths.add (item.path);
        juce::File dir (item.path);
        if (dir.isDirectory())
            path.add (dir);
    }

    if (path.getNumPaths() == 0)
    {
        logDiagnostic ("BG-SCAN-101",
                       "No Valid VST Folders Found on Disk",
                       "None of your enabled VST directories exist on this machine. Click 'Folders' or '+ Add Folder' and select where your .vst3 plugins live.",
                       "Checked: " + (checkedPaths.isEmpty() ? juce::String ("(none enabled)") : checkedPaths.joinIntoString ("; ")),
                       true);
        {
            const juce::ScopedLock sl (dataLock);
            scanStatusText = "[BG-SCAN-101] No enabled VST folders exist on disk. Click Folders or + Add Folder.";
        }
        scanPhase.store (0);
        scanRunning.store (false);
        scanRevision.fetch_add (1);
        return;
    }

    juce::KnownPluginList tempKnown;
    auto deadManFile = getBridgeDataDir().getChildFile ("scan_deadman.txt");
    auto quarantined = getQuarantinedFiles();
    for (const auto& q : quarantined)
        tempKnown.addToBlacklist (q);

    struct ScanCandidate
    {
        juce::AudioPluginFormat* format = nullptr;
        juce::String fileOrId;
    };
    std::vector<ScanCandidate> candidates;

    for (auto* format : formatManager.getFormats())
    {
        auto found = format->searchPathsForPlugins (path, true, false);
        for (const auto& f : found)
        {
            if (f.containsIgnoreCase ("BeatGangsta Rack"))
                continue;
            if (quarantined.contains (f))
                continue;
            candidates.push_back ({ format, f });
        }
    }

    // PASS 1: Fast Factory Discovery + 32-char VST3 CID extraction
    scanPhase.store (1);
    scanTotal.store ((int) candidates.size());
    int skippedCount = 0;

    for (int idx = 0; idx < (int) candidates.size(); ++idx)
    {
        if (scanCancelFlag.load())
            break;

        const auto& cand = candidates[(size_t) idx];
        if (scanSkipFlag.exchange (false))
        {
            ++skippedCount;
            continue;
        }

        const auto shortName = juce::File (cand.fileOrId).getFileName();
        scanIndex.store (idx + 1);
        currentFileStartMs.store ((juce::int64) juce::Time::currentTimeMillis());

        {
            const juce::ScopedLock sl (dataLock);
            currentScanningFile = cand.fileOrId;
            scanStatusText = "Pass 1/2 (Discover) [" + juce::String (idx + 1) + "/" + juce::String ((int) candidates.size()) + "]: " + shortName;
        }
        scanRevision.fetch_add (1);

        deadManFile.replaceWithText (cand.fileOrId);

        juce::OwnedArray<juce::PluginDescription> foundTypes;
        try
        {
            cand.format->findAllTypesForFile (foundTypes, cand.fileOrId);
        }
        catch (const std::exception& e)
        {
            ++skippedCount;
            logDiagnostic ("BG-SCAN-102", "Plugin Factory Exception",
                           "A VST3 file threw an exception while reading its metadata and was skipped.",
                           cand.fileOrId + " | " + juce::String (e.what()), true);
        }
        catch (...)
        {
            ++skippedCount;
            logDiagnostic ("BG-SCAN-102", "Plugin Load Fault",
                           "A VST3 file caused an unexpected native fault during metadata inspection and was skipped.",
                           cand.fileOrId, true);
        }

        if (deadManFile.existsAsFile())
            deadManFile.deleteFile();

        if (!scanSkipFlag.load())
        {
            for (auto* desc : foundTypes)
            {
                if (desc != nullptr)
                    tempKnown.addType (*desc);
            }
        }
        else
        {
            scanSkipFlag.store (false);
            ++skippedCount;
        }
    }

    currentFileStartMs.store (0);

    // Strict Deduplication (prefer VST3)
    std::map<juce::String, beatgangsta::DiscoveredVstItem> dedupMap;
    for (const auto& desc : tempKnown.getTypes())
    {
        if (desc.name.containsIgnoreCase ("BeatGangsta Rack"))
            continue;

        const auto canKey = beatgangsta::canonicalizePluginKey (desc.manufacturerName, desc.name);
        const auto canName = beatgangsta::canonicalizePluginName (desc.name);

        auto existingIt = dedupMap.find (canKey);
        if (existingIt != dedupMap.end())
        {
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
        item.vst3Cid32 = beatgangsta::extractVst3Cid32 (desc, juce::File (desc.fileOrIdentifier));
        item.format = desc.pluginFormatName;
        item.category = desc.category;
        item.version = desc.version;
        item.canonicalKey = canKey;
        item.canonicalName = canName;
        item.parameterCount = readModuleInfoClassCount (juce::File (desc.fileOrIdentifier));
        item.parametersJson = juce::var (juce::Array<juce::var>());
        item.description = desc;

        auto prevIt = prevLearnedMap.find (canKey);
        if (prevIt != prevLearnedMap.end() && prevIt->second.version == item.version && prevIt->second.identifier == item.identifier)
        {
            item.schemaLearned = true;
            item.parameterCount = prevIt->second.parameterCount;
            item.parametersJson = prevIt->second.parametersJson;
            item.presetTemplateB64 = prevIt->second.presetTemplateB64;
            item.presetExt = prevIt->second.presetExt;
        }

        dedupMap[canKey] = item;
    }

    std::vector<beatgangsta::DiscoveredVstItem> finalList;
    finalList.reserve (dedupMap.size());
    for (const auto& kv : dedupMap)
        finalList.push_back (kv.second);

    knownPlugins.clear();
    for (const auto& d : tempKnown.getTypes())
        knownPlugins.addType (d);

    if (auto xml = knownPlugins.createXml())
        xml->writeTo (getBridgeDataDir().getChildFile ("known_plugins.xml"));

    {
        const juce::ScopedLock sl (dataLock);
        discoveredPlugins = finalList;
        recomputeUploadFlagsLocked();
    }
    saveGearPresetMapJson (outputJsonFile, finalList);
    scanRevision.fetch_add (1);

    // PASS 2: Automatic Parameter Schema + Binary .vst3preset/.ffp Template Capture (Isolated One-at-a-Time)
    if (!scanCancelFlag.load() && !finalList.empty())
    {
        scanPhase.store (2);
        scanTotal.store ((int) finalList.size());
        scanIndex.store (0);

        for (int idx = 0; idx < (int) finalList.size(); ++idx)
        {
            if (scanCancelFlag.load())
                break;

            auto& item = finalList[(size_t) idx];
            scanIndex.store (idx + 1);

            if (item.schemaLearned && item.presetTemplateB64.isNotEmpty())
                continue;

            if (getQuarantinedFiles().contains (item.identifier))
            {
                ++skippedCount;
                continue;
            }

            if (scanSkipFlag.exchange (false))
            {
                ++skippedCount;
                continue;
            }

            currentFileStartMs.store ((juce::int64) juce::Time::currentTimeMillis());
            {
                const juce::ScopedLock sl (dataLock);
                currentScanningFile = item.identifier;
                scanStatusText = "Pass 2/2 (Isolated Learn & Unload) [" + juce::String (idx + 1) + "/" + juce::String ((int) finalList.size()) + "]: " + item.name;
            }
            scanRevision.fetch_add (1);

            deadManFile.replaceWithText (item.identifier);

            juce::String instErr;
            if (!capturePluginSchemaIsolated (item, juce::File(), instErr, &scanCancelFlag))
            {
                if (instErr.containsIgnoreCase ("crashed") || instErr.containsIgnoreCase ("timed out") || instErr.containsIgnoreCase ("fault"))
                {
                    ++skippedCount;
                    addQuarantinedFile (item.identifier);
                    logDiagnostic ("BG-SCAN-109", "Isolated Plugin Quarantine",
                                   "Plugin failed or timed out inside isolated capture worker and was quarantined without crashing BeatGangsta Rack.",
                                   item.name + " | " + instErr, true);
                }
                else if (instErr.isNotEmpty() && !scanCancelFlag.load())
                {
                    logDiagnostic ("BG-SCAN-108", "Pass 2 Parameter Read Warning",
                                   "Discovered plugin metadata, but parameter/state capture returned a warning.",
                                   item.name + " | " + instErr, false);
                }
            }

            if (deadManFile.existsAsFile())
                deadManFile.deleteFile();

            if (scanSkipFlag.exchange (false))
            {
                ++skippedCount;
                continue;
            }

            if (((idx + 1) % 5) == 0 || (idx + 1) == (int) finalList.size())
            {
                {
                    const juce::ScopedLock sl (dataLock);
                    discoveredPlugins = finalList;
                    recomputeUploadFlagsLocked();
                }
                saveGearPresetMapJson (outputJsonFile, finalList);
                scanRevision.fetch_add (1);
            }
        }
    }

    currentFileStartMs.store (0);

    int newCount = 0;
    int learnedCount = 0;
    {
        const juce::ScopedLock sl (dataLock);
        discoveredPlugins = std::move (finalList);
        recomputeUploadFlagsLocked();
        for (const auto& d : discoveredPlugins)
        {
            if (!d.inGearRack) ++newCount;
            if (d.schemaLearned) ++learnedCount;
        }
    }
    saveGearPresetMapJson (outputJsonFile, discoveredPlugins);

    if (discoveredPlugins.empty() && !scanCancelFlag.load())
    {
        logDiagnostic ("BG-SCAN-105",
                       "Zero VST3 Plugins Found",
                       "The scan completed cleanly without freezing, but no .vst3 plugin files were discovered in the enabled directories. Add your custom VST3 directory with '+ Add Folder'.",
                       "Scanned " + juce::String (path.getNumPaths()) + " existing folders (" + juce::String ((int) candidates.size()) + " candidates).",
                       true);
    }

    {
        const juce::ScopedLock sl (dataLock);
        currentScanningFile.clear();
        if (scanCancelFlag.load())
        {
            scanStatusText = "[BG-SCAN-106] Scan stopped early. Kept " + juce::String ((int) discoveredPlugins.size())
                           + " plugins (" + juce::String (learnedCount) + " schemas learned).";
        }
        else if (discoveredPlugins.empty())
        {
            scanStatusText = "[BG-SCAN-105] 0 VST3 plugins found. Click '+ Add Folder' or 'Copy Error' for details.";
        }
        else
        {
            scanStatusText = "Ready: " + juce::String ((int) discoveredPlugins.size()) + " unique VSTs ("
                           + juce::String (learnedCount) + " preset schemas learned, "
                           + juce::String (newCount) + " new to Gear Rack)"
                           + (skippedCount > 0 ? (", " + juce::String (skippedCount) + " skipped") : "") + ".";
        }
    }

    scanPhase.store (0);
    scanRunning.store (false);
    scanRevision.fetch_add (1);
}

// ============================================================================
// Live PC VST Preset Creator Host & Snapshot Capture
// ============================================================================
bool BeatGangstaRackAudioProcessor::openHostedPluginForPreset (const beatgangsta::DiscoveredVstItem& item, juce::String& errOut)
{
    juce::PluginDescription targetDesc = item.description;
    if (targetDesc.fileOrIdentifier.isEmpty())
    {
        for (const auto& d : knownPlugins.getTypes())
        {
            if (d.fileOrIdentifier == item.identifier || d.name.equalsIgnoreCase (item.name))
            {
                targetDesc = d;
                break;
            }
        }
    }

    if (targetDesc.fileOrIdentifier.isEmpty())
    {
        errOut = "[BG-PRESET-601] Plugin file description not cached yet. Run Scan VST Folders first.";
        logDiagnostic ("BG-PRESET-601", "Preset Host Missing Description", errOut, item.name, true);
        return false;
    }

    const double sr = currentSampleRate > 0.0 ? currentSampleRate : 44100.0;
    const int bs = currentBlockSize > 0 ? currentBlockSize : 512;

    std::unique_ptr<juce::AudioPluginInstance> inst = formatManager.createPluginInstance (targetDesc, sr, bs, errOut);
    if (inst == nullptr)
    {
        if (errOut.isEmpty()) errOut = "Failed to instantiate VST3 plugin.";
        logDiagnostic ("BG-PRESET-602", "Preset Host Instantiation Failed",
                       "Could not load local VST3 plugin into BeatGangsta Preset Creator.",
                       item.name + " | " + errOut, true);
        return false;
    }

    inst->setPlayConfigDetails (2, 2, sr, bs);
    inst->prepareToPlay (sr, bs);

    beatgangsta::DiscoveredVstItem enriched = item;
    enriched.vst3Cid32 = item.vst3Cid32.isNotEmpty()
        ? item.vst3Cid32
        : beatgangsta::extractVst3Cid32 (targetDesc, juce::File (targetDesc.fileOrIdentifier));
    enriched.description = targetDesc;

    if (item.presetTemplateB64.isNotEmpty())
    {
        juce::MemoryBlock decoded;
        juce::MemoryOutputStream mos (decoded, false);
        if (juce::Base64::convertFromBase64 (mos, item.presetTemplateB64) && decoded.getSize() > 48)
        {
            // If Steinberg VST3 container, find Comp chunk or feed directly if raw FQ3p
            if (beatgangsta::isRawFfpState (decoded))
            {
                inst->setStateInformation (decoded.getData(), (int) decoded.getSize());
            }
            else if (decoded.getSize() > 48 && std::memcmp (decoded.getData(), "VST3", 4) == 0)
            {
                // Extract Comp chunk from list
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
                            inst->setStateInformation (bytes + cOff, (int) cSize);
                            break;
                        }
                    }
                }
            }
        }
    }

    {
        const juce::ScopedLock sl (presetHostLock);
        if (presetHostPlugin != nullptr)
            presetHostPlugin->releaseResources();
        presetHostPlugin = std::move (inst);
        hostedPresetInfo = enriched;
    }
    return true;
}

void BeatGangstaRackAudioProcessor::closeHostedPluginForPreset()
{
    const juce::ScopedLock sl (presetHostLock);
    if (presetHostPlugin != nullptr)
    {
        presetHostPlugin->releaseResources();
        presetHostPlugin.reset();
    }
    hostedPresetInfo = {};
}

bool BeatGangstaRackAudioProcessor::hasHostedPresetPlugin() const
{
    const juce::ScopedLock sl (presetHostLock);
    return presetHostPlugin != nullptr;
}

beatgangsta::DiscoveredVstItem BeatGangstaRackAudioProcessor::getHostedPresetPluginInfo() const
{
    const juce::ScopedLock sl (presetHostLock);
    return hostedPresetInfo;
}

juce::AudioProcessorEditor* BeatGangstaRackAudioProcessor::createHostedPluginEditor()
{
    const juce::ScopedLock sl (presetHostLock);
    if (presetHostPlugin == nullptr || !presetHostPlugin->hasEditor())
        return nullptr;
    return presetHostPlugin->createEditorIfNeeded();
}

std::vector<beatgangsta::HostedParamSnapshot> BeatGangstaRackAudioProcessor::getHostedParamsSnapshot() const
{
    const juce::ScopedLock sl (presetHostLock);
    std::vector<beatgangsta::HostedParamSnapshot> out;
    if (presetHostPlugin == nullptr) return out;

    const auto& params = presetHostPlugin->getParameters();
    out.reserve ((size_t) juce::jmin (256, params.size()));
    for (int i = 0; i < params.size() && i < 256; ++i)
    {
        auto* p = params[i];
        if (p == nullptr) continue;

        beatgangsta::HostedParamSnapshot s;
        s.index = i;
        if (auto* wid = dynamic_cast<juce::AudioProcessorParameterWithID*> (p))
            s.id = wid->paramID;
        if (s.id.isEmpty())
            s.id = "p" + juce::String (i);
        s.name = p->getName (64);
        s.label = p->getCurrentValueAsText();
        s.value = p->getValue();
        s.defaultValue = p->getDefaultValue();
        s.steps = p->getNumSteps();
        out.push_back (s);
    }
    return out;
}

void BeatGangstaRackAudioProcessor::setHostedParameterNormalized (int paramIndex, float normalizedValue)
{
    const juce::ScopedLock sl (presetHostLock);
    if (presetHostPlugin == nullptr) return;
    const auto& params = presetHostPlugin->getParameters();
    if (paramIndex >= 0 && paramIndex < params.size())
    {
        if (auto* p = params[paramIndex])
            p->setValueNotifyingHost (juce::jlimit (0.0f, 1.0f, normalizedValue));
    }
}

bool BeatGangstaRackAudioProcessor::captureActivePluginPreset (const juce::String& presetName,
                                                               juce::File& outPresetFile,
                                                               juce::String& outTemplateB64,
                                                               juce::var& outParamsJson,
                                                               juce::String& errOut)
{
    const juce::ScopedLock sl (presetHostLock);
    if (presetHostPlugin == nullptr)
    {
        errOut = "[BG-PRESET-603] No VST plugin is currently loaded in Preset Creator.";
        return false;
    }

    juce::MemoryBlock rawState;
    presetHostPlugin->getStateInformation (rawState);
    if (rawState.getSize() == 0)
    {
        errOut = "[BG-PRESET-604] Hosted VST returned empty binary state.";
        return false;
    }

    outParamsJson = buildParamsArrayFromInstance (*presetHostPlugin);

    const bool isFfp = beatgangsta::isRawFfpState (rawState);
    const juce::String ext = isFfp ? ".ffp" : ".vst3preset";
    juce::MemoryBlock fileBytes = isFfp
        ? rawState
        : beatgangsta::buildSteinbergVst3Preset (hostedPresetInfo.vst3Cid32, rawState);

    auto folder = getCapturedPresetsDir().getChildFile (sanitizeFileSegment (hostedPresetInfo.name));
    folder.createDirectory();
    const juce::String cleanPreset = sanitizeFileSegment (presetName.isNotEmpty() ? presetName : "BeatGangsta_Preset");
    outPresetFile = folder.getChildFile (cleanPreset + ext);

    if (!outPresetFile.replaceWithData (fileBytes.getData(), fileBytes.getSize()))
    {
        errOut = "[BG-PRESET-605] Failed writing preset file to disk: " + outPresetFile.getFullPathName();
        return false;
    }

    outTemplateB64 = juce::Base64::toBase64 (fileBytes.getData(), fileBytes.getSize());

    // Update learned schema inside discoveredPlugins too
    {
        const juce::ScopedLock dl (dataLock);
        for (auto& d : discoveredPlugins)
        {
            if (d.canonicalKey == hostedPresetInfo.canonicalKey)
            {
                d.schemaLearned = true;
                d.presetExt = ext;
                if (fileBytes.getSize() <= 1048576)
                    d.presetTemplateB64 = outTemplateB64;
                d.parametersJson = outParamsJson;
                d.parameterCount = presetHostPlugin->getParameters().size();
            }
        }
    }
    saveGearPresetMapJson (getBridgeDataDir().getChildFile ("Gear_Preset_Map.json"), getDiscoveredPlugins());

    beatgangsta::CapturedPresetEntry entry;
    entry.pluginName = hostedPresetInfo.name;
    entry.presetName = cleanPreset;
    entry.vst3Cid32 = hostedPresetInfo.vst3Cid32;
    entry.presetExt = ext;
    entry.paramCount = presetHostPlugin->getParameters().size();
    entry.filePath = outPresetFile.getFullPathName();
    entry.syncedToDrive = false;

    capturedPresets.erase (
        std::remove_if (capturedPresets.begin(), capturedPresets.end(), [&] (const auto& existing)
        {
            return existing.filePath == entry.filePath;
        }),
        capturedPresets.end());
    capturedPresets.insert (capturedPresets.begin(), entry);
    saveCapturedPresetsToDisk();

    return true;
}

std::vector<beatgangsta::CapturedPresetEntry> BeatGangstaRackAudioProcessor::getCapturedPresets() const
{
    const juce::ScopedLock sl (presetHostLock);
    return capturedPresets;
}

void BeatGangstaRackAudioProcessor::markCapturedPresetSynced (const juce::String& filePath)
{
    {
        const juce::ScopedLock sl (presetHostLock);
        for (auto& c : capturedPresets)
        {
            if (c.filePath == filePath)
                c.syncedToDrive = true;
        }
    }
    saveCapturedPresetsToDisk();
}

juce::File BeatGangstaRackAudioProcessor::findIsolatedScannerExecutable()
{
   #if JUCE_WINDOWS
    const juce::String exeName = "BeatGangstaVST3Scanner.exe";
   #else
    const juce::String exeName = "BeatGangstaVST3Scanner";
   #endif

    const auto appFile = juce::File::getSpecialLocation (juce::File::currentApplicationFile);
    const auto exeFile = juce::File::getSpecialLocation (juce::File::currentExecutableFile);

    juce::Array<juce::File> candidates;
    candidates.add (appFile.getSiblingFile (exeName));
    candidates.add (appFile.getParentDirectory().getParentDirectory().getChildFile ("Resources").getChildFile (exeName));
    candidates.add (appFile.getChildFile ("Contents").getChildFile ("Resources").getChildFile (exeName));
    candidates.add (exeFile.getSiblingFile (exeName));
    candidates.add (getBridgeDataDir().getChildFile (exeName));

   #if JUCE_WINDOWS
    auto localPrograms = juce::File::getSpecialLocation (juce::File::userApplicationDataDirectory)
                             .getParentDirectory()
                             .getChildFile ("Local")
                             .getChildFile ("Programs")
                             .getChildFile ("BeatGangsta Rack")
                             .getChildFile (exeName);
    candidates.add (localPrograms);
   #endif

    for (const auto& f : candidates)
    {
        if (f.existsAsFile())
            return f;
    }
    return {};
}

bool BeatGangstaRackAudioProcessor::capturePluginSchemaIsolated (beatgangsta::DiscoveredVstItem& item,
                                                                 const juce::File& presetOutFile,
                                                                 juce::String& errOut,
                                                                 const std::atomic<bool>* cancelFlagPtr)
{
    const auto scannerExe = findIsolatedScannerExecutable();
    if (scannerExe.existsAsFile())
    {
        auto tempDir = getBridgeDataDir().getChildFile ("tmp_jobs");
        tempDir.createDirectory();
        const auto uidTag = juce::String (juce::Time::currentTimeMillis()) + "_" + juce::String (juce::Random::getSystemRandom().nextInt (100000));
        auto reqFile = tempDir.getChildFile ("req_" + uidTag + ".json");
        auto respFile = tempDir.getChildFile ("resp_" + uidTag + ".json");

        auto* reqObj = new juce::DynamicObject();
        reqObj->setProperty ("identifier", item.identifier);
        reqObj->setProperty ("name", item.name);
        reqObj->setProperty ("manufacturer", item.manufacturer);
        reqObj->setProperty ("format", item.format);
        reqObj->setProperty ("uidHex", item.uidHex);
        if (item.description.fileOrIdentifier.isEmpty())
        {
            for (const auto& kd : knownPlugins.getTypes())
            {
                if ((kd.fileOrIdentifier == item.identifier && kd.name.equalsIgnoreCase (item.name))
                    || (item.uidHex.isNotEmpty() && juce::String::toHexString (kd.uniqueId).equalsIgnoreCase (item.uidHex)))
                {
                    item.description = kd;
                    break;
                }
            }
        }
        if (item.description.fileOrIdentifier.isNotEmpty() && item.description.pluginFormatName.isNotEmpty())
        {
            if (auto xml = item.description.createXml())
                reqObj->setProperty ("descriptionXml", xml->toString());
        }
        if (presetOutFile != juce::File())
            reqObj->setProperty ("presetOutPath", presetOutFile.getFullPathName());

        reqFile.replaceWithText (juce::JSON::toString (juce::var (reqObj)));

        juce::ChildProcess child;
        juce::StringArray args;
        args.add (scannerExe.getFullPathName());
        args.add ("--capture-job");
        args.add (reqFile.getFullPathName());
        args.add (respFile.getFullPathName());

        if (child.start (args))
        {
            const auto startMs = juce::Time::getMillisecondCounter();
            const juce::uint32 timeoutMs = 24000;
            bool cancelled = false;
            bool timedOut = false;

            while (child.isRunning())
            {
                if (cancelFlagPtr != nullptr && cancelFlagPtr->load())
                {
                    cancelled = true;
                    child.kill();
                    break;
                }
                if (juce::Time::getMillisecondCounter() - startMs > timeoutMs)
                {
                    timedOut = true;
                    child.kill();
                    break;
                }
                juce::Thread::sleep (50);
            }

            const juce::uint32 exitCode = child.getExitCode();
            auto respParsed = respFile.existsAsFile() ? juce::JSON::parse (respFile) : juce::var();

            reqFile.deleteFile();
            respFile.deleteFile();

            if (cancelled)
            {
                errOut = "Cancelled";
                return false;
            }
            if (timedOut)
            {
                errOut = "Isolated capture timed out after 24s";
                return false;
            }
            if (!respParsed.isObject() || !(bool) respParsed.getProperty ("ok", false))
            {
                const auto workerErr = respParsed.isObject()
                    ? respParsed.getProperty ("error", "").toString()
                    : juce::String ("Worker process crashed (exit code " + juce::String ((int) exitCode) + ")");
                errOut = workerErr.isNotEmpty() ? workerErr : "Isolated capture fault";
                return false;
            }

            auto cid = respParsed.getProperty ("vst3Cid32", "").toString();
            if (cid.length() == 32) item.vst3Cid32 = cid;
            auto ext = respParsed.getProperty ("presetExt", ".vst3preset").toString();
            if (ext.isNotEmpty()) item.presetExt = ext;
            item.parameterCount = (int) respParsed.getProperty ("parameterCount", 0);
            item.parametersJson = respParsed.getProperty ("parameters", juce::var (juce::Array<juce::var>()));
            auto b64 = respParsed.getProperty ("templateB64", "").toString();
            if (b64.isNotEmpty())
                item.presetTemplateB64 = b64;
            item.schemaLearned = true;
            return true;
        }
        reqFile.deleteFile();
        respFile.deleteFile();
    }

    // Fallback (if scanner helper executable is unavailable): run single plugin open->capture->close strictly on the UI message thread
    bool ok = false;
    juce::String localErr;
    auto runInUi = [&]()
    {
        juce::PluginDescription targetDesc = item.description;
        if (targetDesc.fileOrIdentifier.isEmpty())
        {
            for (const auto& d : knownPlugins.getTypes())
            {
                if (d.fileOrIdentifier == item.identifier || d.name.equalsIgnoreCase (item.name))
                {
                    targetDesc = d;
                    break;
                }
            }
        }
        if (targetDesc.fileOrIdentifier.isEmpty())
        {
            localErr = "Plugin description not loaded";
            return;
        }

        if (auto instance = formatManager.createPluginInstance (targetDesc, 44100.0, 512, localErr))
        {
            instance->setPlayConfigDetails (2, 2, 44100.0, 512);
            instance->prepareToPlay (44100.0, 512);
            item.parametersJson = buildParamsArrayFromInstance (*instance);
            item.parameterCount = instance->getParameters().size();
            if (item.vst3Cid32.isEmpty())
                item.vst3Cid32 = beatgangsta::extractVst3Cid32 (targetDesc, juce::File (targetDesc.fileOrIdentifier));

            juce::MemoryBlock rawState;
            instance->getStateInformation (rawState);
            if (rawState.getSize() > 0)
            {
                const bool isFfp = beatgangsta::isRawFfpState (rawState);
                item.presetExt = isFfp ? ".ffp" : ".vst3preset";
                juce::MemoryBlock wrapped = isFfp
                    ? rawState
                    : beatgangsta::buildSteinbergVst3Preset (item.vst3Cid32, rawState);
                if (wrapped.getSize() <= 6291456)
                    item.presetTemplateB64 = juce::Base64::toBase64 (wrapped.getData(), wrapped.getSize());
                if (presetOutFile != juce::File() && wrapped.getSize() > 0)
                {
                    auto target = presetOutFile.withFileExtension (item.presetExt);
                    target.getParentDirectory().createDirectory();
                    target.replaceWithData (wrapped.getData(), wrapped.getSize());
                }
            }
            instance->releaseResources();
            instance.reset();
            item.schemaLearned = true;
            ok = true;
        }
    };

    if (juce::MessageManager::getInstance()->isThisTheMessageThread())
    {
        runInUi();
    }
    else
    {
        juce::WaitableEvent done;
        juce::MessageManager::callAsync ([&]()
        {
            runInUi();
            done.signal();
        });
        done.wait (20000);
    }

    errOut = localErr;
    return ok;
}

void BeatGangstaRackAudioProcessor::updateDiscoveredPluginSchema (const beatgangsta::DiscoveredVstItem& updated)
{
    {
        const juce::ScopedLock sl (dataLock);
        for (auto& d : discoveredPlugins)
        {
            if (d.canonicalKey == updated.canonicalKey || (updated.identifier.isNotEmpty() && d.identifier == updated.identifier && d.name == updated.name))
            {
                if (updated.vst3Cid32.isNotEmpty()) d.vst3Cid32 = updated.vst3Cid32;
                if (updated.presetExt.isNotEmpty()) d.presetExt = updated.presetExt;
                if (updated.parameterCount > 0) d.parameterCount = updated.parameterCount;
                if (updated.parametersJson.isArray() && updated.parametersJson.getArray()->size() > 0)
                    d.parametersJson = updated.parametersJson;
                if (updated.presetTemplateB64.isNotEmpty())
                    d.presetTemplateB64 = updated.presetTemplateB64;
                if (updated.schemaLearned)
                    d.schemaLearned = true;
            }
        }
    }
    saveGearPresetMapJson (getBridgeDataDir().getChildFile ("Gear_Preset_Map.json"), getDiscoveredPlugins());
}

void BeatGangstaRackAudioProcessor::recordCapturedPresetEntry (const beatgangsta::DiscoveredVstItem& item,
                                                                 const juce::String& presetName,
                                                                 const juce::File& presetFile,
                                                                 int paramCount,
                                                                 const juce::String& ext,
                                                                 bool syncedToDrive)
{
    beatgangsta::CapturedPresetEntry entry;
    entry.pluginName = item.name;
    entry.presetName = presetName;
    entry.vst3Cid32 = item.vst3Cid32;
    entry.presetExt = ext.isNotEmpty() ? ext : ".vst3preset";
    entry.paramCount = paramCount;
    entry.filePath = presetFile.getFullPathName();
    entry.syncedToDrive = syncedToDrive;

    {
        const juce::ScopedLock sl (presetHostLock);
        capturedPresets.erase (
            std::remove_if (capturedPresets.begin(), capturedPresets.end(), [&] (const auto& existing)
            {
                return existing.filePath == entry.filePath;
            }),
            capturedPresets.end());
        capturedPresets.insert (capturedPresets.begin(), entry);
    }
    saveCapturedPresetsToDisk();
}

bool BeatGangstaRackAudioProcessor::exportChainPresetsIsolated (const juce::File& chainFile,
                                                                const juce::File& outFolder,
                                                                int& outExportedCount,
                                                                juce::String& statusOut)
{
    outExportedCount = 0;
    auto parsed = juce::JSON::parse (chainFile);
    if (!parsed.isObject())
    {
        statusOut = "[BG-CHAIN-501] Invalid .bgchain JSON file.";
        return false;
    }

    auto slotsVar = parsed.getProperty ("slots", juce::var());
    if (!slotsVar.isArray() || slotsVar.getArray()->isEmpty())
    {
        statusOut = "[BG-CHAIN-501] .bgchain contains no plugin slots.";
        return false;
    }

    outFolder.createDirectory();
    const auto scannerExe = findIsolatedScannerExecutable();
    const auto allKnown = knownPlugins.getTypes();
    const auto disc = getDiscoveredPlugins();

    int slotIdx = 0;
    for (const auto& slotVar : *slotsVar.getArray())
    {
        ++slotIdx;
        const juce::String targetPlugin = slotVar.getProperty ("pluginName", "").toString();
        const juce::String targetCid    = slotVar.getProperty ("vst3Cid", "").toString().trim().toUpperCase();
        if (targetPlugin.isEmpty()) continue;

        const juce::PluginDescription* matchedDesc = nullptr;
        for (const auto& d : allKnown)
        {
            if (targetCid.length() == 32 && beatgangsta::extractVst3Cid32 (d, juce::File (d.fileOrIdentifier)) == targetCid)
            {
                matchedDesc = &d;
                break;
            }
            if (d.name.equalsIgnoreCase (targetPlugin) || d.name.containsIgnoreCase (targetPlugin) || targetPlugin.containsIgnoreCase (d.name))
            {
                matchedDesc = &d;
                break;
            }
        }
        if (matchedDesc == nullptr)
            continue;

        juce::String tmplB64 = slotVar.getProperty ("templateB64", "").toString();
        if (tmplB64.isEmpty())
        {
            for (const auto& dp : disc)
            {
                if (dp.name.equalsIgnoreCase (matchedDesc->name) && dp.presetTemplateB64.isNotEmpty())
                {
                    tmplB64 = dp.presetTemplateB64;
                    break;
                }
            }
        }

        const auto outBase = outFolder.getChildFile (juce::String (slotIdx).paddedLeft ('0', 2) + "_" + sanitizeFileSegment (targetPlugin) + ".vst3preset");

        if (scannerExe.existsAsFile())
        {
            auto tempDir = getBridgeDataDir().getChildFile ("tmp_jobs");
            tempDir.createDirectory();
            const auto uidTag = juce::String (juce::Time::currentTimeMillis()) + "_" + juce::String (slotIdx);
            auto reqFile = tempDir.getChildFile ("chain_req_" + uidTag + ".json");
            auto respFile = tempDir.getChildFile ("chain_resp_" + uidTag + ".json");

            auto* reqObj = new juce::DynamicObject();
            reqObj->setProperty ("identifier", matchedDesc->fileOrIdentifier);
            reqObj->setProperty ("name", matchedDesc->name);
            if (matchedDesc->fileOrIdentifier.isNotEmpty() && matchedDesc->pluginFormatName.isNotEmpty())
            {
                if (auto xml = matchedDesc->createXml())
                    reqObj->setProperty ("descriptionXml", xml->toString());
            }
            if (tmplB64.isNotEmpty())
                reqObj->setProperty ("templateB64", tmplB64);
            reqObj->setProperty ("applyParameters", slotVar.getProperty ("parameters", juce::var()));
            reqObj->setProperty ("presetOutPath", outBase.getFullPathName());
            reqFile.replaceWithText (juce::JSON::toString (juce::var (reqObj)));

            juce::ChildProcess child;
            juce::StringArray args;
            args.add (scannerExe.getFullPathName());
            args.add ("--capture-job");
            args.add (reqFile.getFullPathName());
            args.add (respFile.getFullPathName());

            if (child.start (args))
            {
                const auto t0 = juce::Time::getMillisecondCounter();
                while (child.isRunning() && juce::Time::getMillisecondCounter() - t0 < 20000)
                    juce::Thread::sleep (40);
                if (child.isRunning())
                    child.kill();

                auto resp = respFile.existsAsFile() ? juce::JSON::parse (respFile) : juce::var();
                if (resp.isObject() && (bool) resp.getProperty ("ok", false))
                    ++outExportedCount;
            }
            reqFile.deleteFile();
            respFile.deleteFile();
        }
    }

    statusOut = "Rendered " + juce::String (outExportedCount) + " dialed native preset(s) into " + outFolder.getFullPathName();
    return outExportedCount > 0;
}

void BeatGangstaRackAudioProcessor::loadCapturedPresetsFromDisk()
{
    auto file = getCapturedPresetsDir().getChildFile ("captured_presets.json");
    if (!file.existsAsFile()) return;
    auto parsed = juce::JSON::parse (file);
    if (!parsed.isArray()) return;

    const juce::ScopedLock sl (presetHostLock);
    capturedPresets.clear();
    for (const auto& entry : *parsed.getArray())
    {
        beatgangsta::CapturedPresetEntry c;
        c.pluginName = entry.getProperty ("pluginName", "").toString();
        c.presetName = entry.getProperty ("presetName", "").toString();
        c.vst3Cid32 = entry.getProperty ("vst3Cid32", "").toString();
        c.presetExt = entry.getProperty ("presetExt", ".vst3preset").toString();
        c.paramCount = (int) entry.getProperty ("paramCount", 0);
        c.filePath = entry.getProperty ("filePath", "").toString();
        c.syncedToDrive = (bool) entry.getProperty ("syncedToDrive", false);
        if (c.presetName.isNotEmpty() && juce::File (c.filePath).existsAsFile())
            capturedPresets.push_back (c);
    }
}

void BeatGangstaRackAudioProcessor::saveCapturedPresetsToDisk() const
{
    auto file = getCapturedPresetsDir().getChildFile ("captured_presets.json");
    const juce::ScopedLock sl (presetHostLock);
    juce::Array<juce::var> arr;
    for (const auto& c : capturedPresets)
    {
        auto* o = new juce::DynamicObject();
        o->setProperty ("pluginName", c.pluginName);
        o->setProperty ("presetName", c.presetName);
        o->setProperty ("vst3Cid32", c.vst3Cid32);
        o->setProperty ("presetExt", c.presetExt);
        o->setProperty ("paramCount", c.paramCount);
        o->setProperty ("filePath", c.filePath);
        o->setProperty ("syncedToDrive", c.syncedToDrive);
        arr.add (juce::var (o));
    }
    file.replaceWithText (juce::JSON::toString (juce::var (arr)));
}

// ============================================================================
// .bgchain Host Chain Loader (matches CID + templateB64 + params)
// ============================================================================
bool BeatGangstaRackAudioProcessor::loadBgChainFile (const juce::File& chainFile, juce::String& statusOut)
{
    auto parsed = juce::JSON::parse (chainFile);
    if (!parsed.isObject())
    {
        statusOut = "[BG-CHAIN-501] Invalid .bgchain JSON file.";
        logDiagnostic ("BG-CHAIN-501", "Invalid .bgchain File",
                       "The selected .bgchain file is corrupted or not valid BeatGangsta JSON.",
                       chainFile.getFullPathName(), true);
        return false;
    }

    auto* rootObj = parsed.getDynamicObject();
    auto slotsVar = rootObj->getProperty ("slots");
    if (!slotsVar.isArray())
    {
        statusOut = "[BG-CHAIN-501] Missing 'slots' array inside .bgchain.";
        logDiagnostic ("BG-CHAIN-501", "Missing Chain Slots",
                       "The .bgchain file does not contain any plugin slots.",
                       chainFile.getFullPathName(), true);
        return false;
    }

    juce::OwnedArray<juce::AudioPluginInstance> nextPlugins;
    std::vector<beatgangsta::RackSlotInfo> nextInfo;

    for (const auto& slotVar : *slotsVar.getArray())
    {
        const juce::String targetPlugin = slotVar.getProperty ("pluginName", "").toString();
        const juce::String targetCid    = slotVar.getProperty ("vst3Cid", "").toString().trim().toUpperCase();
        if (targetPlugin.isEmpty()) continue;

        const juce::PluginDescription* matchedDesc = nullptr;
        for (const auto& desc : knownPlugins.getTypes())
        {
            if (targetCid.length() == 32)
            {
                if (beatgangsta::extractVst3Cid32 (desc, juce::File (desc.fileOrIdentifier)) == targetCid)
                {
                    matchedDesc = &desc;
                    break;
                }
            }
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

                auto tmplB64 = slotVar.getProperty ("templateB64", "").toString();
                if (tmplB64.isNotEmpty())
                {
                    juce::MemoryBlock raw;
                    juce::MemoryOutputStream mos (raw, false);
                    if (juce::Base64::convertFromBase64 (mos, tmplB64) && raw.getSize() > 4)
                        instance->setStateInformation (raw.getData(), (int) raw.getSize());
                }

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
            else if (err.isNotEmpty())
            {
                logDiagnostic ("BG-CHAIN-502", "Could Not Instantiate Chain Plugin",
                               "Matched local VST3 failed to initialize inside Rack Chain.",
                               targetPlugin + ": " + err, true);
            }
        }
        nextInfo.push_back (info);
    }

    {
        const juce::ScopedLock sl (chainLock);
        hostedPlugins.swapWith (nextPlugins);
        rackSlots = std::move (nextInfo);
        lastChainTitle = parsed.getProperty ("sessionTitle", chainFile.getFileNameWithoutExtension()).toString();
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
        root->setProperty ("theme", beatgangsta::vstThemeToKey (sessionState.theme));
    }
    juce::MemoryOutputStream stream (destData, false);
    stream.writeText (juce::JSON::toString (juce::var (root)), false, false, nullptr);
}

void BeatGangstaRackAudioProcessor::setStateInformation (const void* data, int sizeInBytes)
{
    auto text = juce::String::fromUTF8 (static_cast<const char*> (data), sizeInBytes);
    auto parsed = juce::JSON::parse (text);
    if (parsed.isObject())
    {
        {
            const juce::ScopedLock sl (chainLock);
            lastChainTitle = parsed.getProperty ("lastChainTitle", "Restored").toString();
        }
        auto tok = parsed.getProperty ("vstToken", "").toString();
        auto url = parsed.getProperty ("serverUrl", "").toString();
        auto th  = parsed.getProperty ("theme", "").toString();
        if (tok.isNotEmpty() || url.isNotEmpty() || th.isNotEmpty())
        {
            const juce::ScopedLock dl (dataLock);
            if (url.isNotEmpty()) sessionState.serverUrl = url;
            if (tok.isNotEmpty()) sessionState.vstToken = tok;
            auto em = parsed.getProperty ("userEmail", "").toString();
            if (em.isNotEmpty()) sessionState.userEmail = em;
            if (th.isNotEmpty()) sessionState.theme = beatgangsta::vstThemeFromKey (th);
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
