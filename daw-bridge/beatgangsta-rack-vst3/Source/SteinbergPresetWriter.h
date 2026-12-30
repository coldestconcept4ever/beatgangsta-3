#pragma once
#include <juce_core/juce_core.h>
#include <juce_audio_processors/juce_audio_processors.h>

namespace beatgangsta
{

inline juce::String extractVst3Cid32 (const juce::PluginDescription& desc, const juce::File& vst3Entry)
{
    if (vst3Entry.isDirectory())
    {
        auto modJson = vst3Entry.getChildFile ("Contents")
                                .getChildFile ("Resources")
                                .getChildFile ("moduleinfo.json");
        if (modJson.existsAsFile())
        {
            auto parsed = juce::JSON::parse (modJson);
            auto classesVar = parsed.getProperty ("Classes", juce::var());
            if (classesVar.isArray())
            {
                for (const auto& cls : *classesVar.getArray())
                {
                    auto cName = cls.getProperty ("Name", "").toString();
                    auto cid = cls.getProperty ("CID", "").toString().trim().toUpperCase();
                    if (cid.length() == 32 && (cName.equalsIgnoreCase (desc.name) || classesVar.getArray()->size() == 1))
                        return cid;
                }
                if (classesVar.getArray()->size() > 0)
                {
                    auto cid = (*classesVar.getArray())[0].getProperty ("CID", "").toString().trim().toUpperCase();
                    if (cid.length() == 32)
                        return cid;
                }
            }
        }
    }

    // Fallback deterministic 32-char hex string from JUCE uniqueId + plugin name
    auto hexUid = juce::String::toHexString (desc.uniqueId).toUpperCase().paddedLeft ('0', 8);
    auto nameHex = juce::String::toHexString (desc.name.hashCode64()).toUpperCase().paddedLeft ('0', 16);
    auto vendHex = juce::String::toHexString (desc.manufacturerName.hashCode()).toUpperCase().paddedLeft ('0', 8);
    return (hexUid + vendHex + nameHex).substring (0, 32).paddedRight ('0', 32);
}

inline bool isRawFfpState (const juce::MemoryBlock& compData)
{
    if (compData.getSize() < 8)
        return false;
    const auto* bytes = static_cast<const unsigned char*> (compData.getData());
    return bytes[0] == 'F' && bytes[1] == 'Q' && bytes[2] == '3' && bytes[3] == 'p';
}

inline juce::MemoryBlock buildSteinbergVst3Preset (const juce::String& cid32,
                                                  const juce::MemoryBlock& compData,
                                                  const juce::MemoryBlock& contData = {})
{
    const auto paddedCid = cid32.trim().toUpperCase().paddedRight ('0', 32).substring (0, 32);

    juce::String xml;
    xml << "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\r\n"
        << "<MetaInfo>\r\n"
        << "\t<Attribute id=\"VST3UniqueID\" value=\"" << paddedCid << "\" type=\"string\"/>\r\n"
        << "</MetaInfo>\r\n";

    juce::MemoryBlock infoBytes;
    const unsigned char bom[3] = { 0xEF, 0xBB, 0xBF };
    infoBytes.append (bom, 3);
    infoBytes.append (xml.toRawUTF8(), strlen (xml.toRawUTF8()));

    const juce::uint64 headerSize = 48; // 'VST3' + ver(4) + cid(32) + listOffset(8)
    const juce::uint64 compOffset = headerSize;
    const juce::uint64 compSize   = (juce::uint64) compData.getSize();
    const bool hasCont            = contData.getSize() > 0;
    const juce::uint64 contOffset = compOffset + compSize;
    const juce::uint64 contSize   = (juce::uint64) contData.getSize();
    const juce::uint64 infoOffset = contOffset + contSize;
    const juce::uint64 infoSize   = (juce::uint64) infoBytes.getSize();
    const juce::uint64 listOffset = infoOffset + infoSize;
    const juce::uint32 entryCount = hasCont ? 3u : 2u;

    juce::MemoryOutputStream out;
    out.write ("VST3", 4);
    out.writeInt (1); // LE uint32 version = 1
    out.write (paddedCid.toRawUTF8(), 32);
    out.writeInt64 ((juce::int64) listOffset);

    if (compSize > 0)
        out.write (compData.getData(), (size_t) compSize);
    if (hasCont)
        out.write (contData.getData(), (size_t) contSize);
    out.write (infoBytes.getData(), (size_t) infoSize);

    out.write ("List", 4);
    out.writeInt ((juce::int32) entryCount);

    out.write ("Comp", 4);
    out.writeInt64 ((juce::int64) compOffset);
    out.writeInt64 ((juce::int64) compSize);

    if (hasCont)
    {
        out.write ("Cont", 4);
        out.writeInt64 ((juce::int64) contOffset);
        out.writeInt64 ((juce::int64) contSize);
    }

    out.write ("Info", 4);
    out.writeInt64 ((juce::int64) infoOffset);
    out.writeInt64 ((juce::int64) infoSize);

    return out.getMemoryBlock();
}

} // namespace beatgangsta
