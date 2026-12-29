#pragma once
#include <juce_audio_formats/juce_audio_formats.h>
#include <juce_core/juce_core.h>
#include <cmath>
#include <vector>

namespace beatgangsta
{

struct OneShotAnalysisResult
{
    bool isOneShot = false;
    juce::String rejectionReason;
    double durationSeconds = 0.0;
    double fundamentalHz = 0.0;
    juce::String detectedKey { "Atonal / Transient" };
    int centsDetune = 0;
    double punchFrequencyHz = 100.0;
    double attackMs = 5.0;
    double decayMs = 150.0;
    double peakDb = -1.0;
    double spectralCentroidHz = 2000.0;
    int brightnessScore = 50;
    int dynamicsScore = 50;
    int spaceScore = 50;
    juce::String inferredCategory { "percs" };
};

inline juce::String frequencyToNoteLabel (double freq, int& outCents)
{
    if (freq < 16.0)
    {
        outCents = 0;
        return "Atonal / Low Sub";
    }
    static const char* noteNames[] = { "C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B" };
    const double midi = 69.0 + 12.0 * std::log2 (freq / 440.0);
    const int roundedMidi = (int) std::round (midi);
    const int noteIndex = ((roundedMidi % 12) + 12) % 12;
    const int octave = (int) std::floor ((double) roundedMidi / 12.0) - 1;
    outCents = (int) std::round ((midi - (double) roundedMidi) * 100.0);
    return juce::String (noteNames[noteIndex]) + juce::String (octave);
}

inline juce::String inferOneShotCategory (
    const juce::String& fileName,
    double spectralCentroidHz,
    double fundamentalHz,
    double punchFrequencyHz,
    double attackMs,
    double decayMs,
    double durationSeconds)
{
    const auto text = fileName.toLowerCase();

    if (text.contains ("808") || text.contains ("sub_bass") || text.contains ("subbass") || (text.contains ("bass") && !text.contains ("synth")))
        return "808s";

    if (text.contains ("open_hat") || text.contains ("openhat") || text.contains ("open hat")
        || text.contains ("op_hat") || text.contains ("ophat") || text.contains ("_oh_")
        || text.endsWith ("_oh") || text.contains ("hat_open") || (text.contains ("open") && text.contains ("hat")))
        return "open_hats";

    if (text.contains ("closed_hat") || text.contains ("closedhat") || text.contains ("closed hat")
        || text.contains ("cl_hat") || text.contains ("clhat") || text.contains ("_ch_")
        || text.endsWith ("_ch") || text.contains ("hat_closed") || (text.contains ("closed") && text.contains ("hat")))
        return "closed_hats";

    if (text.contains ("crash") || text.contains ("ride") || text.contains ("splash") || text.contains ("china") || text.contains ("cymbal"))
        return "cymbals";

    if (text.contains ("kick") || text.contains ("bd_") || text.contains ("_bd") || text.contains ("bassdrum"))
        return "kicks";

    if (text.contains ("clap") || text.contains ("clp") || text.contains ("snap"))
        return "claps";

    if (text.contains ("snare") || text.contains ("snr") || text.contains ("rimshot") || text.contains ("sidestick"))
        return "snares";

    if (text.contains ("tom") || text.contains ("floor"))
        return "toms";

    if (text.contains ("vox") || text.contains ("vocal") || text.contains ("chant") || text.contains ("grunt") || text.contains ("chop"))
        return "vox";

    if (text.contains ("fx") || text.contains ("sweep") || text.contains ("laser") || text.contains ("riser")
        || text.contains ("impact") || text.contains ("drop") || text.contains ("stab"))
        return "fx";

    if (text.contains ("perc") || text.contains ("shaker") || text.contains ("tamb") || text.contains ("bongo")
        || text.contains ("conga") || text.contains ("cowbell") || text.contains ("woodblock") || text.contains ("maraca"))
        return "percs";

    if (text.contains ("hat") || text.contains ("hh"))
        return (decayMs < 140.0 && durationSeconds < 0.5) ? "closed_hats" : "open_hats";

    if (spectralCentroidHz >= 3200.0)
    {
        if (decayMs < 140.0 && durationSeconds < 0.45) return "closed_hats";
        if (decayMs < 1200.0 && durationSeconds < 1.8) return "open_hats";
        return "cymbals";
    }

    if (spectralCentroidHz < 350.0)
    {
        if ((decayMs > 600.0 || durationSeconds > 1.0) && fundamentalHz > 0.0 && fundamentalHz < 100.0)
            return "808s";
        return "kicks";
    }

    if (punchFrequencyHz >= 140.0 && punchFrequencyHz <= 320.0 && attackMs <= 15.0)
        return "snares";
    if (punchFrequencyHz > 320.0 && punchFrequencyHz < 2500.0 && attackMs <= 25.0)
        return "claps";
    if (fundamentalHz >= 70.0 && fundamentalHz <= 260.0 && decayMs > 250.0)
        return "toms";

    return "percs";
}

/**
 * Mirrors BeatGangsta Web Vault analyzeOneShotAudio exactly:
 * Enforces strictly isolated single-hit one-shots (rejects loops, rhythmic grooves, stems, and sub-20ms blanks).
 */
inline OneShotAnalysisResult analyzeAudioFileForVault (const juce::File& file, juce::AudioFormatManager& formatManager)
{
    OneShotAnalysisResult res;
    std::unique_ptr<juce::AudioFormatReader> reader (formatManager.createReaderFor (file));
    if (reader == nullptr)
    {
        res.rejectionReason = "Unsupported or unreadable audio file format.";
        return res;
    }

    const double sampleRate = reader->sampleRate > 0 ? reader->sampleRate : 44100.0;
    const juce::int64 totalSamples = reader->lengthInSamples;
    const double duration = (double) totalSamples / sampleRate;
    res.durationSeconds = std::round (duration * 100.0) / 100.0;

    if (duration < 0.02)
    {
        res.rejectionReason = "File rejected: Too short (<20ms) to be a valid drum sample.";
        return res;
    }
    if (duration > 20.0)
    {
        res.rejectionReason = "File rejected: Duration is " + juce::String (duration, 1)
                            + "s (exceeds 20.0s one-shot ceiling). Stems/loops cannot be uploaded.";
        return res;
    }

    const int numSamplesToRead = (int) juce::jmin<juce::int64> (totalSamples, (juce::int64) (sampleRate * 20.5));
    juce::AudioBuffer<float> buf (1, numSamplesToRead);
    reader->read (&buf, 0, numSamplesToRead, 0, true, false);
    const float* ch = buf.getReadPointer (0);

    // 1. 30ms RMS Energy Windows for One-Shot vs Rhythmic Loop discrimination
    const int windowSize = juce::jmax (1, (int) std::floor (sampleRate * 0.03));
    const int numWindows = numSamplesToRead / windowSize;
    std::vector<double> energies ((size_t) numWindows, 0.0);
    double maxEnergy = 0.0;

    for (int i = 0; i < numWindows; ++i)
    {
        double sumSq = 0.0;
        const int start = i * windowSize;
        for (int j = 0; j < windowSize; ++j)
        {
            const double v = (double) ch[start + j];
            sumSq += v * v;
        }
        const double rms = std::sqrt (sumSq / (double) windowSize);
        energies[(size_t) i] = rms;
        if (rms > maxEnergy) maxEnergy = rms;
    }

    if (maxEnergy > 1e-4 && numWindows > 3)
    {
        const double hitThreshold = maxEnergy * 0.35;
        const double valleyThreshold = maxEnergy * 0.15;
        int distinctHits = 0;
        bool inValley = false;
        int lastHitIdx = -20;
        const int minHitFrames = juce::jmax (1, (int) std::floor (0.12 / 0.03));

        for (int i = 0; i < numWindows; ++i)
        {
            const double e = energies[(size_t) i];
            if (e < valleyThreshold) inValley = true;
            if (e > hitThreshold && inValley && (i - lastHitIdx) >= minHitFrames)
            {
                const bool isPeak = (i == 0 || e >= energies[(size_t) (i - 1)])
                                 && (i == numWindows - 1 || e >= energies[(size_t) (i + 1)]);
                if (isPeak)
                {
                    ++distinctHits;
                    lastHitIdx = i;
                    inValley = false;
                }
            }
        }

        if (distinctHits >= 3)
        {
            res.rejectionReason = "Loop detected: " + juce::String (distinctHits)
                                + " distinct rhythmic beats across " + juce::String (duration, 1)
                                + "s. Drum Vault only accepts isolated one-shots.";
            return res;
        }

        if (duration >= 1.5 && distinctHits >= 2)
        {
            const int minLag = (int) std::floor (0.27 / 0.03);
            const int maxLag = juce::jmin (numWindows / 2, (int) std::floor (1.2 / 0.03));
            std::vector<double> flux ((size_t) numWindows, 0.0);
            for (int i = 1; i < numWindows; ++i)
            {
                const double diff = energies[(size_t) i] - energies[(size_t) (i - 1)];
                flux[(size_t) i] = diff > 0.0 ? diff : 0.0;
            }

            double maxCorr = 0.0;
            for (int lag = minLag; lag <= maxLag; ++lag)
            {
                double sum = 0.0, n1 = 0.0, n2 = 0.0;
                const int cmpLen = numWindows - lag;
                for (int i = 0; i < cmpLen; ++i)
                {
                    const double a = flux[(size_t) i];
                    const double b = flux[(size_t) (i + lag)];
                    sum += a * b;
                    n1 += a * a;
                    n2 += b * b;
                }
                const double denom = std::sqrt (n1 * n2);
                if (denom > 1e-5)
                {
                    const double corr = sum / denom;
                    if (corr > maxCorr) maxCorr = corr;
                }
            }

            if (maxCorr > 0.55)
            {
                res.rejectionReason = "Loop detected: Repeating tempo groove ("
                                    + juce::String ((int) std::round (maxCorr * 100.0))
                                    + "% autocorrelation). Drum Vault only accepts isolated one-shots.";
                return res;
            }
        }
    }

    // 2. Acoustic metrics
    double peakAbs = 0.0;
    int peakIndex = 0;
    for (int i = 0; i < numSamplesToRead; ++i)
    {
        const double a = std::abs ((double) ch[i]);
        if (a > peakAbs)
        {
            peakAbs = a;
            peakIndex = i;
        }
    }
    res.peakDb = peakAbs > 0.0 ? juce::jmax (-96.0, std::round (20.0 * std::log10 (peakAbs) * 10.0) / 10.0) : -96.0;
    res.attackMs = std::round (((double) peakIndex / sampleRate) * 1000.0 * 10.0) / 10.0;

    const double decayThresh = peakAbs * 0.1;
    int decayIndex = numSamplesToRead - 1;
    for (int i = peakIndex; i < numSamplesToRead; ++i)
    {
        if (std::abs ((double) ch[i]) < decayThresh)
        {
            bool stayedLow = true;
            const int checkWin = juce::jmin (numSamplesToRead, i + (int) std::floor (sampleRate * 0.01));
            for (int k = i; k < checkWin; ++k)
            {
                if (std::abs ((double) ch[k]) > decayThresh * 1.5)
                {
                    stayedLow = false;
                    break;
                }
            }
            if (stayedLow)
            {
                decayIndex = i;
                break;
            }
        }
    }
    res.decayMs = std::round (((double) (decayIndex - peakIndex) / sampleRate) * 1000.0 * 10.0) / 10.0;

    // 3. Fundamental Pitch via autocorrelation (25Hz..950Hz)
    const int minPeriod = juce::jmax (1, (int) std::floor (sampleRate / 950.0));
    const int maxPeriod = juce::jmax (minPeriod + 1, (int) std::floor (sampleRate / 25.0));
    const int sliceStart = juce::jmin (peakIndex, (int) std::floor (sampleRate * 0.05));
    const int sliceLen = juce::jmin (numSamplesToRead - sliceStart, (int) std::floor (sampleRate * 0.3));

    double bestCorr = -1.0;
    int bestPeriod = -1;
    if (sliceLen > maxPeriod)
    {
        for (int lag = minPeriod; lag <= maxPeriod; ++lag)
        {
            double sum = 0.0, n1 = 0.0, n2 = 0.0;
            const int cmpLen = sliceLen - lag;
            for (int i = 0; i < cmpLen; ++i)
            {
                const double a = (double) ch[sliceStart + i];
                const double b = (double) ch[sliceStart + i + lag];
                sum += a * b;
                n1 += a * a;
                n2 += b * b;
            }
            const double denom = std::sqrt (n1 * n2);
            const double corr = denom > 0.0 ? sum / denom : 0.0;
            if (corr > bestCorr)
            {
                bestCorr = corr;
                bestPeriod = lag;
            }
        }
    }

    if (bestCorr > 0.55 && bestPeriod > 0)
    {
        res.fundamentalHz = std::round ((sampleRate / (double) bestPeriod) * 10.0) / 10.0;
        res.detectedKey = frequencyToNoteLabel (res.fundamentalHz, res.centsDetune);
    }

    // 4. Spectral Centroid & Punch Peak Frequency via 1024-pt DFT
    constexpr int fftSize = 1024;
    std::vector<double> fftBuf ((size_t) fftSize, 0.0);
    const int fftStart = juce::jmax (0, peakIndex - fftSize / 4);
    for (int i = 0; i < fftSize && fftStart + i < numSamplesToRead; ++i)
        fftBuf[(size_t) i] = (double) ch[fftStart + i];

    double maxMag = 0.0;
    res.punchFrequencyHz = res.fundamentalHz > 0.0 ? res.fundamentalHz : 120.0;
    double sumWeighted = 0.0, sumMag = 0.0;
    const int maxBin = juce::jmin (fftSize / 2, (int) std::floor ((16000.0 / sampleRate) * fftSize));
    const double twoPiOverN = (2.0 * 3.14159265358979323846) / (double) fftSize;

    for (int k = 1; k < maxBin; ++k)
    {
        double real = 0.0, imag = 0.0;
        for (int n = 0; n < fftSize; ++n)
        {
            const double angle = twoPiOverN * (double) k * (double) n;
            real += fftBuf[(size_t) n] * std::cos (angle);
            imag -= fftBuf[(size_t) n] * std::sin (angle);
        }
        const double mag = real * real + imag * imag;
        const double freq = std::round (((double) k * sampleRate) / (double) fftSize);
        const double amp = std::sqrt (mag);
        sumWeighted += freq * amp;
        sumMag += amp;
        if (mag > maxMag)
        {
            maxMag = mag;
            res.punchFrequencyHz = freq;
        }
    }

    res.spectralCentroidHz = sumMag > 0.0 ? std::round (sumWeighted / sumMag) : 1200.0;
    res.brightnessScore = juce::jlimit (0, 100, (int) std::round (
        ((std::log10 (juce::jmax (50.0, res.spectralCentroidHz)) - std::log10 (50.0))
         / (std::log10 (12000.0) - std::log10 (50.0))) * 100.0));
    const int attackBonus = res.attackMs <= 5.0 ? 30 : (res.attackMs <= 15.0 ? 20 : 5);
    const double crest = peakAbs / juce::jmax (1e-4, maxEnergy);
    res.dynamicsScore = juce::jlimit (0, 100, (int) std::round (juce::jmin (70.0, crest * 10.0) + attackBonus));
    res.spaceScore = juce::jlimit (0, 100, (int) std::round (
        ((std::log10 (juce::jmax (20.0, res.decayMs)) - std::log10 (20.0))
         / (std::log10 (3000.0) - std::log10 (20.0))) * 100.0));

    res.inferredCategory = inferOneShotCategory (
        file.getFileName(),
        res.spectralCentroidHz,
        res.fundamentalHz,
        res.punchFrequencyHz,
        res.attackMs,
        res.decayMs,
        res.durationSeconds);
    res.isOneShot = true;
    return res;
}

} // namespace beatgangsta
