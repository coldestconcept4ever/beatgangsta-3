import { BeatRecipe, DrumOneShotCategory, SampleVaultItem } from '../types';
import { DEFAULT_COSMOS_FACTORY_SAMPLES } from '../components/SampleVaultModal';

const VAULT_STORAGE_KEY = 'bg_sample_vault_items';

/**
 * Reads the user's live Sample Vault from localStorage (`bg_sample_vault_items`),
 * falling back to DEFAULT_COSMOS_FACTORY_SAMPLES only when the vault is empty.
 */
export function getActiveSampleVaultItems(userVault?: SampleVaultItem[]): SampleVaultItem[] {
  if (Array.isArray(userVault) && userVault.length > 0) {
    return userVault;
  }
  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    try {
      const saved = localStorage.getItem(VAULT_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch {
      // Ignore malformed storage and fall through to factory defaults
    }
  }
  return DEFAULT_COSMOS_FACTORY_SAMPLES;
}

const CATEGORY_ORDER: DrumOneShotCategory[] = [
  'kicks',
  '808s',
  'snares',
  'claps',
  'closed_hats',
  'open_hats',
  'cymbals',
  'percs',
  'toms',
  'vox',
  'fx',
  'hihats',
];

const CATEGORY_LABELS: Record<DrumOneShotCategory, string> = {
  kicks: 'Kicks',
  '808s': '808s / Sub',
  snares: 'Snares',
  claps: 'Claps',
  closed_hats: 'Closed Hi-Hats',
  open_hats: 'Open Hi-Hats',
  cymbals: 'Cymbals / Crashes / Rides',
  percs: 'Percussion & Loops',
  toms: 'Toms',
  vox: 'Vocal / Melodic One-Shots',
  fx: 'FX / Risers / Hits',
  hihats: 'Hi-Hats',
};

function extractRootKey(keyStr?: string): string {
  if (!keyStr) return '';
  const m = keyStr.trim().match(/^([A-G][#b]?)/i);
  return m ? m[1].toUpperCase() : '';
}

/**
 * Builds a compact, category-grouped prompt manifest of the user's real Sample Vault
 * so Gemini selects ONLY exact sample names that actually exist in the vault.
 */
export function getSampleVaultPromptManifest(
  userVault?: SampleVaultItem[],
  targetKey?: string,
  maxTotalItems: number = 140
): string {
  const pool = getActiveSampleVaultItems(userVault);
  if (pool.length === 0) return '(Sample Vault is empty)';

  const targetRoot = extractRootKey(targetKey);
  const grouped = new Map<DrumOneShotCategory, SampleVaultItem[]>();
  for (const cat of CATEGORY_ORDER) grouped.set(cat, []);

  for (const item of pool) {
    const cat = (item.category || 'percs') as DrumOneShotCategory;
    if (!grouped.has(cat)) grouped.set(cat, []);
    grouped.get(cat)!.push(item);
  }

  // Sort each category so favorites and key-matched items surface first
  for (const [, list] of grouped.entries()) {
    list.sort((a, b) => {
      const favDiff = (b.isFavorite ? 1 : 0) - (a.isFavorite ? 1 : 0);
      if (favDiff !== 0) return favDiff;
      if (targetRoot) {
        const aKey = extractRootKey(a.detectedKey) === targetRoot ? 1 : 0;
        const bKey = extractRootKey(b.detectedKey) === targetRoot ? 1 : 0;
        if (bKey !== aKey) return bKey - aKey;
      }
      return a.name.localeCompare(b.name);
    });
  }

  const activeCategories = Array.from(grouped.entries()).filter(([, list]) => list.length > 0);
  const perCategoryCap = Math.max(6, Math.floor(maxTotalItems / Math.max(1, activeCategories.length)));

  const lines: string[] = [];
  let includedCount = 0;

  for (const [cat, list] of activeCategories) {
    const label = CATEGORY_LABELS[cat] || cat;
    const slice = list.slice(0, perCategoryCap);
    includedCount += slice.length;
    const formatted = slice
      .map(s => {
        const details: string[] = [];
        if (s.detectedKey && s.detectedKey !== 'Atonal / Transient') details.push(s.detectedKey);
        if (s.exactType) details.push(s.exactType);
        return details.length > 0 ? `"${s.name}" (${details.join(', ')})` : `"${s.name}"`;
      })
      .join(', ');
    lines.push(`- ${label} [${list.length} total]: ${formatted}${list.length > slice.length ? ` (+${list.length - slice.length} more)` : ''}`);
  }

  return `USER SAMPLE VAULT MANIFEST (${pool.length} real samples in vault, showing ${includedCount}):\n${lines.join('\n')}`;
}

/**
 * Returns real formatted examples from the user's active Sample Vault for prompt instructions.
 */
export function getSampleVaultPromptExamples(userVault?: SampleVaultItem[]): string {
  const pool = getActiveSampleVaultItems(userVault);
  const pickByCat = (cats: DrumOneShotCategory[]) =>
    pool.find(s => cats.includes(s.category) && s.isFavorite) ||
    pool.find(s => cats.includes(s.category));

  const picks = [
    pickByCat(['kicks']),
    pickByCat(['claps', 'snares']),
    pickByCat(['closed_hats', 'hihats']),
    pickByCat(['open_hats', 'cymbals']),
    pickByCat(['percs', 'toms']),
  ].filter((x): x is SampleVaultItem => Boolean(x));

  const unique = Array.from(new Map(picks.map(p => [p.name, p])).values()).slice(0, 4);
  if (unique.length === 0) return '"Sample Vault: [Exact Name From User Manifest]"';
  return unique.map(s => `"Sample Vault: ${s.name}"`).join(', ');
}

function normalizeSampleName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

function findExactVaultMatch(rawName: string, pool: SampleVaultItem[]): SampleVaultItem | undefined {
  const clean = normalizeSampleName(rawName.replace(/^sample\s*vault\s*:\s*/i, ''));
  if (!clean) return undefined;
  return (
    pool.find(s => normalizeSampleName(s.name) === clean) ||
    pool.find(s => {
      const stripped = normalizeSampleName(s.name.replace(/\.(wav|aif|aiff|mp3|flac)$/i, ''));
      return stripped === clean;
    })
  );
}

interface RoleTarget {
  primary: DrumOneShotCategory[];
  secondary: DrumOneShotCategory[];
  keywords: string[];
}

function inferRoleTarget(instName: string, rawPlugin: string = '', sourceGoal: string = ''): RoleTarget {
  const nameLower = instName.toLowerCase();
  const pluginSamplePart = rawPlugin.replace(/^sample\s*vault\s*:\s*/i, '').toLowerCase();
  const combined = `${nameLower} ${pluginSamplePart} ${sourceGoal.toLowerCase()}`;

  const isKick = /\b(kick|bd|kck|stomp)\b/.test(nameLower) || /\bkick\b/.test(pluginSamplePart);
  const is808 = /\b(808|sub\s*bass|sub)\b/.test(nameLower);
  const isOpenHat = /\b(open\s*hat|openhat|open\s*hh|oh)\b/.test(combined) || (combined.includes('open') && combined.includes('hat'));
  const isCymbal = /\b(crash|ride|cymbal|china|splash)\b/.test(combined);
  const isClosedHat = /\b(closed\s*hat|closedhat|hi-?hat|hihat|hh)\b/.test(combined) || (/\bhat\b/.test(nameLower) && !isOpenHat);
  const isClap = /\b(clap|handclap|snap)\b/.test(combined);
  const isSnare = /\b(snare|sd|rimshot|rim)\b/.test(combined);
  const isTom = /\b(tom|toms)\b/.test(combined);
  const isVox = /\b(vox|vocal|chant|choir)\b/.test(nameLower);
  const isFx = /\b(fx|riser|sweep|impact|downlifter|uplifter|transition)\b/.test(nameLower);
  const isPerc = /\b(perc|percussion|club|shaker|tamb|conga|bongo|cowbell|wood|block|triangle|bell|loop)\b/.test(combined);

  if (isKick) {
    return { primary: ['kicks'], secondary: ['808s', 'toms'], keywords: ['kick', 'punch', 'thud', '909', '808'] };
  }
  if (is808) {
    return { primary: ['808s'], secondary: ['kicks'], keywords: ['808', 'sub', 'bass'] };
  }
  if (isOpenHat) {
    return { primary: ['open_hats'], secondary: ['cymbals', 'hihats', 'closed_hats'], keywords: ['open', 'hat', 'sizzle', 'shimmer'] };
  }
  if (isCymbal) {
    return { primary: ['cymbals'], secondary: ['open_hats', 'hihats'], keywords: ['crash', 'ride', 'cymbal', 'sizzle'] };
  }
  if (isClap && !isSnare) {
    return { primary: ['claps'], secondary: ['snares', 'percs'], keywords: ['clap', 'snap', 'handclap'] };
  }
  if (isSnare) {
    return { primary: ['snares'], secondary: ['claps', 'percs'], keywords: ['snare', 'crack', 'clap', 'rim'] };
  }
  if (isClosedHat && isPerc) {
    return { primary: ['closed_hats', 'percs'], secondary: ['open_hats', 'hihats', 'cymbals'], keywords: ['hat', 'perc', 'club', 'shaker', 'groove'] };
  }
  if (isClosedHat) {
    return { primary: ['closed_hats', 'hihats'], secondary: ['open_hats', 'percs'], keywords: ['closed', 'hat', 'tight', 'hi-hat'] };
  }
  if (isTom) {
    return { primary: ['toms'], secondary: ['percs', 'kicks'], keywords: ['tom', 'fill'] };
  }
  if (isPerc) {
    return { primary: ['percs'], secondary: ['toms', 'closed_hats', 'fx'], keywords: ['perc', 'percussion', 'club', 'shaker', 'wood', 'metal'] };
  }
  if (isVox) {
    return { primary: ['vox'], secondary: ['fx', 'percs'], keywords: ['vox', 'vocal', 'chant'] };
  }
  if (isFx) {
    return { primary: ['fx'], secondary: ['percs', 'cymbals', 'vox'], keywords: ['fx', 'hit', 'pluck', 'riser'] };
  }
  return { primary: ['percs', 'kicks', 'snares'], secondary: ['closed_hats', 'open_hats', 'claps', 'fx'], keywords: [] };
}

function stableHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function selectBestVaultSample(
  pool: SampleVaultItem[],
  instName: string,
  rawPlugin: string,
  sourceGoal: string,
  recipe: BeatRecipe,
  usedIds: Set<string>
): SampleVaultItem | undefined {
  if (pool.length === 0) return undefined;

  const target = inferRoleTarget(instName, rawPlugin, sourceGoal);
  const contextTokens = `${instName} ${rawPlugin.replace(/^sample\s*vault\s*:\s*/i, '')} ${sourceGoal} ${recipe.style || ''} ${recipe.title || ''}`
    .toLowerCase()
    .split(/[^a-z0-9#]+/)
    .filter(w => w.length >= 3 && w !== 'sample' && w !== 'vault');
  const recipeRoot = extractRootKey(recipe.recommendedScale);

  const scored = pool.map(sample => {
    let score = 0;
    const cat = sample.category;

    if (target.primary.includes(cat)) {
      score += 120;
      if (cat === 'hihats') {
        // Disambiguate legacy hihats category by decayMs
        if (target.primary.includes('open_hats') && sample.decayMs >= 140) score += 25;
        if (target.primary.includes('closed_hats') && sample.decayMs < 140) score += 25;
      }
    } else if (target.secondary.includes(cat)) {
      score += 65;
    }

    const sampleSearchText = `${sample.name} ${sample.exactType || ''} ${(sample.tags || []).join(' ')}`.toLowerCase();

    for (const kw of target.keywords) {
      if (sampleSearchText.includes(kw)) score += 12;
    }
    for (const tok of contextTokens) {
      if (sampleSearchText.includes(tok)) score += 14;
    }

    if (recipeRoot && extractRootKey(sample.detectedKey) === recipeRoot) {
      score += 10;
    }
    if (sample.isFavorite) {
      score += 6;
    }
    if (!usedIds.has(sample.id)) {
      score += 8;
    }

    return { sample, score };
  });

  scored.sort((a, b) => b.score - a.score);
  const topScore = scored[0].score;
  const tiedTop = scored.filter(s => s.score >= topScore - 4);
  const seed = stableHash(`${recipe.title || ''}:${instName}:${rawPlugin}`);
  const picked = tiedTop[seed % tiedTop.length].sample;
  usedIds.add(picked.id);
  return picked;
}

function shouldSanitizeInstrument(instName: string, plugin: string): boolean {
  const pluginTrim = (plugin || '').trim();
  const pluginLower = pluginTrim.toLowerCase();
  const nameLower = (instName || '').toLowerCase();

  if (pluginLower.includes('sample vault')) return true;
  if (/^(none|placeholder|tbd|unknown|one-?shot)$/i.test(pluginTrim)) return true;

  // Preserve legitimate JSFX or known VST instruments (SubLab, Serum, Xpand, etc.) unless empty
  if (!pluginTrim) {
    return /\b(kick|snare|clap|hi-?hat|hihat|hat|open\s*hat|perc|cymbal|crash|ride|tom|shaker|rim)\b/.test(nameLower);
  }
  return false;
}

/**
 * Ensures every "Sample Vault: ..." reference in a BeatRecipe points to an actual sample
 * in the user's active Sample Vault (`bg_sample_vault_items`, falling back to Cosmos defaults only if empty).
 */
export function ensureRealVaultSamples(recipe: BeatRecipe, userVault?: SampleVaultItem[]): BeatRecipe {
  if (!recipe) return recipe;
  const pool = getActiveSampleVaultItems(userVault);
  if (pool.length === 0) return recipe;

  const usedIds = new Set<string>();

  if (Array.isArray(recipe.instruments)) {
    // First pass: register any instruments whose Sample Vault reference is already an exact real vault match
    const resolvedPlugins = recipe.instruments.map(inst => {
      const rawPlugin = inst.plugin || '';
      if (rawPlugin.toLowerCase().includes('sample vault')) {
        const exact = findExactVaultMatch(rawPlugin, pool);
        if (exact) {
          usedIds.add(exact.id);
          return `Sample Vault: ${exact.name}`;
        }
      }
      return null;
    });

    recipe.instruments = recipe.instruments.map((inst, idx) => {
      const alreadyValid = resolvedPlugins[idx];
      if (alreadyValid) {
        return { ...inst, plugin: alreadyValid };
      }

      const rawPlugin = inst.plugin || '';
      if (shouldSanitizeInstrument(inst.name || '', rawPlugin)) {
        const chosen = selectBestVaultSample(
          pool,
          inst.name || 'Percussion',
          rawPlugin,
          inst.sourceSoundGoal || '',
          recipe,
          usedIds
        );
        if (chosen) {
          return { ...inst, plugin: `Sample Vault: ${chosen.name}` };
        }
      }
      return inst;
    });
  }

  // Also sanitize any "Sample Vault: ..." references inside songBreakdown.stemTranscriptions
  if (recipe.songBreakdown?.stemTranscriptions && Array.isArray(recipe.songBreakdown.stemTranscriptions)) {
    recipe.songBreakdown.stemTranscriptions = recipe.songBreakdown.stemTranscriptions.map(stem => {
      if (!stem.sampleVaultMatch || !stem.sampleVaultMatch.toLowerCase().includes('sample vault:')) {
        return stem;
      }

      const parts = stem.sampleVaultMatch.split(',').map(p => p.trim()).filter(Boolean);
      const sanitizedParts = parts.map(part => {
        if (!part.toLowerCase().includes('sample vault:')) return part;
        const exact = findExactVaultMatch(part, pool);
        if (exact) return `Sample Vault: ${exact.name}`;

        const partLower = part.toLowerCase();
        const roleHint =
          partLower.includes('kick') ? 'Kick' :
          partLower.includes('clap') ? 'Clap' :
          partLower.includes('snare') ? 'Snare' :
          partLower.includes('open') ? 'Open Hat' :
          partLower.includes('hat') ? 'Hi-Hat' :
          stem.stemName || 'Percussion';

        const chosen = selectBestVaultSample(
          pool,
          roleHint,
          part,
          stem.soundSourceGoal || '',
          recipe,
          usedIds
        );
        return chosen ? `Sample Vault: ${chosen.name}` : part;
      });

      return { ...stem, sampleVaultMatch: sanitizedParts.join(', ') };
    });
  }

  return recipe;
}
