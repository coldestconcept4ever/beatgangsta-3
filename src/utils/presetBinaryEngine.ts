import type { BeatRecipe, MixCritique, PresetCapabilityTier, PluginPresetSchemaRecord } from '../types';

export interface ProQ3BandSpec {
  enabled: boolean;
  hz: number;
  gainDb?: number;
  dynRangeDb?: number;
  q?: number;
  shape?: 'Bell' | 'LowShelf' | 'LowCut' | 'HighShelf' | 'HighCut' | 'Notch' | 'BandPass' | 'TiltShelf' | 'FlatTilt';
  slope?: '6dB' | '12dB' | '18dB' | '24dB' | '30dB' | '36dB' | '48dB' | '72dB' | '96dB' | 'Brickwall';
  placement?: 'Left' | 'Right' | 'Stereo' | 'Mid' | 'Side';
}

const PROQ3_SHAPES: Record<NonNullable<ProQ3BandSpec['shape']>, number> = {
  Bell: 0,
  LowShelf: 1,
  LowCut: 2,
  HighShelf: 3,
  HighCut: 4,
  Notch: 5,
  BandPass: 6,
  TiltShelf: 7,
  FlatTilt: 8,
};

const PROQ3_SLOPES: Record<NonNullable<ProQ3BandSpec['slope']>, number> = {
  '6dB': 0,
  '12dB': 1,
  '18dB': 2,
  '24dB': 3,
  '30dB': 4,
  '36dB': 5,
  '48dB': 6,
  '72dB': 7,
  '96dB': 8,
  Brickwall: 9,
};

const PROQ3_PLACEMENTS: Record<NonNullable<ProQ3BandSpec['placement']>, number> = {
  Left: 0,
  Right: 1,
  Stereo: 2,
  Mid: 3,
  Side: 4,
};

/**
 * Encodes a valid FabFilter Pro-Q 3 (.ffp) binary preset using the verified FQ3p v4 1444-byte layout.
 */
export function encodeProQ3Ffp(
  bands: ProQ3BandSpec[],
  processingMode: 'ZeroLatency' | 'NaturalPhase' | 'LinearPhase' = 'NaturalPhase'
): Uint8Array {
  const buf = new ArrayBuffer(1444);
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);

  // Header: 'FQ3p', version=4, floatCount=358
  bytes[0] = 0x46; // F
  bytes[1] = 0x51; // Q
  bytes[2] = 0x33; // 3
  bytes[3] = 0x70; // p
  view.setUint32(4, 4, true);
  view.setUint32(8, 358, true);

  const defaultFreqLog2 = Math.log2(1000);
  const defaultQ = 0.5; // log(1/0.025)/log(1600)

  for (let i = 0; i < 24; i++) {
    const off = 12 + i * 52;
    const spec = bands[i];
    if (spec) {
      const freqLog2 = Math.log2(Math.max(10, Math.min(30000, spec.hz)));
      const qVal = Math.max(0.025, Math.min(40, spec.q ?? 1.0));
      const qNorm = Math.log(qVal / 0.025) / Math.log(1600);
      view.setFloat32(off + 0, 1.0, true); // Used
      view.setFloat32(off + 4, spec.enabled ? 1.0 : 0.0, true); // Enabled
      view.setFloat32(off + 8, freqLog2, true);
      view.setFloat32(off + 12, spec.gainDb ?? 0.0, true);
      view.setFloat32(off + 16, spec.dynRangeDb ?? 0.0, true);
      view.setFloat32(off + 20, 1.0, true); // DynAuto
      view.setFloat32(off + 24, 1.0, true); // DynThresh
      view.setFloat32(off + 28, qNorm, true);
      view.setFloat32(off + 32, PROQ3_SHAPES[spec.shape || 'Bell'], true);
      view.setFloat32(off + 36, PROQ3_SLOPES[spec.slope || '24dB'], true);
      view.setFloat32(off + 40, PROQ3_PLACEMENTS[spec.placement || 'Stereo'], true);
      view.setFloat32(off + 44, 1.0, true);
      view.setFloat32(off + 48, 0.0, true);
    } else {
      view.setFloat32(off + 0, 0.0, true);
      view.setFloat32(off + 4, 0.0, true);
      view.setFloat32(off + 8, defaultFreqLog2, true);
      view.setFloat32(off + 12, 0.0, true);
      view.setFloat32(off + 16, 0.0, true);
      view.setFloat32(off + 20, 1.0, true);
      view.setFloat32(off + 24, 1.0, true);
      view.setFloat32(off + 28, defaultQ, true);
      view.setFloat32(off + 32, 0.0, true);
      view.setFloat32(off + 36, 1.0, true);
      view.setFloat32(off + 40, 2.0, true);
      view.setFloat32(off + 44, 1.0, true);
      view.setFloat32(off + 48, 0.0, true);
    }
  }

  // Global Tail (46 floats starting byte 1260)
  const procFloat = processingMode === 'ZeroLatency' ? 0.0 : processingMode === 'LinearPhase' ? 2.0 : 1.0;
  const tailHead = [
    procFloat,
    1.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0,
    1.0, -1.0, 1.0, 3.0, 2.0, 3.0, 0.0, 1.0, 1.0, 2.0,
  ];
  for (let i = 0; i < tailHead.length; i++) {
    view.setFloat32(1260 + i * 4, tailHead[i], true);
  }
  return bytes;
}

export const SSL_9000J_PARAM_KEYS = [
  'Powr', 'Mute', 'Pres', 'InGn', 'Nois', 'THDs', 'Phse', 'OutG', 'Mntr', 'CChL',
  'StMo', 'HPOn', 'FlHP', 'HPX3', 'LPOn', 'FlLP', 'LPD3', 'FLPs', 'FLSp', 'DynI',
  'Rtio', 'CThr', 'CRel', 'CFAt', 'CPek', 'CMix', 'Link', 'CHPF', 'EGat', 'EInv',
  'ERng', 'EThr', 'EThR', 'GHld', 'ERel', 'EFAt', 'ExSc', 'EQIn', 'HFGn', 'HFFq',
  'HFBl', 'HMGn', 'HMFq', 'HMdQ', 'HMX3', 'Type', 'LMGn', 'LMFq', 'LMdQ', 'LMD3',
  'LFGn', 'LFFq', 'LFBl', 'EQPo', 'DyPo', 'IMet',
] as const;

export const SSL_9000J_DEFAULTS: Record<(typeof SSL_9000J_PARAM_KEYS)[number], number> = {
  Powr: 1.0, Mute: 0.0, Pres: 0.0, InGn: 0.5, Nois: 0.5,
  THDs: 0.0, Phse: 0.0, OutG: 0.75, Mntr: 0.0, CChL: 0.0,
  StMo: 0.0, HPOn: 0.0, FlHP: 0.0, HPX3: 0.0, LPOn: 0.0,
  FlLP: 0.0, LPD3: 0.0, FLPs: 0.0, FLSp: 1.0, DynI: 1.0,
  Rtio: 0.5, CThr: 0.0, CRel: 0.5, CFAt: 0.0, CPek: 0.0,
  CMix: 1.0, Link: 0.0, CHPF: 0.0, EGat: 0.0, EInv: 0.0,
  ERng: 0.0, EThr: 0.0, EThR: 0.0, GHld: 0.2, ERel: 0.5,
  EFAt: 0.0, ExSc: 0.0, EQIn: 1.0, HFGn: 0.5, HFFq: 0.5,
  HFBl: 0.0, HMGn: 0.5, HMFq: 0.5, HMdQ: 0.5, HMX3: 0.0,
  Type: 0.0, LMGn: 0.5, LMFq: 0.5, LMdQ: 0.5, LMD3: 0.0,
  LFGn: 0.5, LFFq: 0.5, LFBl: 0.0, EQPo: 0.0, DyPo: 1.0,
  IMet: 0.0,
};

function writeAscii(buf: Uint8Array, offset: number, str: string) {
  for (let i = 0; i < str.length; i++) {
    buf[offset + i] = str.charCodeAt(i);
  }
}

function buildSteinbergVst3PresetContainer(
  vst3CidAscii32: string,
  componentBytes: Uint8Array
): Uint8Array {
  const encoder = new TextEncoder();
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\r\n<MetaInfo>\r\n\t<Attribute id="VST3UniqueID" value="${vst3CidAscii32}" type="string"/>\r\n</MetaInfo>\r\n`;
  const bom = new Uint8Array([0xef, 0xbb, 0xbf]);
  const xmlBytes = encoder.encode(xml);
  const infoBytes = new Uint8Array(bom.length + xmlBytes.length);
  infoBytes.set(bom, 0);
  infoBytes.set(xmlBytes, bom.length);

  // Header: 'VST3' + ver(1 LE) + 32-char classID + listOffset(8 LE) + Component + Info + List
  const headerSize = 4 + 4 + 32 + 8;
  const compStart = headerSize;
  const infoStart = compStart + componentBytes.length;
  const listOffset = infoStart + infoBytes.length;
  // ChunkList: 'List'(4) + entryCount=2 (4 LE) + [Comp(4)+offset(8 LE)+size(8 LE)] + [Info(4)+offset(8 LE)+size(8 LE)]
  const listSize = 4 + 4 + 2 * (4 + 8 + 8);
  const out = new Uint8Array(listOffset + listSize);
  const view = new DataView(out.buffer);

  writeAscii(out, 0, 'VST3');
  view.setUint32(4, 1, true);
  writeAscii(out, 8, vst3CidAscii32.padEnd(32, '0').slice(0, 32));
  view.setBigUint64(40, BigInt(listOffset), true);

  out.set(componentBytes, compStart);
  out.set(infoBytes, infoStart);

  let p = listOffset;
  writeAscii(out, p, 'List');
  view.setUint32(p + 4, 2, true);
  p += 8;

  writeAscii(out, p, 'Comp');
  view.setBigUint64(p + 4, BigInt(compStart), true);
  view.setBigUint64(p + 12, BigInt(componentBytes.length), true);
  p += 20;

  writeAscii(out, p, 'Info');
  view.setBigUint64(p + 4, BigInt(infoStart), true);
  view.setBigUint64(p + 12, BigInt(infoBytes.length), true);

  return out;
}

/**
 * Encodes a bx_console SSL 9000 J .vst3preset / .vstpreset file (exact Plugin Alliance BXCk/Efct/Pmtr big-endian layout).
 */
export function encodeSsl9000JVst3Preset(
  overrides: Partial<Record<(typeof SSL_9000J_PARAM_KEYS)[number], number>> = {}
): Uint8Array {
  // Validated Class ID observed in Studio One .vstpreset exports for bx_console SSL 9000 J
  const cid = '56535462736C6A62785F636F6E736F6C';
  // BXCk(1180) + Bypa(12) = 1192 bytes per preset block
  const comp = new Uint8Array(1192);
  const view = new DataView(comp.buffer);

  let p = 0;
  writeAscii(comp, p, 'BXCk'); view.setUint32(p + 4, 1172, false); p += 8;
  writeAscii(comp, p, 'Efct'); view.setUint32(p + 4, 1152, false); p += 8;
  writeAscii(comp, p, 'Pmtr'); view.setUint32(p + 4, 1136, false); p += 8;
  view.setUint32(p, 1144, false); p += 4;
  view.setUint32(p, 56, false); p += 4;
  view.setUint32(p, 4, false); p += 4;
  view.setUint32(p, 0, false); p += 4;

  for (const key of SSL_9000J_PARAM_KEYS) {
    const val = overrides[key] !== undefined ? Number(overrides[key]) : SSL_9000J_DEFAULTS[key];
    writeAscii(comp, p, key);
    p += 4;
    for (let b = 0; b < 4; b++) {
      view.setFloat32(p, val, false);
      p += 4;
    }
  }

  for (let i = 0; i < 8; i++) comp[p++] = 0xff;
  writeAscii(comp, p, 'Bypa'); view.setUint32(p + 4, 4, false); view.setUint32(p + 8, 0, false);

  return buildSteinbergVst3PresetContainer(cid, comp);
}

/**
 * Parses an uploaded .vst3preset / .vstpreset / .ffp file to learn its VST3 Class ID and exposed parameters.
 */
export function inspectPresetBinary(
  bytes: Uint8Array,
  fileName: string
): PluginPresetSchemaRecord {
  const decoder = new TextDecoder('ascii');
  const magic = bytes.length >= 4 ? decoder.decode(bytes.slice(0, 4)) : '';
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  if (magic === 'FQ3p' && bytes.byteLength >= 1444) {
    const bands: { id: string; name: string; defaultValue: number }[] = [];
    for (let i = 0; i < 24; i++) {
      const off = 12 + i * 52;
      const used = view.getFloat32(off, true);
      if (used > 0.5) {
        const freq = Math.pow(2, view.getFloat32(off + 8, true));
        const gain = view.getFloat32(off + 12, true);
        bands.push({
          id: `band_${i + 1}`,
          name: `Band ${i + 1} (${Math.round(freq)} Hz)`,
          defaultValue: Number(gain.toFixed(2)),
        });
      }
    }
    return {
      id: `learned::fabfilter_pro_q_3`,
      ownerEmail: '',
      pluginName: 'FabFilter Pro-Q 3',
      vendor: 'FabFilter',
      presetExt: '.ffp',
      paramCount: bands.length || 24,
      parameters: bands,
      updatedAt: Date.now(),
    };
  }

  if (magic === 'VST3' && bytes.byteLength >= 48) {
    const cid = decoder.decode(bytes.slice(8, 40)).trim();
    // Look for Plugin Alliance 'Pmtr' block
    const textPreview = decoder.decode(bytes);
    const pmtrIdx = textPreview.indexOf('Pmtr');
    const parameters: { id: string; name: string; defaultValue: number }[] = [];

    if (pmtrIdx >= 0 && pmtrIdx + 24 < bytes.byteLength) {
      const paramCount = view.getUint32(pmtrIdx + 12, false);
      const safeCount = Math.min(256, paramCount);
      let cursor = pmtrIdx + 24;
      for (let i = 0; i < safeCount && cursor + 20 <= bytes.byteLength; i++) {
        const tag = decoder.decode(bytes.slice(cursor, cursor + 4));
        const val = view.getFloat32(cursor + 4, false);
        parameters.push({
          id: tag,
          name: tag,
          defaultValue: Number.isFinite(val) ? Number(val.toFixed(4)) : 0,
        });
        cursor += 20;
      }
    }

    const baseName = fileName.replace(/\.(vst3preset|vstpreset|ffp)$/i, '');
    return {
      id: `learned::${cid}`,
      ownerEmail: '',
      pluginName: baseName,
      vst3Cid: cid,
      presetExt: fileName.toLowerCase().endsWith('.vstpreset') ? '.vstpreset' : '.vst3preset',
      paramCount: parameters.length,
      parameters,
      updatedAt: Date.now(),
    };
  }

  return {
    id: `learned::${fileName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
    ownerEmail: '',
    pluginName: fileName.replace(/\.[^.]+$/, ''),
    presetExt: '.bgchain',
    paramCount: 0,
    parameters: [],
    updatedAt: Date.now(),
  };
}

/**
 * Classifies any Gear Rack plugin into one of the three preset delivery tiers.
 */
export function getPluginPresetCapability(
  pluginName: string,
  learnedSchemas: PluginPresetSchemaRecord[] = []
): { tier: PresetCapabilityTier; label: string; ext?: string } {
  const n = pluginName.toLowerCase();
  if (n.includes('pro-q 3') || n.includes('pro q 3')) {
    return { tier: 'preset_included', label: 'Preset Included ✓ (.ffp)', ext: '.ffp' };
  }
  if (n.includes('ssl 9000 j') || n.includes('bx_console ssl 9000')) {
    return { tier: 'preset_included', label: 'Preset Included ✓ (.vst3preset)', ext: '.vst3preset' };
  }
  if (n.startsWith('js:') || n.includes('jsfx')) {
    return { tier: 'preset_included', label: 'Preset Included ✓ (REAPER/JSFX)', ext: '.rfxchain' };
  }

  const learned = learnedSchemas.find(
    (s) =>
      s.pluginName.toLowerCase().includes(n) ||
      n.includes(s.pluginName.toLowerCase())
  );
  if (learned && (learned.paramCount > 0 || learned.templateB64)) {
    const verLabel = learned.pluginVersion ? ` v${learned.pluginVersion}` : '';
    return {
      tier: 'preset_included',
      label: `Preset Included ✓ (${learned.presetExt}${verLabel})`,
      ext: learned.presetExt,
    };
  }

  // Known encrypted/opaque proprietary chunks (work via BeatGangsta Rack.vst3 Sub-Host .bgchain)
  if (
    n.includes('uad') ||
    n.includes('waves') ||
    n.includes('lurssen') ||
    n.includes('gullfoss') ||
    n.includes('clarity vx') ||
    n.includes('z-noise')
  ) {
    return {
      tier: 'manual_only',
      label: 'Manual Dial / BeatGangsta Rack (.bgchain)',
      ext: '.bgchain',
    };
  }

  return {
    tier: 'scan_needed',
    label: '1-Time Scan Needed (or BeatGangsta Rack)',
    ext: '.bgchain',
  };
}

export function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  if (typeof btoa === 'function') return btoa(binary);
  return Buffer.from(bytes).toString('base64');
}

export function base64ToUint8(b64: string): Uint8Array {
  const clean = b64.includes(',') ? b64.split(',')[1] : b64;
  if (typeof atob === 'function') {
    const bin = atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(clean, 'base64'));
}

export function generatePresetPowerShellScript(
  targetDir: string,
  files: { relativeName: string; base64: string }[]
): string {
  const safeDir = (targetDir || 'C:\\Users\\Public\\Documents\\BeatGangsta_Presets\\Session_Export').replace(/"/g, '');
  const lines = [
    `$outDir = "${safeDir}"`,
    `if (-not (Test-Path $outDir)) { New-Item -ItemType Directory -Force -Path $outDir | Out-Null }`,
  ];
  for (const f of files) {
    lines.push(
      `[IO.File]::WriteAllBytes((Join-Path $outDir "${f.relativeName}"), [Convert]::FromBase64String("${f.base64}"))`
    );
  }
  lines.push(`Write-Host "Wrote ${files.length} BeatGangsta preset file(s) to $outDir" -ForegroundColor Green`);
  return lines.join('\r\n');
}

export function generatePresetShellScript(
  targetDir: string,
  files: { relativeName: string; base64: string }[]
): string {
  const defaultUnixDir =
    targetDir && !targetDir.includes(':\\')
      ? targetDir
      : '$HOME/Documents/BeatGangsta_Presets/Session_Export';
  const safeDir = defaultUnixDir.replace(/"/g, '');
  const lines = [
    '#!/usr/bin/env bash',
    'set -e',
    `OUT_DIR="${safeDir}"`,
    'mkdir -p "$OUT_DIR"',
    'decode_b64() {',
    '  if base64 --decode >/dev/null 2>&1 <<< "YQ=="; then',
    '    base64 --decode',
    '  else',
    '    base64 -D',
    '  fi',
    '}',
  ];
  for (const f of files) {
    lines.push(`printf "%s" "${f.base64}" | decode_b64 > "$OUT_DIR/${f.relativeName}"`);
  }
  lines.push(`echo "Wrote ${files.length} BeatGangsta preset file(s) to $OUT_DIR"`);
  return lines.join('\n');
}

function canonPluginNameForMatch(name: string): string {
  return String(name || '')
    .toLowerCase()
    .replace(/\((vst3|vst2|vst|au|aax|x64|x86|64-bit|64bit|mono|stereo)\)/gi, '')
    .replace(/\[(vst3|au|64)\]/gi, '')
    .replace(/[^a-z0-9]+/g, '');
}

export function findMatchingLearnedSchema(
  pluginName: string,
  learnedSchemas: PluginPresetSchemaRecord[] = []
): PluginPresetSchemaRecord | undefined {
  const lower = String(pluginName || '').toLowerCase().trim();
  const canon = canonPluginNameForMatch(pluginName);
  if (!lower && !canon) return undefined;

  return (
    learnedSchemas.find((s) => s.pluginName.toLowerCase().trim() === lower) ||
    learnedSchemas.find((s) => {
      const sc = canonPluginNameForMatch(s.pluginName);
      return Boolean(canon && sc && (sc === canon || sc.includes(canon) || canon.includes(sc)));
    }) ||
    learnedSchemas.find(
      (s) =>
        s.pluginName.toLowerCase().includes(lower) ||
        lower.includes(s.pluginName.toLowerCase())
    )
  );
}

export interface ChainPluginInput {
  trackName?: string;
  name: string;
  purpose?: string;
  deepDive?: Array<{ parameter: string; value: string; explanation?: string }>;
}

export function collectRecipeChainPlugins(recipe: BeatRecipe): ChainPluginInput[] {
  const collected: ChainPluginInput[] = [];
  if (!recipe) return collected;

  for (const inst of recipe.instruments || []) {
    if (inst.plugin && Array.isArray(inst.deepDive) && inst.deepDive.length > 0) {
      collected.push({
        trackName: inst.name,
        name: inst.plugin,
        purpose: inst.sourceSoundGoal || 'Virtual Instrument',
        deepDive: inst.deepDive,
      });
    }
    for (const fx of inst.fxPlugins || []) {
      collected.push({
        trackName: inst.name,
        name: fx.name,
        purpose: fx.purpose,
        deepDive: fx.deepDive,
      });
    }
  }

  if (recipe.drumKitAdvice) {
    const dk = recipe.drumKitAdvice;
    const drumGroups = [
      { label: 'Kick', vObj: dk.kickVirtualInstrumentObj, fx: dk.kickFXPlugins },
      { label: 'Snare', vObj: dk.snareVirtualInstrumentObj, fx: dk.snareFXPlugins },
      { label: 'HiHat', vObj: dk.hiHatVirtualInstrumentObj, fx: dk.hiHatFXPlugins },
      { label: 'Clap', vObj: dk.clapVirtualInstrumentObj, fx: dk.clapFXPlugins },
      { label: 'Bass_808', vObj: dk.bassVirtualInstrumentObj, fx: dk.bassFXPlugins },
    ];
    for (const g of drumGroups) {
      if (g.vObj?.name) {
        collected.push({
          trackName: g.label,
          name: g.vObj.name,
          purpose: `${g.label} Sound Design`,
          deepDive: g.vObj.deepDive,
        });
      }
      for (const fx of g.fx || []) {
        collected.push({
          trackName: g.label,
          name: fx.name,
          purpose: fx.purpose,
          deepDive: fx.deepDive,
        });
      }
    }
  }

  for (const bus of recipe.busses || []) {
    for (const fx of bus.fxPlugins || []) {
      collected.push({
        trackName: `Bus_${bus.name}`,
        name: fx.name,
        purpose: fx.purpose,
        deepDive: fx.deepDive,
      });
    }
  }

  const voxSets = [recipe.gangstaVox, recipe.vocalElements].filter(Boolean);
  for (const vox of voxSets) {
    if (!vox) continue;
    if (vox.trackingChain?.unisonPlugin) {
      collected.push({
        trackName: 'Vocal_Unison',
        name: vox.trackingChain.unisonPlugin.name,
        purpose: vox.trackingChain.unisonPlugin.purpose,
        deepDive: vox.trackingChain.unisonPlugin.deepDive,
      });
    }
    for (const fx of vox.trackingChain?.inserts || []) {
      collected.push({ trackName: 'Vocal_Tracking', name: fx.name, purpose: fx.purpose, deepDive: fx.deepDive });
    }
    for (const fx of vox.trackingChain?.aux1 || []) {
      collected.push({ trackName: 'Vocal_Aux1', name: fx.name, purpose: fx.purpose, deepDive: fx.deepDive });
    }
    for (const fx of vox.trackingChain?.aux2 || []) {
      collected.push({ trackName: 'Vocal_Aux2', name: fx.name, purpose: fx.purpose, deepDive: fx.deepDive });
    }
    for (const vt of vox.vocalTracks || []) {
      if (vt.plugin && Array.isArray(vt.deepDive) && vt.deepDive.length > 0) {
        collected.push({
          trackName: vt.name,
          name: vt.plugin,
          purpose: vt.sourceSoundGoal || 'Vocal Track Instrument',
          deepDive: vt.deepDive,
        });
      }
      for (const fx of vt.fxPlugins || []) {
        collected.push({ trackName: vt.name, name: fx.name, purpose: fx.purpose, deepDive: fx.deepDive });
      }
    }
  }

  for (const mp of recipe.masterPlugins || []) {
    collected.push({
      trackName: 'Master',
      name: mp.name,
      purpose: mp.purpose,
      deepDive: mp.deepDive,
    });
  }

  return collected;
}

export function collectCritiqueChainPlugins(critique: MixCritique): ChainPluginInput[] {
  const collected: ChainPluginInput[] = [];
  if (!critique) return collected;

  for (const action of critique.actionPlan || []) {
    const stemName = action.targetStem || 'Mix_Action';
    for (const fx of action.recommendedChain || []) {
      collected.push({
        trackName: stemName,
        name: fx.name,
        purpose: fx.purpose,
        deepDive: fx.deepDive,
      });
    }
  }

  for (const help of critique.specificHelp || []) {
    for (const fx of help.recommendedChain || []) {
      collected.push({
        trackName: 'Specific_Fix',
        name: fx.name,
        purpose: fx.purpose,
        deepDive: fx.deepDive,
      });
    }
  }

  return collected;
}

function normalizeDeepDiveParamValue(
  paramName: string,
  rawValue: string,
  fallbackDefault = 0.5
): number {
  const v = String(rawValue || '').trim();
  const lowerV = v.toLowerCase();
  const lowerP = String(paramName || '').toLowerCase();

  if (lowerV === 'on' || lowerV === 'enabled' || lowerV === 'enable' || lowerV === 'active' || lowerV === 'in' || lowerV === 'true') {
    return 1.0;
  }
  if (lowerV === 'off' || lowerV === 'disabled' || lowerV === 'bypass' || lowerV === 'bypassed' || lowerV === 'out' || lowerV === 'false') {
    return 0.0;
  }

  const freqHz = parseFreqHz(v);
  if (freqHz !== null) {
    const clampedHz = Math.max(20, Math.min(20000, freqHz));
    return Number((Math.log(clampedHz / 20) / Math.log(1000)).toFixed(4));
  }

  const pctMatch = v.match(/(-?\d+(?:\.\d+)?)\s*%/);
  if (pctMatch) {
    const pct = parseFloat(pctMatch[1]);
    if (Number.isFinite(pct)) return Number(Math.max(0, Math.min(1, pct / 100)).toFixed(4));
  }

  const ratioMatch = v.match(/(\d+(?:\.\d+)?)\s*:\s*1/);
  if (ratioMatch) {
    const ratio = parseFloat(ratioMatch[1]);
    if (Number.isFinite(ratio)) return Number(Math.max(0, Math.min(1, (ratio - 1) / 19)).toFixed(4));
  }

  const dbVal = parseDbVal(v);
  if (dbVal !== null) {
    if (lowerP.includes('thresh')) {
      return Number(Math.max(0, Math.min(1, (dbVal + 60) / 60)).toFixed(4));
    }
    return Number(Math.max(0, Math.min(1, (dbVal + 24) / 48)).toFixed(4));
  }

  const msMatch = v.match(/(\d+(?:\.\d+)?)\s*(ms|sec|s\b)/i);
  if (msMatch) {
    const rawNum = parseFloat(msMatch[1]);
    const ms = msMatch[2].toLowerCase().startsWith('s') ? rawNum * 1000 : rawNum;
    if (Number.isFinite(ms)) return Number(Math.max(0, Math.min(1, Math.log1p(ms) / Math.log1p(2000))).toFixed(4));
  }

  const numericMatch = v.match(/-?\d+(?:\.\d+)?/);
  if (numericMatch) {
    const val = parseFloat(numericMatch[0]);
    if (Number.isFinite(val)) {
      if (val >= 0 && val <= 1) return Number(val.toFixed(4));
      return Number(Math.max(0, Math.min(1, (val + 24) / 48)).toFixed(4));
    }
  }

  return Number.isFinite(fallbackDefault) ? Math.max(0, Math.min(1, fallbackDefault)) : 0.5;
}

export function buildBgChainSlots(
  plugins: Array<{ trackName?: string; name: string; purpose?: string; deepDive?: Array<{ parameter: string; value: string }> }>,
  learnedSchemas: PluginPresetSchemaRecord[] = []
): Array<{
  trackName?: string;
  pluginName: string;
  vst3Cid?: string;
  templateB64?: string;
  bypassed: boolean;
  purpose: string;
  parameters: Record<string, number>;
}> {
  return (plugins || []).map((pl) => {
    const schema = findMatchingLearnedSchema(pl.name, learnedSchemas);
    const paramMap: Record<string, number> = {};
    if (schema?.parameters) {
      for (const sp of schema.parameters) {
        paramMap[sp.name] = typeof sp.defaultValue === 'number' ? Math.max(0, Math.min(1, sp.defaultValue)) : 0.5;
      }
    }
    if (Array.isArray(pl.deepDive)) {
      for (const dd of pl.deepDive) {
        const ddParamLower = String(dd.parameter || '').toLowerCase().trim();
        const matchedSchemaParam = schema?.parameters.find((p) => {
          const pn = p.name.toLowerCase();
          return pn === ddParamLower || pn.includes(ddParamLower) || ddParamLower.includes(pn);
        });
        const key = matchedSchemaParam?.name || dd.parameter;
        if (!key) continue;
        paramMap[key] = normalizeDeepDiveParamValue(
          key,
          String(dd.value || ''),
          matchedSchemaParam?.defaultValue ?? 0.5
        );
      }
    }
    return {
      ...(pl.trackName ? { trackName: pl.trackName } : {}),
      pluginName: schema?.pluginName || pl.name,
      vst3Cid: schema?.vst3Cid,
      ...(schema?.templateB64 ? { templateB64: schema.templateB64 } : {}),
      bypassed: false,
      purpose: pl.purpose || 'Studio Chain Slot',
      parameters: paramMap,
    };
  });
}

function parseFreqHz(text: string): number | null {
  const m = text.match(/(\d+(?:\.\d+)?)\s*(k\s*hz|khz|hz)/i);
  if (!m) return null;
  const num = parseFloat(m[1]);
  if (!Number.isFinite(num)) return null;
  return m[2].toLowerCase().startsWith('k') ? num * 1000 : num;
}

function parseDbVal(text: string): number | null {
  const m = text.match(/([+-]?\d+(?:\.\d+)?)\s*db/i);
  if (!m) return null;
  const num = parseFloat(m[1]);
  return Number.isFinite(num) ? num : null;
}

export function extractProQ3BandsFromDeepDive(
  deepDive: Array<{ parameter: string; value: string; explanation?: string }> = []
): ProQ3BandSpec[] {
  const bands: ProQ3BandSpec[] = [];
  for (const item of deepDive) {
    const combined = `${item.parameter || ''} ${item.value || ''} ${item.explanation || ''}`;
    const lower = combined.toLowerCase();
    const hz = parseFreqHz(combined);
    const db = parseDbVal(combined);
    if (hz === null && db === null) continue;

    let shape: ProQ3BandSpec['shape'] = 'Bell';
    if (lower.includes('low cut') || lower.includes('high pass') || lower.includes('hpf')) shape = 'LowCut';
    else if (lower.includes('high cut') || lower.includes('low pass') || lower.includes('lpf')) shape = 'HighCut';
    else if (lower.includes('low shelf')) shape = 'LowShelf';
    else if (lower.includes('high shelf') || lower.includes('air')) shape = 'HighShelf';
    else if (lower.includes('notch')) shape = 'Notch';

    let placement: ProQ3BandSpec['placement'] = 'Stereo';
    if (/\bside\b/i.test(combined)) placement = 'Side';
    else if (/\bmid\b/i.test(combined)) placement = 'Mid';

    const qMatch = combined.match(/\bq\s*[:=]?\s*(\d+(?:\.\d+)?)/i);
    const q = qMatch ? parseFloat(qMatch[1]) : 1.2;

    bands.push({
      enabled: true,
      hz: hz ?? 1000,
      gainDb: shape === 'LowCut' || shape === 'HighCut' ? 0 : (db ?? 0),
      q,
      shape,
      slope: '24dB',
      placement,
    });
  }
  return bands;
}

export function extractSsl9000JOverridesFromDeepDive(
  deepDive: Array<{ parameter: string; value: string }> = []
): Partial<Record<(typeof SSL_9000J_PARAM_KEYS)[number], number>> {
  const out: Partial<Record<(typeof SSL_9000J_PARAM_KEYS)[number], number>> = {
    Nois: 0.0,
    THDs: 0.0,
    EQIn: 1.0,
    DynI: 1.0,
  };
  for (const item of deepDive) {
    const p = String(item.parameter || '').toLowerCase();
    const v = String(item.value || '');
    const numMatch = v.match(/-?\d+(?:\.\d+)?/);
    const num = numMatch ? parseFloat(numMatch[0]) : NaN;
    if (p.includes('input') || p.includes('trim')) {
      if (Number.isFinite(num)) out.InGn = Math.max(0.05, Math.min(0.95, 0.5 + num / 40));
    } else if (p.includes('hpf') || p.includes('high pass') || p.includes('low cut')) {
      out.HPOn = 1.0;
      const hz = parseFreqHz(v) ?? num;
      if (Number.isFinite(hz)) out.FlHP = Math.max(0, Math.min(1, (hz - 20) / 330));
    } else if (p.includes('lpf') || p.includes('low pass') || p.includes('high cut')) {
      out.LPOn = 1.0;
    } else if (p.includes('ratio')) {
      if (Number.isFinite(num)) out.Rtio = Math.max(0.1, Math.min(1, num / 10));
    } else if (p.includes('thresh')) {
      if (Number.isFinite(num)) out.CThr = Math.max(0, Math.min(1, (num + 30) / 40));
    } else if (p.includes('mix')) {
      if (Number.isFinite(num)) out.CMix = Math.max(0, Math.min(1, num > 1 ? num / 100 : num));
    } else if (p.includes('hf') && p.includes('gain') && Number.isFinite(num)) {
      out.HFGn = Math.max(0, Math.min(1, 0.5 + num / 30));
    } else if (p.includes('lf') && p.includes('gain') && Number.isFinite(num)) {
      out.LFGn = Math.max(0, Math.min(1, 0.5 + num / 30));
    } else if (p.includes('output') && Number.isFinite(num)) {
      out.OutG = Math.max(0, Math.min(1, 0.75 + num / 40));
    }
  }
  return out;
}

/**
 * Generates ready-to-load native binary preset files (.ffp, .vst3preset) from any recipe + user's learned PC VST schemas/templates.
 */
export function buildRecipePresetFiles(
  plugins: Array<{
    trackName?: string;
    name: string;
    purpose?: string;
    deepDive?: Array<{ parameter: string; value: string; explanation?: string }>;
  }>,
  learnedSchemas: PluginPresetSchemaRecord[] = []
): Array<{ fileName: string; pluginName: string; bytes: Uint8Array }> {
  const out: Array<{ fileName: string; pluginName: string; bytes: Uint8Array }> = [];
  const usedNames = new Set<string>();

  const uniqueName = (raw: string, ext: string) => {
    const base = raw.replace(/[^a-z0-9._-]+/gi, '_').replace(/^_+|_+$/g, '') || 'BG_Preset';
    let candidate = `${base}${ext}`;
    let n = 2;
    while (usedNames.has(candidate.toLowerCase())) {
      candidate = `${base}_${n++}${ext}`;
    }
    usedNames.add(candidate.toLowerCase());
    return candidate;
  };

  for (const pl of plugins || []) {
    const lower = (pl.name || '').toLowerCase();
    const prefix = pl.trackName ? `BG_${pl.trackName}_` : 'BG_';

    if (lower.includes('pro-q 3') || lower.includes('pro q 3') || lower.includes('pro-q 4')) {
      const bands = extractProQ3BandsFromDeepDive(pl.deepDive);
      if (bands.length > 0) {
        out.push({
          fileName: uniqueName(`${prefix}ProQ`, '.ffp'),
          pluginName: pl.name,
          bytes: encodeProQ3Ffp(bands, lower.includes('master') ? 'LinearPhase' : 'NaturalPhase'),
        });
        continue;
      }
    }

    if (lower.includes('ssl 9000 j') || lower.includes('bx_console ssl 9000')) {
      const overrides = extractSsl9000JOverridesFromDeepDive(pl.deepDive);
      out.push({
        fileName: uniqueName(`${prefix}SSL9000J`, '.vst3preset'),
        pluginName: pl.name,
        bytes: encodeSsl9000JVst3Preset(overrides),
      });
      continue;
    }

    const schema = findMatchingLearnedSchema(pl.name, learnedSchemas);
    if (schema?.templateB64) {
      try {
        let bytes = base64ToUint8(schema.templateB64);
        if (bytes.length > 16) {
          // If the VST3 chunk embeds readable XML parameters (<PARAM id="..." value="..."/>),
          // keep exact chunk container length intact when patching ASCII numeric strings.
          if (Array.isArray(pl.deepDive) && pl.deepDive.length > 0 && bytes.length < 256 * 1024) {
            try {
              const latin1 = new TextDecoder('latin1').decode(bytes);
              if (latin1.includes('<PARAM ') && latin1.includes('value="')) {
                let patched = latin1;
                for (const dd of pl.deepDive) {
                  const matchedParam = schema.parameters.find((sp) => {
                    const pn = sp.name.toLowerCase();
                    const dn = String(dd.parameter || '').toLowerCase();
                    return pn === dn || pn.includes(dn) || dn.includes(pn);
                  });
                  if (matchedParam?.id) {
                    const normVal = normalizeDeepDiveParamValue(
                      matchedParam.name,
                      String(dd.value || ''),
                      matchedParam.defaultValue
                    );
                    const escapedId = matchedParam.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                    const re = new RegExp(`(<PARAM[^>]*id=["']${escapedId}["'][^>]*value=["'])([^"']+)(["'])`, 'i');
                    patched = patched.replace(re, (_m, pre, _oldVal, post) => `${pre}${normVal.toFixed(4)}${post}`);
                  }
                }
                if (patched !== latin1 && patched.length === latin1.length) {
                  const outBuf = new Uint8Array(patched.length);
                  for (let idx = 0; idx < patched.length; idx++) {
                    outBuf[idx] = patched.charCodeAt(idx) & 0xff;
                  }
                  bytes = outBuf;
                }
              }
            } catch {}
          }
          out.push({
            fileName: uniqueName(`${prefix}${schema.pluginName}`, schema.presetExt || '.vst3preset'),
            pluginName: schema.pluginName,
            bytes,
          });
        }
      } catch {}
    }
  }

  return out;
}

export async function generateChainPresetsZipBlob(
  sessionTitle: string,
  bpm: number | undefined,
  chainPlugins: ChainPluginInput[],
  learnedSchemas: PluginPresetSchemaRecord[] = []
): Promise<{ blob: Blob; presetCount: number; slotCount: number }> {
  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();

  const safeTitle = (sessionTitle || 'BeatGangsta_Session')
    .replace(/[^a-z0-9_-]+/gi, '_')
    .replace(/^_+|_+$/g, '') || 'BeatGangsta_Session';

  const presetFiles = buildRecipePresetFiles(chainPlugins, learnedSchemas);
  const slots = buildBgChainSlots(chainPlugins, learnedSchemas);

  for (const pf of presetFiles) {
    zip.file(pf.fileName, pf.bytes);
  }

  const bgChainJson = {
    schemaVersion: 1,
    sessionTitle: sessionTitle || 'BeatGangsta Session',
    bpm: bpm || 120,
    slots,
  };
  zip.file(`${safeTitle}_chain.bgchain`, JSON.stringify(bgChainJson, null, 2));

  const b64List = presetFiles.map((f) => ({
    relativeName: f.fileName,
    base64: uint8ToBase64(f.bytes),
  }));
  if (b64List.length > 0) {
    zip.file('Apply_Presets_Windows.ps1', generatePresetPowerShellScript('', b64List));
    zip.file('apply_presets_mac_linux.sh', generatePresetShellScript('', b64List));
  }

  const readme = [
    `BEATGANGSTA STUDIO PRESETS PACKAGE — ${sessionTitle || 'Session'}`,
    `================================================================`,
    ``,
    `1. Direct Plugin Presets Included: ${presetFiles.length} file(s)`,
    `   - .ffp files load directly into FabFilter Pro-Q 3 / Pro-Q 4.`,
    `   - .vst3preset files load directly into compatible VST3 plugins.`,
    ``,
    `2. Universal Gear Rack Chain (${safeTitle}_chain.bgchain — ${slots.length} slot(s)):`,
    `   - Open BeatGangsta Rack (Standalone or in your DAW).`,
    `   - Go to Tab 4 (Rack Chains) -> Load .bgchain file.`,
    `   - Click "Export .vst3preset Files" to automatically bake and dial`,
    `     native .vst3preset files for EVERY proprietary VST in this recipe`,
    `     or mix critique (1 plugin at a time in isolated mode).`,
    ``,
    `Included Chain Slots:`,
    ...slots.map(
      (s, idx) =>
        `  ${String(idx + 1).padStart(2, '0')}. [${s.trackName || 'Track'}] ${s.pluginName} (${Object.keys(s.parameters).length} params)`
    ),
    ``,
  ].join('\r\n');
  zip.file('README_HOW_TO_LOAD_PRESETS.txt', readme);

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'STORE',
  });

  return {
    blob,
    presetCount: presetFiles.length,
    slotCount: slots.length,
  };
}

export function parseGearPresetMapJson(
  jsonText: string,
  ownerEmail: string = ''
): PluginPresetSchemaRecord[] {
  const parsed = JSON.parse(jsonText);
  const items: any[] = Array.isArray(parsed?.plugins)
    ? parsed.plugins
    : Array.isArray(parsed?.scannedPlugins)
    ? parsed.scannedPlugins
    : [];

  return items
    .filter((item) => item && (item.name || item.pluginName))
    .map((item) => {
      const name = String(item.name || item.pluginName);
      const rawParams: any[] = Array.isArray(item.parameters) ? item.parameters : [];
      const parameters = rawParams.map((p: any, idx: number) =>
        typeof p === 'string'
          ? { id: `p_${idx}`, name: p, defaultValue: 0.5 }
          : {
              id: String(p.id ?? p.index ?? idx),
              index: Number(p.index ?? idx),
              name: String(p.name || `Param ${idx}`),
              defaultValue: Number.isFinite(Number(p.default ?? p.defaultValue ?? p.value))
                ? Number(p.default ?? p.defaultValue ?? p.value)
                : 0.5,
              label: typeof p.label === 'string' ? p.label : undefined,
              steps: Number.isFinite(Number(p.steps)) ? Number(p.steps) : undefined,
            }
      );
      const formatStr = String(item.presetExt || item.format || '').toLowerCase();
      const presetExt: PluginPresetSchemaRecord['presetExt'] =
        formatStr === 'ffp' || formatStr === '.ffp'
          ? '.ffp'
          : formatStr === 'vstpreset' || formatStr === '.vstpreset'
          ? '.vstpreset'
          : '.vst3preset';
      return {
        id: `scanner::${String(item.vst3Cid || item.uid || item.vst3ClassId || name).toLowerCase().replace(/[^a-z0-9_]+/g, '_')}`,
        ownerEmail,
        pluginName: name,
        vendor: item.manufacturer || item.vendor || 'VST3',
        vst3Cid: item.vst3Cid ? String(item.vst3Cid) : item.uid ? String(item.uid) : item.vst3ClassId ? String(item.vst3ClassId) : undefined,
        pluginVersion: item.version ? String(item.version) : item.pluginVersion ? String(item.pluginVersion) : undefined,
        presetExt,
        paramCount: Number(item.parameterCount || parameters.length || 0),
        parameters,
        templateB64: typeof item.templateB64 === 'string' ? item.templateB64 : undefined,
        updatedAt: Date.now(),
      };
    });
}

