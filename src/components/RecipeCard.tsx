import React, { useState, useRef, useEffect } from 'react';
import { BeatRecipe, AppTheme, VSTPlugin, Hardware } from '../types';
import { DrumPatternDisplay } from './DrumPatternDisplay';
import Markdown from 'react-markdown';
import { regeneratePlugin, regenerateTrackingChain } from '../services/geminiService';

// Dynamic import for react-dom/server
const getRenderToStaticMarkup = () => import('react-dom/server').then(m => m.renderToStaticMarkup);
import { RecipeHTMLTemplate } from './RecipeHTMLTemplate';
import { motion } from 'motion/react';
import { Loader2, Download, Music, Save, Cloud, Search, FileCode, RefreshCw, Layers, Activity, Play, Square, Bot, Undo2, Sparkles } from 'lucide-react';
import { getSpecificMixHelp, getGangstaVoxRecipe } from '../services/geminiService';
import { MidiDraggableButton } from './MidiDraggableButton';
import { isMidiCapable, getBeats, generateDrumMidiBaseData, generateMidiTrack, getFullSongArrangement } from '../utils/midiGenerator';
import MidiWriter from 'midi-writer-js';
import { generateAllMidiZip, StudioMidiZipBundle } from '../utils/exportAllMidi';
import {
  buildBgChainSlots,
  buildRecipePresetFiles,
  collectRecipeChainPlugins,
  generateChainPresetsZipBlob,
  generatePresetPowerShellScript,
  generatePresetShellScript,
  uint8ToBase64,
} from '../utils/presetBinaryEngine';
import { generateDawProjectFromBeatRecipe } from '../utils/dawprojectUtils';
import { stopMidiPreview } from '../utils/midiPlayer';
import { ErrorModal } from './ErrorModal';
import { useTranslation } from 'react-i18next';
import { StudioCopilotChat } from './StudioCopilotChat';

interface RecipeCardProps {
  recipe: BeatRecipe;
  isSaved: boolean;
  onSave: (recipe: BeatRecipe) => void;
  theme?: AppTheme;
  dawType?: string | null;
  plugins?: VSTPlugin[];
  analogHardware?: Hardware[];
  drumKits?: Hardware[];
  onCloudBackupRecipe?: (recipe: BeatRecipe) => Promise<void>;
  geminiFileUri?: string;
  onLogReceipt?: (action: string, cost: number) => void;
  onCorrectPlugin?: (pluginName: string, corrections: { parameter: string, value: string }[], version: string) => Promise<{ success: boolean, message: string, plugin?: VSTPlugin }>;
  onContactSupport?: (pluginInfo: any) => void;
  onMinimize?: () => void;
  isMultiBandMode?: boolean;
  reaperSyncPin?: string | null;
  reaperSyncEmail?: string | null;
  isJsfxMode?: boolean;
  userEmail?: string | null;
  stemWavs?: Record<string, Blob> | null;
}

import { PluginBubble } from './PluginBubble';
// ...
export const RecipeCard: React.FC<RecipeCardProps> = ({ recipe: initialRecipe, isSaved, onSave, theme = 'coldest', dawType, plugins = [], analogHardware = [], drumKits = [], onCloudBackupRecipe, geminiFileUri, onLogReceipt, onCorrectPlugin, onContactSupport, onMinimize, isMultiBandMode = false, reaperSyncPin, reaperSyncEmail, isJsfxMode = false, userEmail, stemWavs }) => {
  const { t, i18n } = useTranslation();
  const [recipe, setRecipe] = useState(initialRecipe);
  const [regeneratingPluginId, setRegeneratingPluginId] = useState<string | null>(null);
  const [refreshPools, setRefreshPools] = useState<Record<string, string[]>>({});
  const [showCopilot, setShowCopilot] = useState(false);
  const [undoStack, setUndoStack] = useState<{ snapshot: BeatRecipe; summary: string }[]>([]);
  const [copilotBanner, setCopilotBanner] = useState<{ message: string; timestamp: number } | null>(null);
  const topRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setRecipe(initialRecipe);
  }, [initialRecipe]);

  const handleApplyCoPilotRecipeMutation = (mutation: any) => {
    if (!mutation) return;

    // Save previous snapshot for instant undo
    setUndoStack(prev => [...prev, { snapshot: JSON.parse(JSON.stringify(recipe)), summary: mutation.summary || 'Co-Pilot Edit' }]);

    const updated = JSON.parse(JSON.stringify(recipe)) as BeatRecipe;
    let targetPluginId: string | null = null;

    if (mutation.type === 'update_parameters') {
      const updates: { parameter: string; value: string; explanation?: string }[] = mutation.parameterUpdates || [];
      const targetName = (mutation.target?.pluginName || '').toLowerCase();
      const trackName = (mutation.target?.trackName || '').toLowerCase();

      let matched = false;

      // 1. Search in instruments fxPlugins & deepDive
      if (Array.isArray(updated.instruments)) {
        for (let tIdx = 0; tIdx < updated.instruments.length; tIdx++) {
          const track = updated.instruments[tIdx];
          const trackMatches = !trackName || track.name.toLowerCase().includes(trackName);

          if (Array.isArray(track.fxPlugins)) {
            for (let fIdx = 0; fIdx < track.fxPlugins.length; fIdx++) {
              const fx = track.fxPlugins[fIdx];
              if (!targetName || fx.name.toLowerCase().includes(targetName) || (trackMatches && updates.length > 0)) {
                fx.deepDive = fx.deepDive || [];
                updates.forEach(u => {
                  const existingParam = fx.deepDive.find((p: any) => p.parameter.toLowerCase() === u.parameter.toLowerCase());
                  if (existingParam) {
                    existingParam.value = u.value;
                    if (u.explanation) existingParam.explanation = u.explanation;
                    existingParam.isCopilotUpdated = true;
                  } else {
                    fx.deepDive.push({ parameter: u.parameter, value: u.value, explanation: u.explanation || '', isCopilotUpdated: true });
                  }
                });
                fx.isCopilotUpdated = true;
                targetPluginId = `track-${tIdx}-${fIdx}`;
                matched = true;
                break;
              }
            }
          }
          if (matched) break;

          if (trackMatches && Array.isArray(track.deepDive)) {
            updates.forEach(u => {
              const existingParam = track.deepDive.find((p: any) => p.parameter.toLowerCase() === u.parameter.toLowerCase());
              if (existingParam) {
                existingParam.value = u.value;
                if (u.explanation) existingParam.explanation = u.explanation;
                existingParam.isCopilotUpdated = true;
              } else {
                track.deepDive.push({ parameter: u.parameter, value: u.value, explanation: u.explanation || '', isCopilotUpdated: true });
              }
            });
            (track as any).isCopilotUpdated = true;
            targetPluginId = `instrument-${tIdx}-0`;
            matched = true;
            break;
          }
        }
      }

      // 2. Search in masterPlugins
      if (!matched && Array.isArray(updated.masterPlugins)) {
        for (let mIdx = 0; mIdx < updated.masterPlugins.length; mIdx++) {
          const mp = updated.masterPlugins[mIdx];
          if (!targetName || mp.name.toLowerCase().includes(targetName)) {
            mp.deepDive = mp.deepDive || [];
            updates.forEach(u => {
              const existingParam = mp.deepDive.find((p: any) => p.parameter.toLowerCase() === u.parameter.toLowerCase());
              if (existingParam) {
                existingParam.value = u.value;
                if (u.explanation) existingParam.explanation = u.explanation;
                existingParam.isCopilotUpdated = true;
              } else {
                mp.deepDive.push({ parameter: u.parameter, value: u.value, explanation: u.explanation || '', isCopilotUpdated: true });
              }
            });
            mp.isCopilotUpdated = true;
            targetPluginId = `master-0-${mIdx}`;
            matched = true;
            break;
          }
        }
      }

      // 3. Search in busses
      if (!matched && Array.isArray(updated.busses)) {
        for (let bIdx = 0; bIdx < updated.busses.length; bIdx++) {
          const bus = updated.busses[bIdx];
          if (Array.isArray(bus.fxPlugins)) {
            for (let fIdx = 0; fIdx < bus.fxPlugins.length; fIdx++) {
              const fx = bus.fxPlugins[fIdx];
              if (!targetName || fx.name.toLowerCase().includes(targetName)) {
                fx.deepDive = fx.deepDive || [];
                updates.forEach(u => {
                  const existingParam = fx.deepDive.find((p: any) => p.parameter.toLowerCase() === u.parameter.toLowerCase());
                  if (existingParam) {
                    existingParam.value = u.value;
                    if (u.explanation) existingParam.explanation = u.explanation;
                    existingParam.isCopilotUpdated = true;
                  } else {
                    fx.deepDive.push({ parameter: u.parameter, value: u.value, explanation: u.explanation || '', isCopilotUpdated: true });
                  }
                });
                fx.isCopilotUpdated = true;
                targetPluginId = `bus-${bIdx}-${fIdx}`;
                matched = true;
                break;
              }
            }
          }
          if (matched) break;
        }
      }
    } else if (mutation.type === 'add_plugin') {
      const newPlug = {
        ...mutation.newPlugin,
        isCopilotUpdated: true,
        deepDive: (mutation.newPlugin?.deepDive || []).map((p: any) => ({ ...p, isCopilotUpdated: true }))
      };

      const dest = (mutation.target?.destination || '').toLowerCase();
      const trackName = (mutation.target?.trackName || '').toLowerCase();

      if (dest === 'master' || trackName.includes('master')) {
        updated.masterPlugins = [...(updated.masterPlugins || []), newPlug];
        targetPluginId = `master-0-${updated.masterPlugins.length - 1}`;
      } else if (dest === 'bus' || trackName.includes('bus')) {
        let bIdx = updated.busses?.findIndex(b => b.name.toLowerCase().includes(trackName)) ?? -1;
        if (bIdx === -1) bIdx = 0;
        if (updated.busses?.[bIdx]) {
          updated.busses[bIdx].fxPlugins = [...(updated.busses[bIdx].fxPlugins || []), newPlug];
          targetPluginId = `bus-${bIdx}-${updated.busses[bIdx].fxPlugins.length - 1}`;
        }
      } else {
        let tIdx = updated.instruments?.findIndex(t => t.name.toLowerCase().includes(trackName)) ?? -1;
        if (tIdx === -1) tIdx = 0;
        if (updated.instruments?.[tIdx]) {
          updated.instruments[tIdx].fxPlugins = [...(updated.instruments[tIdx].fxPlugins || []), newPlug];
          targetPluginId = `track-${tIdx}-${updated.instruments[tIdx].fxPlugins.length - 1}`;
        }
      }
    } else if (mutation.type === 'replace_plugin') {
      const newPlug = {
        ...mutation.newPlugin,
        isCopilotUpdated: true,
        deepDive: (mutation.newPlugin?.deepDive || []).map((p: any) => ({ ...p, isCopilotUpdated: true }))
      };
      const targetName = (mutation.target?.pluginName || '').toLowerCase();

      if (Array.isArray(updated.instruments)) {
        updated.instruments.forEach((t, tIdx) => {
          if (Array.isArray(t.fxPlugins)) {
            t.fxPlugins.forEach((fx, fIdx) => {
              if (fx.name.toLowerCase().includes(targetName)) {
                t.fxPlugins[fIdx] = newPlug;
                targetPluginId = `track-${tIdx}-${fIdx}`;
              }
            });
          }
        });
      }

      if (Array.isArray(updated.masterPlugins)) {
        updated.masterPlugins.forEach((mp, mIdx) => {
          if (mp.name.toLowerCase().includes(targetName)) {
            updated.masterPlugins[mIdx] = newPlug;
            targetPluginId = `master-0-${mIdx}`;
          }
        });
      }
    }

    setRecipe(updated);
    setCopilotBanner({ message: mutation.summary || 'Co-Pilot updated recipe', timestamp: Date.now() });

    // Trigger the exact refresh animation on the target plugin
    if (targetPluginId) {
      setRegeneratingPluginId(targetPluginId);
      setTimeout(() => setRegeneratingPluginId(null), 850);
    }
  };

  const handleUndoCoPilot = () => {
    if (undoStack.length === 0) return;
    const last = undoStack[undoStack.length - 1];
    setUndoStack(prev => prev.slice(0, -1));
    setRecipe(last.snapshot);
    setCopilotBanner({ message: `↩ Reverted: ${last.summary}`, timestamp: Date.now() });
    setRegeneratingPluginId('undo-flash');
    setTimeout(() => setRegeneratingPluginId(null), 600);
  };

  const targetTotalBars = recipe.totalBars || (recipe.audioDuration && recipe.bpm ? Math.ceil((recipe.audioDuration * recipe.bpm) / 240) : undefined);

  const handleRegenerate = async (plugin: any, trackIdx: number, pluginIdx: number, type: 'track' | 'bus' | 'layer' | 'master' | 'instrument' | 'instrument-params' | 'vocal-track' | 'vocal-track-params' | 'vocal-track-fx' | 'tracking-unison' | 'tracking-insert' | 'drum-fx') => {
    const pluginId = `${type}-${trackIdx}-${pluginIdx}`;
    setRegeneratingPluginId(pluginId);
    try {
      const pluginName = (type === 'instrument' || type === 'instrument-params' || type === 'vocal-track' || type === 'vocal-track-params') 
        ? (plugin.plugin || plugin.name) 
        : plugin.name;
        
      const currentPool = refreshPools[pluginId] || [pluginName];
      const newPlugin = await regeneratePlugin(pluginName, plugin.deepDive || [], recipe, plugins || [], i18n.language, currentPool, analogHardware);
      if (onLogReceipt) onLogReceipt('Regenerate Plugin', 2);
      
      if (newPlugin) {
        setRefreshPools(prev => ({
          ...prev,
          [pluginId]: [...currentPool, newPlugin.name]
        }));
        const updatedRecipe = { ...recipe };
        if (type === 'track') {
          updatedRecipe.instruments[trackIdx].fxPlugins[pluginIdx] = newPlugin;
        } else if (type === 'bus') {
          updatedRecipe.busses[trackIdx].fxPlugins[pluginIdx] = newPlugin;
        } else if (type === 'layer') {
          if (updatedRecipe.vocalElements) {
             updatedRecipe.vocalElements.vocalTracks[trackIdx].fxPlugins[pluginIdx] = newPlugin;
          }
        } else if (type === 'master') {
          updatedRecipe.masterPlugins[pluginIdx] = newPlugin;
        } else if (type === 'instrument') {
          updatedRecipe.instruments[trackIdx].plugin = newPlugin.name;
          updatedRecipe.instruments[trackIdx].deepDive = newPlugin.deepDive;
        } else if (type === 'instrument-params') {
          updatedRecipe.instruments[trackIdx].deepDive = newPlugin.deepDive;
        } else if (type === 'vocal-track') {
          if (updatedRecipe.gangstaVox) {
            (updatedRecipe.gangstaVox.vocalTracks[trackIdx] as any).plugin = newPlugin.name;
            updatedRecipe.gangstaVox.vocalTracks[trackIdx].deepDive = newPlugin.deepDive;
          } else if (updatedRecipe.vocalElements) {
            (updatedRecipe.vocalElements.vocalTracks[trackIdx] as any).plugin = newPlugin.name;
            updatedRecipe.vocalElements.vocalTracks[trackIdx].deepDive = newPlugin.deepDive;
          }
        } else if (type === 'vocal-track-params') {
          if (updatedRecipe.gangstaVox) {
            updatedRecipe.gangstaVox.vocalTracks[trackIdx].deepDive = newPlugin.deepDive;
          } else if (updatedRecipe.vocalElements) {
            updatedRecipe.vocalElements.vocalTracks[trackIdx].deepDive = newPlugin.deepDive;
          }
        } else if (type === 'vocal-track-fx') {
          if (updatedRecipe.gangstaVox) {
            updatedRecipe.gangstaVox.vocalTracks[trackIdx].fxPlugins[pluginIdx] = newPlugin;
          } else if (updatedRecipe.vocalElements) {
            updatedRecipe.vocalElements.vocalTracks[trackIdx].fxPlugins[pluginIdx] = newPlugin;
          }
        } else if (type === 'tracking-unison') {
          if (updatedRecipe.gangstaVox?.trackingChain) {
            updatedRecipe.gangstaVox.trackingChain.unisonPlugin = newPlugin;
          }
        } else if (type === 'tracking-insert') {
          if (updatedRecipe.gangstaVox?.trackingChain) {
            updatedRecipe.gangstaVox.trackingChain.inserts[pluginIdx] = newPlugin;
          }
        } else if (type === 'drum-fx') {
          const drumFxKeys = ['kickFXPlugins', 'snareFXPlugins', 'hiHatFXPlugins', 'clapFXPlugins', 'bassFXPlugins'] as const;
          const drumKey = drumFxKeys[trackIdx];
          if (drumKey && updatedRecipe.drumKitAdvice?.[drumKey]) {
            (updatedRecipe.drumKitAdvice[drumKey] as any[])[pluginIdx] = newPlugin;
          }
        }
        setRecipe(updatedRecipe);
      }
    } catch (e) {
      console.error(e);
      alert(t('failed_to_regenerate'));
    } finally {
      setRegeneratingPluginId(null);
    }
  }

  const handleUpdatePluginParameters = (type: 'instrument' | 'bus' | 'master' | 'instrument_fx' | 'bus_fx' | 'layer_fx' | 'tracking-unison' | 'tracking-insert' | 'tracking-aux1' | 'tracking-aux2' | 'drum_fx', index: number, fxIndex: number, newParams: any[]) => {
    const updatedRecipe = { ...recipe };
    if (type === 'master') {
      if (updatedRecipe.masterPlugins?.[index]) {
        updatedRecipe.masterPlugins[index] = {
          ...updatedRecipe.masterPlugins[index],
          deepDive: newParams
        };
      }
    } else if (type === 'instrument') {
      if (updatedRecipe.instruments?.[index]) {
        updatedRecipe.instruments[index] = {
          ...updatedRecipe.instruments[index],
          deepDive: newParams
        };
      }
    } else if (type === 'instrument_fx') {
      if (updatedRecipe.instruments?.[index]?.fxPlugins?.[fxIndex]) {
        updatedRecipe.instruments[index].fxPlugins[fxIndex] = {
          ...updatedRecipe.instruments[index].fxPlugins[fxIndex],
          deepDive: newParams
        };
      }
    } else if (type === 'bus') {
      if (updatedRecipe.busses?.[index]) {
        updatedRecipe.busses[index] = {
          ...updatedRecipe.busses[index],
          deepDive: newParams
        } as any;
      }
    } else if (type === 'bus_fx') {
      if (updatedRecipe.busses?.[index]?.fxPlugins?.[fxIndex]) {
        updatedRecipe.busses[index].fxPlugins[fxIndex] = {
          ...updatedRecipe.busses[index].fxPlugins[fxIndex],
          deepDive: newParams
        };
      }
    } else if (type === 'layer_fx') {
      if (updatedRecipe.gangstaVox?.vocalTracks?.[index]?.fxPlugins?.[fxIndex]) {
        updatedRecipe.gangstaVox.vocalTracks[index].fxPlugins[fxIndex] = {
          ...updatedRecipe.gangstaVox.vocalTracks[index].fxPlugins[fxIndex],
          deepDive: newParams
        };
      } else if (updatedRecipe.vocalElements?.vocalTracks?.[index]?.fxPlugins?.[fxIndex]) {
        updatedRecipe.vocalElements.vocalTracks[index].fxPlugins[fxIndex] = {
          ...updatedRecipe.vocalElements.vocalTracks[index].fxPlugins[fxIndex],
          deepDive: newParams
        };
      }
    } else if (type === 'tracking-unison') {
      if (updatedRecipe.gangstaVox?.trackingChain?.unisonPlugin) {
        updatedRecipe.gangstaVox.trackingChain.unisonPlugin = {
          ...updatedRecipe.gangstaVox.trackingChain.unisonPlugin,
          deepDive: newParams
        };
      }
    } else if (type === 'tracking-insert') {
      if (updatedRecipe.gangstaVox?.trackingChain?.inserts?.[fxIndex]) {
        updatedRecipe.gangstaVox.trackingChain.inserts[fxIndex] = {
          ...updatedRecipe.gangstaVox.trackingChain.inserts[fxIndex],
          deepDive: newParams
        };
      }
    } else if (type === 'tracking-aux1') {
      if (updatedRecipe.gangstaVox?.trackingChain?.aux1?.[fxIndex]) {
        updatedRecipe.gangstaVox.trackingChain.aux1[fxIndex] = {
          ...updatedRecipe.gangstaVox.trackingChain.aux1[fxIndex],
          deepDive: newParams
        };
      }
    } else if (type === 'tracking-aux2') {
      if (updatedRecipe.gangstaVox?.trackingChain?.aux2?.[fxIndex]) {
        updatedRecipe.gangstaVox.trackingChain.aux2[fxIndex] = {
          ...updatedRecipe.gangstaVox.trackingChain.aux2[fxIndex],
          deepDive: newParams
        };
      }
    } else if (type === 'drum_fx') {
      const drumFxKeys = ['kickFXPlugins', 'snareFXPlugins', 'hiHatFXPlugins', 'clapFXPlugins', 'bassFXPlugins'] as const;
      const drumKey = drumFxKeys[index];
      const fxList = drumKey ? (updatedRecipe.drumKitAdvice?.[drumKey] as any[]) : undefined;
      if (fxList?.[fxIndex]) {
        fxList[fxIndex] = {
          ...fxList[fxIndex],
          deepDive: newParams
        };
      }
    }
    setRecipe(updatedRecipe);
    onSave(updatedRecipe);
  };

  const [expanded, setExpanded] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isDownloadingPresets, setIsDownloadingPresets] = useState(false);

  const [isPushingSync, setIsPushingSync] = useState(false);
  const [syncPin, setSyncPin] = useState<string | null>(null);
  const [syncEmail, setSyncEmail] = useState<string>(() => reaperSyncEmail || localStorage.getItem('beatgangsta_sync_email') || '');
  const [showEmailInput, setShowEmailInput] = useState(false);
  const [showSyncSuccess, setShowSyncSuccess] = useState(false);

  useEffect(() => {
    if (reaperSyncEmail) {
      setSyncEmail(reaperSyncEmail);
    }
  }, [reaperSyncEmail]);

  const getParamSyncValue = (pluginName: string, paramName: string, rawValue: any): number | null => {
    const valStr = String(rawValue).trim();
    const lowerPlugin = pluginName.toLowerCase();
    
    if (lowerPlugin.includes('reeq') || lowerPlugin.includes('rejj')) {
      const lowerParam = paramName.toLowerCase();
      if (lowerParam.includes('type')) {
        const valLower = valStr.toLowerCase();
        if (valLower.includes('bell') || valLower.includes('peak') || valLower.includes('parametric')) return 0;
        if (valLower.includes('low shelf') || valLower.includes('lowshelf')) return 1;
        if (valLower.includes('high shelf') || valLower.includes('highshelf')) return 2;
        if (valLower.includes('low pass') || valLower.includes('lowpass') || valLower.includes('high cut') || valLower.includes('highcut')) return 3;
        if (valLower.includes('high pass') || valLower.includes('highpass') || valLower.includes('low cut') || valLower.includes('lowcut')) return 4;
        if (valLower.includes('notch')) return 6;
      }
    }
    
    const numVal = parseFloat(valStr.replace(/[^0-9.-]/g, ''));
    return isNaN(numVal) ? null : numVal;
  };

  const getParamModulationLine = (fxName: string, dive: { parameter: string; value: string; explanation?: string }): string => {
    const fxLower = fxName.toLowerCase();
    const paramLower = (dive.parameter || '').toLowerCase();
    const expLower = (dive.explanation || '').toLowerCase();
    const valLower = (dive.value || '').toLowerCase();

    if (
      (fxLower.includes('reeq') || fxLower.includes('rejj')) &&
      paramLower.includes('gain') &&
      (expLower.includes('dynamic') || expLower.includes('modulat') || expLower.includes('duck') || expLower.includes('sidechain') || expLower.includes('compress') || expLower.includes('expansion') ||
       valLower.includes('dynamic') || valLower.includes('modulat') || valLower.includes('duck'))
    ) {
      let dir = 1; // Negative / ducking
      if (expLower.includes('boost') || expLower.includes('expand') || expLower.includes('positive') || valLower.includes('boost')) {
        dir = 0; // Positive / boost
      }

      let chan = 0; // 1+2 self
      if (expLower.includes('sidechain') || expLower.includes('aux') || valLower.includes('sidechain')) {
        chan = 3; // 3+4 sidechain
      }

      return `PARAM_MOD|${dive.parameter}|active=1;chan=${chan};dir=${dir};strength=0.5;attack=10;release=100\n`;
    }
    return '';
  };

  const handlePushReaperSync = async () => {
    if (!syncEmail) {
      setShowEmailInput(true);
      return;
    }

    try {
      let txtContent = "# TYPE: RECIPE\n";
      if (recipe.bpm) {
        txtContent += `TEMPO|${recipe.bpm}\n`;
      }
      if (recipe.recommendedScale) {
        txtContent += `KEY|${recipe.recommendedScale}\n`;
      }

      let currentBeatAcc = 0;
      const songStructure = getFullSongArrangement(recipe.detectedSectionLengths, targetTotalBars);
      
      for (const part of songStructure) {
        if (recipe.drumPatterns || recipe.arrangement) {
          txtContent += `MARKER|${currentBeatAcc/4 + 1}|${part.label.toUpperCase()}\n`;
          txtContent += `REGION|${currentBeatAcc}|${currentBeatAcc + (part.bars * 4)}|${part.label.toUpperCase()}\n`;
        }
        currentBeatAcc += part.bars * 4;
      }

      const instruments = recipe.isGangstaVox ? recipe.gangstaVox?.vocalTracks || [] : recipe.instruments || [];
      
      instruments.forEach(inst => {
        txtContent += `TRACK|${inst.name}\n`;
        
        const instNameLower = inst.name.toLowerCase();
        const isDrumsRole = (inst as any).role ? ((inst as any).role.toLowerCase() === 'drums' || (inst as any).role.toLowerCase() === 'kick' || (inst as any).role.toLowerCase() === 'snare' || (inst as any).role.toLowerCase() === 'hihat' || (inst as any).role.toLowerCase() === '808' || (inst as any).role.toLowerCase() === 'bass') : (instNameLower.includes('drum') || instNameLower.includes('kick') || instNameLower.includes('snare') || instNameLower.includes('hat') || instNameLower.includes('perc') || instNameLower.includes('clap'));
        
        let color = '#ffffff';
        if (isDrumsRole) color = '#ff5555';
        else if (instNameLower.includes('bass') || instNameLower.includes('808')) color = '#5555ff';
        else if (instNameLower.includes('key') || instNameLower.includes('piano') || instNameLower.includes('synth')) color = '#55ff55';
        else if (instNameLower.includes('pad') || instNameLower.includes('string')) color = '#ffff55';
        else if (instNameLower.includes('vox') || instNameLower.includes('vocal')) color = '#ff55ff';
        else color = '#55ffff';
        txtContent += `COLOR|${color}\n`;
        
        if (inst.busSend) {
          txtContent += `BUS_SEND|${inst.busSend}\n`;
        }

        if (inst.fxPlugins) {
          inst.fxPlugins.forEach(req => {
            txtContent += `FX|${req.name}\n`;
            if (req.deepDive && (req.name.startsWith('JS:') || req.name.toLowerCase().includes('reeq') || req.name.toLowerCase().includes('rejj'))) {
              req.deepDive.forEach(dive => {
                const numVal = getParamSyncValue(req.name, dive.parameter, dive.value);
                if (numVal !== null && dive.parameter) {
                  txtContent += `PARAM|${dive.parameter}|${numVal}\n`;
                  txtContent += getParamModulationLine(req.name, dive);
                }
              });
            }
          });
        }
        // Saike Smooth as last plugin on every track
        const hasSmoothInst = inst.fxPlugins ? inst.fxPlugins.some(p => p.name.toLowerCase().includes('smooth')) : false;
        if (!hasSmoothInst) {
          txtContent += `FX|JS: Saike Saike Smooth\n`;
        }
        
        if (isDrumsRole && recipe.drumPatterns) {
           try {
             let currentBeat = 0;
             for (const part of songStructure) {
               const pattern = (recipe.drumPatterns as any)[part.section] || recipe.drumPatterns.hook || recipe.drumPatterns.verse;
               if (pattern) {
                 const midiBytes = generateDrumMidiBaseData(pattern, recipe.title, part.section, recipe.bpm || 120, true, part.bars as any);
                 const base64Midi = window.btoa(String.fromCharCode.apply(null, Array.from(midiBytes)));
                 txtContent += `MIDI_FILE|${inst.name}|${currentBeat}|${part.bars} Bar ${part.label.toUpperCase()}|${base64Midi}\n`;
               }
               currentBeat += part.bars * 4;
             }
           } catch (e) {
             console.error("Failed to generate MIDI_FILE for drums", inst.name, e);
           }
        } else if (isMidiCapable(inst.name, inst.loopGuide || '')) {
           try {
             let currentBeat = 0;
             for (const part of songStructure) {
               let sectionMidiNotes: any = [];
               if (Array.isArray(inst.midiNotes)) {
                 sectionMidiNotes = inst.midiNotes;
               } else if (inst.midiNotes && typeof inst.midiNotes === 'object') {
                 sectionMidiNotes = (inst.midiNotes as any)[part.section] || (inst.midiNotes as any).hook || (inst.midiNotes as any).verse || [];
               }
               
               if (sectionMidiNotes && sectionMidiNotes.length > 0) {
                 const track = generateMidiTrack(inst.name, inst.loopGuide || '', recipe.bpm || 120, part.bars as any, 'A', recipe.title, sectionMidiNotes);
                 const write = new MidiWriter.Writer([track]);
                 const midiBytes = write.buildFile();
                 const base64Midi = window.btoa(String.fromCharCode.apply(null, Array.from(midiBytes)));
                 txtContent += `MIDI_FILE|${inst.name}|${currentBeat}|${part.bars} Bar ${part.label.toUpperCase()}|${base64Midi}\n`;
               } else {
                 const variation = (part.label.includes('2') || part.label.includes('4')) ? 'B' : 'A';
                 const track = generateMidiTrack(inst.name, inst.loopGuide || '', recipe.bpm || 120, Math.min(8, part.bars) as any, variation, recipe.title);
                 const write = new MidiWriter.Writer([track]);
                 const midiBytes = write.buildFile();
                 const base64Midi = window.btoa(String.fromCharCode.apply(null, Array.from(midiBytes)));
                 txtContent += `MIDI_FILE|${inst.name}|${currentBeat}|${part.bars} Bar ${part.label.toUpperCase()}|${base64Midi}\n`;
               }
               currentBeat += part.bars * 4;
             }
           } catch (e) {
             console.error("Failed to generate MIDI_FILE for inst", inst.name, e);
           }
        }
      });
      
      const buses = recipe.busses || [];
      buses.forEach(bus => {
        txtContent += `TRACK|${bus.name}\n`;
        if (bus.fxPlugins) {
          bus.fxPlugins.forEach(req => {
            txtContent += `FX|${req.name}\n`;
            if (req.deepDive && (req.name.startsWith('JS:') || req.name.toLowerCase().includes('reeq') || req.name.toLowerCase().includes('rejj'))) {
              req.deepDive.forEach(dive => {
                const numVal = getParamSyncValue(req.name, dive.parameter, dive.value);
                if (numVal !== null && dive.parameter) {
                  txtContent += `PARAM|${dive.parameter}|${numVal}\n`;
                  txtContent += getParamModulationLine(req.name, dive);
                }
              });
            }
          });
        }
        // Saike Smooth as last plugin on every track (bus)
        const hasSmoothBus = bus.fxPlugins ? bus.fxPlugins.some(p => p.name.toLowerCase().includes('smooth')) : false;
        if (!hasSmoothBus) {
          txtContent += `FX|JS: Saike Saike Smooth\n`;
        }
      });

      if (recipe.masterPlugins && recipe.masterPlugins.length > 0) {
        txtContent += `TRACK|Master\n`;
        txtContent += `VOL|-3.5\n`;
        txtContent += `PAN|0\n`;
        recipe.masterPlugins.forEach(req => {
            txtContent += `FX|${req.name}\n`;
            if (req.deepDive && (req.name.startsWith('JS:') || req.name.toLowerCase().includes('reeq') || req.name.toLowerCase().includes('rejj'))) {
              req.deepDive.forEach(dive => {
                const numVal = getParamSyncValue(req.name, dive.parameter, dive.value);
                if (numVal !== null && dive.parameter) {
                  txtContent += `PARAM|${dive.parameter}|${numVal}\n`;
                  txtContent += getParamModulationLine(req.name, dive);
                }
              });
              
              if (req.name.toLowerCase().includes('limit')) {
                txtContent += `AUTO|Threshold|-1,-3.5;16,-3.5;32,-4.0;64,-4.5\n`;
              }
            }
        });
      }
      
      localStorage.setItem('beatgangsta_sync_email', syncEmail.trim());

      setIsPushingSync(true);
      const generatedPin = reaperSyncPin || Math.floor(1000 + Math.random() * 9000).toString(); // 4 digit pin
      
      const res = await fetch('/api/reaper-sync/push', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          email: syncEmail.trim().toLowerCase(),
          pin: generatedPin,
          payload: txtContent
        })
      });
      
      if (!res.ok) {
        let errCode = "ERR_REAPER_SYNC_PUSH_FAILED";
        let errMsg = "Failed to sync";
        try {
          const d = await res.json();
          errCode = d.errorCode || errCode;
          errMsg = d.error || errMsg;
        } catch (_) {}
        throw new Error(`[${errCode}] ${errMsg}`);
      }
      
      setSyncPin(generatedPin);
      setShowSyncSuccess(true);
      setTimeout(() => setShowSyncSuccess(false), 5000);
      setShowEmailInput(false);
    } catch (error: any) {
      console.error("[BG-CONNECT-ERROR] [PUSH_RECIPE_SYNC] failed:", error);
      setErrorModal({
        isOpen: true,
        title: "BeatGangsta Connect Error",
        message: error.message || "Failed to push REAPER Sync to cloud.",
        stack: error.stack || String(error)
      });
    } finally {
      setIsPushingSync(false);
    }
  };

  const lastAutoPushedRecipeTitle = useRef<string | null>(null);

  useEffect(() => {
    const currentEmail = syncEmail || reaperSyncEmail || localStorage.getItem('beatgangsta_sync_email') || '';
    if (isJsfxMode && reaperSyncPin && currentEmail && lastAutoPushedRecipeTitle.current !== recipe.title) {
      lastAutoPushedRecipeTitle.current = recipe.title;
      handlePushReaperSync();
    }
  }, [recipe, isJsfxMode, reaperSyncPin, reaperSyncEmail, syncEmail]);

  const [showGangstaVox, setShowGangstaVox] = useState(false);
  const [errorModal, setErrorModal] = useState<{ isOpen: boolean; title: string; message: string; stack?: string }>({
    isOpen: false,
    title: '',
    message: '',
    stack: ''
  });

  useEffect(() => {
    if (recipe.isGangstaVox && recipe.gangstaVox) {
      setShowGangstaVox(true);
    }
  }, [recipe.isGangstaVox, recipe.gangstaVox]);

  const [isDownloadingAll, setIsDownloadingAll] = useState(false);
  const [zipProgress, setZipProgress] = useState(0);
  const [isExportingDawProject, setIsExportingDawProject] = useState(false);
  const exportRef = useRef<HTMLDivElement>(null);

  const [vocalVibeGoal, setVocalVibeGoal] = useState('');
  const [isGeneratingGangstaVox, setIsGeneratingGangstaVox] = useState(false);

  const toggleGangstaVox = async () => {
    if (!showGangstaVox && !recipe.gangstaVox) {
      setIsGeneratingGangstaVox(true);
      try {
        const gangstaVoxData = await getGangstaVoxRecipe(recipe, plugins, analogHardware, i18n.language, vocalVibeGoal);
        if (onLogReceipt) onLogReceipt('GangstaVox Guide', 2);
        const updatedRecipe = { ...recipe, gangstaVox: gangstaVoxData, isGangstaVox: true };
        setRecipe(updatedRecipe);
        setShowGangstaVox(true);
      } catch (err) {
        console.error("Failed to generate GangstaVox guide:", err);
        alert(t('error_generic') || 'Failed to generate GangstaVox guide.');
      } finally {
        setIsGeneratingGangstaVox(false);
      }
    } else {
      setShowGangstaVox(!showGangstaVox);
    }
  };

  const [isCloudSyncing, setIsCloudSyncing] = useState(false);
  const [specificHelpQuery, setSpecificHelpQuery] = useState('');
  const [isLoadingSpecificHelp, setIsLoadingSpecificHelp] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const [chatHistory, setChatHistory] = useState<{role: 'user' | 'model', content: string}[]>(() => {
    const history: {role: 'user' | 'model', content: string}[] = [];
    const oldResults = recipe.specificHelp || [];
    oldResults.forEach((res: any) => {
      if (res.role) {
        history.push(res);
      } else if (res.query) {
        history.push({ role: 'user', content: res.query });
        let content = res.advice;
        if (res.recommendedChain && res.recommendedChain?.length > 0) {
          content += `\n\n**${t('recommended_fix_chain')}**\n` + res.recommendedChain.map((p: any) => `- **${p.name}** (${p.purpose}): \`${p.deepDive?.map((d: any) => `${d.parameter}: ${d.value}`).join(', ')}\``).join('\n');
        }
        history.push({ role: 'model', content });
      }
    });
    return history;
  });

  const isInitialMount = useRef(true);

  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }
    if (chatEndRef.current) {
      chatEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chatHistory]);

  const handleSpecificHelpSearch = async () => {
    if (!specificHelpQuery.trim()) return;
    setIsLoadingSpecificHelp(true);
    const userQuery = specificHelpQuery.trim();
    setSpecificHelpQuery('');
    
    // Optimistically add user message
    setChatHistory(prev => [...prev, { role: 'user', content: userQuery }]);

    try {
      // Create a context string from the recipe
      const context = `
        Title: ${recipe.title}
        Style: ${recipe.style}
        BPM: ${recipe.bpm}
        Description: ${recipe.description}
        Instruments: ${Array.isArray(recipe.instruments) ? recipe.instruments.map(i => i.name).join(', ') : ''}
      `;

      const result = await getSpecificMixHelp(
        plugins, 
        recipe.audioBase64, 
        recipe.mimeType, 
        userQuery, 
        recipe.isGangstaVox,
        context,
        chatHistory,
        undefined,
        geminiFileUri || recipe.geminiFileUri,
        i18n.language,
        analogHardware,
        isMultiBandMode
      );
      
      const isWav = recipe.mimeType?.includes('audio/wav');
      if (onLogReceipt) onLogReceipt('Specific Mix Help', isWav ? 25 : 10);
      
      const content = `${result.advice}\n\n${t('recommended_plugins_label')}\n${result.recommendedChain.map(p => p.name).join(', ')}`;
      setChatHistory(prev => [...prev, { role: 'model', content: content }]);
    } catch (err) {
      console.error("Specific help search failed:", err);
      setChatHistory(prev => [...prev, { role: 'model', content: t('error_try_again') }]);
    } finally {
      setIsLoadingSpecificHelp(false);
    }
  };

  const handleExportHTML = async () => {
    try {
      console.log("Starting HTML Export...");
      const renderToStaticMarkup = await getRenderToStaticMarkup();
      const htmlContent = renderToStaticMarkup(<RecipeHTMLTemplate recipe={recipe} drumKits={drumKits} analogHardware={analogHardware} />);
      
      const fullHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${recipe.title} - Production Manual</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;700;900&display=swap" rel="stylesheet">
  <style>
    body { font-family: 'Inter', sans-serif; background-color: #0f172a; color: #f8fafc; }
    @media print {
      body { background-color: white !important; color: black !important; }
      .print-break { page-break-before: always; }
      .no-print { display: none !important; }
      * { border-color: #e2e8f0 !important; }
    }
  </style>
</head>
<body class="antialiased min-h-screen p-4 md:p-8 lg:p-12">
  <div class="max-w-5xl mx-auto bg-slate-900 rounded-3xl shadow-2xl overflow-hidden border border-slate-800">
    ${htmlContent}
  </div>
</body>
</html>`;

      const blob = new Blob([fullHtml], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${recipe.title.replace(/\s+/g, '_')}_Manual.html`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      console.log(`HTML Export complete`);
    } catch (error) {
      console.error("HTML Export failed:", error);
      alert(t('failed_to_export_html'));
    }
  };

  const handleSave = async () => {
    const updatedRecipe = { ...recipe, specificHelp: chatHistory };
    onSave(updatedRecipe);
    if (onCloudBackupRecipe) {
      setIsCloudSyncing(true);
      try {
        await onCloudBackupRecipe(updatedRecipe);
      } finally {
        setIsCloudSyncing(false);
      }
    }
  };

  const handleDownloadAllMidi = async () => {
    const zipName = stemWavs ? 'MIDI_and_Stems' : 'MIDI';

    try {
      setIsDownloadingAll(true);
      setZipProgress(0);

      let learnedSchemas: any[] = [];
      try {
        const sRes = await fetch('/api/presets/schemas');
        if (sRes.ok) {
          const sJson = await sRes.json();
          if (Array.isArray(sJson?.schemas)) learnedSchemas = sJson.schemas;
        }
      } catch {}

      const collectedChainPlugins = collectRecipeChainPlugins(recipe);
      const presetFiles = buildRecipePresetFiles(collectedChainPlugins, learnedSchemas);
      const b64List = presetFiles.map((f) => ({
        relativeName: f.fileName,
        base64: uint8ToBase64(f.bytes),
      }));

      const studioBundle: StudioMidiZipBundle | undefined =
        presetFiles.length > 0 || collectedChainPlugins.length > 0
          ? {
              sessionTitle: recipe.title,
              presetFiles: presetFiles.map((f) => ({ fileName: f.fileName, bytes: f.bytes })),
              bgChainJson: {
                schemaVersion: 1,
                sessionTitle: recipe.title,
                bpm: recipe.bpm,
                slots: buildBgChainSlots(collectedChainPlugins, learnedSchemas),
              },
              powerShellScript: generatePresetPowerShellScript('', b64List),
              shellScript: generatePresetShellScript('', b64List),
            }
          : undefined;

      const zipBlob = await generateAllMidiZip(
        recipe,
        dawType,
        stemWavs || undefined,
        (pct) => {
          setZipProgress(pct);
        },
        studioBundle
      );
      const downloadUrl = URL.createObjectURL(zipBlob);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = `${recipe.title.replace(/\s+/g, '_')}_All_${zipName}.zip`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      // Give the browser 60s to stream large archives to disk before revoking
      setTimeout(() => URL.revokeObjectURL(downloadUrl), 60000);
    } catch (error) {
      console.error("Failed to generate MIDI ZIP:", error);
      alert(t('failed_to_generate_zip'));
    } finally {
      setIsDownloadingAll(false);
      setZipProgress(0);
    }
  };

  const handleDownloadRecipePresets = async () => {
    setIsDownloadingPresets(true);
    try {
      let learnedSchemas: any[] = [];
      try {
        const sRes = await fetch('/api/presets/schemas');
        if (sRes.ok) {
          const sJson = await sRes.json();
          if (Array.isArray(sJson?.schemas)) learnedSchemas = sJson.schemas;
        }
      } catch {}

      const collectedChainPlugins = collectRecipeChainPlugins(recipe);
      const { blob } = await generateChainPresetsZipBlob(
        recipe.title,
        recipe.bpm,
        collectedChainPlugins,
        learnedSchemas
      );
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${recipe.title.replace(/\s+/g, '_')}_VST_Presets.zip`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (error) {
      console.error("Failed to generate recipe presets ZIP:", error);
      alert('Failed to generate VST presets package.');
    } finally {
      setIsDownloadingPresets(false);
    }
  };

  const handleExportDawProject = async () => {
    setIsExportingDawProject(true);
    try {
      const blob = await generateDawProjectFromBeatRecipe(recipe, plugins);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${recipe.title.replace(/\s+/g, '_')}.dawproject`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (error) {
      console.error("DAWProject Export failed:", error);
      alert(t('failed_export_dawproject', 'Failed to export .dawproject'));
    } finally {
      setIsExportingDawProject(false);
    }
  };

  const toggleExpanded = () => {
    setExpanded(!expanded);
  };

  const [trackingVibeSearch, setTrackingVibeSearch] = useState('');
  const [isRegeneratingTrackingChain, setIsRegeneratingTrackingChain] = useState(false);

  const handleRegenerateTrackingChainSubmit = async () => {
    if (!trackingVibeSearch.trim()) return;
    setIsRegeneratingTrackingChain(true);
    try {
      const result = await regenerateTrackingChain(
        trackingVibeSearch,
        plugins,
        analogHardware,
        i18n.language,
        recipe.title
      );
      
      const updatedRecipe = {
        ...recipe,
        gangstaVox: {
          ...recipe.gangstaVox,
          trackingChain: result.trackingChain
        }
      };
      setRecipe(updatedRecipe);
      setTrackingVibeSearch('');
    } catch (err) {
      console.error(err);
      alert(t('error_regenerating_tracking_chain') || 'Failed to regenerate tracking chain. Please try again.');
    } finally {
      setIsRegeneratingTrackingChain(false);
    }
  };

  return (
    <motion.div 
      ref={topRef}
      className={`rounded-3xl sm:rounded-[48px] p-4 sm:p-12 border shadow-2xl transition-all ${
        theme === 'coldest' 
          ? 'bg-[#020617]/95 backdrop-blur-3xl border-sky-500/30 text-white' 
          : theme === 'chef-mode'
          ? 'bg-white/95 border-orange-200/60 text-orange-950 shadow-orange-900/5'
          : theme === 'crazy-bird' ? 'bg-red-950/90 border-red-800/60 text-red-50' : 'bg-black/80 border-white/20 text-white'
      }`}
    >
      <div className="flex flex-col md:flex-row justify-between items-start gap-6 mb-8">
        <div>
          <h3 className={`text-3xl sm:text-4xl font-black tracking-tighter mb-2 font-outfit ${theme === 'coldest' ? 'text-white' : 'text-current'}`}>{recipe.title}</h3>
          <div className="flex flex-wrap gap-2 mb-4">
            <span className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest ${
              theme === 'coldest' ? 'bg-sky-500 text-white' : 'bg-white/10'
            }`}>{recipe.style}</span>
            <span className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest ${
              theme === 'coldest' ? 'bg-sky-500 text-white' : 'bg-white/10'
            }`}>{recipe.bpm} BPM</span>
            {recipe.artistTypes && recipe.artistTypes?.length > 0 && (
              <span className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest ${
                theme === 'coldest' ? 'bg-indigo-500 text-white' : 'bg-indigo-500/20 text-indigo-400'
              }`}>Vibe: {recipe.artistTypes.map((artist, idx) => (
                <React.Fragment key={idx}>
                  {idx > 0 && ', '}
                  <a 
                    href={`https://music.youtube.com/search?q=${encodeURIComponent(artist)}`} 
                    target="_blank" 
                    rel="noopener noreferrer" 
                    className="hover:underline"
                  >
                    {artist}
                  </a>
                </React.Fragment>
              ))}</span>
            )}
            {recipe.recommendedScale && (
              <span className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest ${
                theme === 'coldest' ? 'bg-orange-500 text-white' : 'bg-orange-500/20 text-orange-400'
              }`}>{t('scale')}: {recipe.recommendedScale}</span>
            )}
            {recipe.chordProgression && (
              <span className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest ${
                theme === 'coldest' ? 'bg-sky-600 text-white' : 'bg-sky-500/20 text-sky-400'
              }`}>{t('chords')}: {recipe.chordProgression}</span>
            )}
          </div>
          <p className="text-sm font-bold opacity-90 max-w-2xl leading-relaxed">{recipe.description}</p>
          {recipe.detectedSectionLengths && (
            <div className={`mt-4 p-4 rounded-2xl flex flex-wrap gap-x-6 gap-y-2 text-xs border ${
              theme === 'coldest' 
                ? 'bg-sky-950/20 border-sky-500/20 text-sky-200' 
                : theme === 'chef-mode'
                ? 'bg-orange-50/50 border-orange-200/50 text-orange-900'
                : 'bg-white/5 border-white/10 text-white'
            }`}>
              <span className="font-black uppercase tracking-wider">{t('detected_section_lengths') || 'Detected Section Lengths'}:</span>
              {Object.entries(recipe.detectedSectionLengths).map(([section, bars]) => (
                <span key={section} className="flex items-center gap-1">
                  <span className="capitalize font-bold opacity-75">{section}:</span>
                  <span className="font-black text-current">{bars} {bars === 1 ? t('bar') || 'bar' : t('bars') || 'bars'}</span>
                </span>
              ))}
            </div>
          )}

          {recipe.songBreakdown && (
            <div className={`mt-6 p-6 rounded-3xl border ${
              theme === 'coldest' 
                ? 'bg-gradient-to-br from-slate-900/90 to-sky-950/80 border-sky-400/30 text-white shadow-2xl' 
                : 'bg-black/60 border-amber-500/20 text-white shadow-2xl backdrop-blur-xl'
            }`}>
              <div className="flex items-center justify-between gap-4 mb-4 pb-4 border-b border-white/10">
                <div className="flex items-center gap-2">
                  <span className="text-xl">🎵</span>
                  <h4 className="text-sm font-black uppercase tracking-widest text-amber-400">
                    Song Analysis & 1:1 Structural Breakdown
                  </h4>
                </div>
                {recipe.songBreakdown.canonicalSongInfo?.year && (
                  <span className="px-3 py-1 rounded-full text-[10px] font-black bg-white/10 text-white/80 border border-white/10">
                    Released: {recipe.songBreakdown.canonicalSongInfo.year}
                  </span>
                )}
              </div>

              {/* Canonical Info Grid */}
              {recipe.songBreakdown.canonicalSongInfo && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
                  <div className="p-3 rounded-2xl bg-white/5 border border-white/10">
                    <div className="text-[10px] font-black uppercase tracking-wider opacity-60">Exact BPM</div>
                    <div className="text-sm font-black text-amber-300">{recipe.songBreakdown.canonicalSongInfo.exactBpm || recipe.bpm} BPM</div>
                  </div>
                  <div className="p-3 rounded-2xl bg-white/5 border border-white/10">
                    <div className="text-[10px] font-black uppercase tracking-wider opacity-60">Key / Scale</div>
                    <div className="text-sm font-black text-sky-300">{recipe.songBreakdown.canonicalSongInfo.keyScale || recipe.recommendedScale}</div>
                  </div>
                  <div className="p-3 rounded-2xl bg-white/5 border border-white/10">
                    <div className="text-[10px] font-black uppercase tracking-wider opacity-60">Time Signature</div>
                    <div className="text-sm font-black text-emerald-300">{recipe.songBreakdown.canonicalSongInfo.timeSignature || '4/4'}</div>
                  </div>
                  <div className="p-3 rounded-2xl bg-white/5 border border-white/10">
                    <div className="text-[10px] font-black uppercase tracking-wider opacity-60">Chord Progression</div>
                    <div className="text-xs font-black text-purple-300 truncate">{recipe.songBreakdown.canonicalSongInfo.chordProgressionRoman || recipe.chordProgression}</div>
                  </div>
                </div>
              )}

              {/* Stem Transcriptions */}
              {recipe.songBreakdown.stemTranscriptions && recipe.songBreakdown.stemTranscriptions.length > 0 && (
                <div className="space-y-3">
                  <h5 className="text-xs font-black uppercase tracking-widest opacity-60">Stem-by-Stem Musical Transcription</h5>
                  <div className="overflow-x-auto rounded-2xl border border-white/10 bg-black/40">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-white/10 bg-white/5 text-[10px] font-black uppercase tracking-wider text-amber-400">
                          <th className="p-3">Stem Name</th>
                          <th className="p-3">Role</th>
                          <th className="p-3">Sound Source Goal</th>
                          <th className="p-3">Transcription & Pattern Notes</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/5 font-medium">
                        {recipe.songBreakdown.stemTranscriptions.map((stem, i) => (
                          <tr key={i} className="hover:bg-white/5 transition-all">
                            <td className="p-3 font-black text-sky-300 whitespace-nowrap">{stem.stemName}</td>
                            <td className="p-3 font-bold opacity-80 whitespace-nowrap">{stem.role}</td>
                            <td className="p-3 font-bold opacity-90">{stem.soundSourceGoal}</td>
                            <td className="p-3 font-mono text-[11px] text-amber-200/90">{stem.transcriptionNotes}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-3">
          {onMinimize && (
            <button
              onClick={onMinimize}
              className={`shrink-0 px-4 py-2 rounded-full font-black text-xs uppercase tracking-widest transition-all ${
                theme === 'coldest' || theme === 'chef-mode' ? 'bg-slate-200 text-slate-800 hover:bg-slate-300' : 'bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              {t('minimize')}
            </button>
          )}
          <div className="relative">
              <button 
              id="btn-export-html"
              onClick={handleExportHTML}
              className={`w-full sm:w-auto px-8 py-4 rounded-full font-black text-xs uppercase tracking-widest transition-all shadow-xl hover:scale-105 active:scale-95 flex items-center gap-2 justify-center ${
                theme === 'coldest' || theme === 'chef-mode'
                  ? 'bg-slate-800 text-white hover:bg-slate-900'
                  : theme === 'crazy-bird' ? 'bg-red-600 text-white hover:bg-red-700' : 'bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              <FileCode className="w-4 h-4" />
              {t('save_html')}
            </button>
          </div>
          <button 
            onClick={handleDownloadAllMidi}
            disabled={isDownloadingAll || isLoading}
            className={`w-full sm:w-auto px-8 py-4 rounded-full font-black text-xs uppercase tracking-widest transition-all shadow-xl hover:scale-105 active:scale-95 flex items-center gap-2 justify-center ${
              theme === 'coldest' || theme === 'chef-mode'
                ? 'bg-sky-600 text-white hover:bg-sky-700'
                : 'bg-sky-500/20 text-sky-400 hover:bg-sky-500/30'
            }`}
          >
            {isDownloadingAll || isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Music className="w-4 h-4" />}
            {isDownloadingAll ? (zipProgress > 0 ? `Packing ZIP (${zipProgress}%)...` : t('preparing')) : (stemWavs ? 'Download MIDI + Stems ZIP' : t('download_midi'))}
          </button>
          <button 
            onClick={handleDownloadRecipePresets}
            disabled={isDownloadingPresets || isLoading}
            className={`w-full sm:w-auto px-8 py-4 rounded-full font-black text-xs uppercase tracking-widest transition-all shadow-xl hover:scale-105 active:scale-95 flex items-center gap-2 justify-center ${
              theme === 'coldest' || theme === 'chef-mode'
                ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                : 'bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 border border-emerald-400/30'
            }`}
            title="Download ready-to-load .ffp, .vst3preset, and BeatGangsta Rack .bgchain presets for all plugins in this recipe"
          >
            {isDownloadingPresets ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
            {isDownloadingPresets ? 'Packing Presets...' : 'Download Presets'}
          </button>

          <button 
            onClick={handleExportDawProject}
            disabled={isExportingDawProject || isLoading}
            className={`w-full sm:w-auto px-8 py-4 rounded-full font-black text-xs uppercase tracking-widest transition-all shadow-xl hover:scale-105 active:scale-95 flex items-center gap-2 justify-center ${
              theme === 'coldest' || theme === 'chef-mode'
                ? 'bg-purple-600 text-white hover:bg-purple-700'
                : 'bg-purple-500/20 text-purple-400 hover:bg-purple-500/30'
            }`}
          >
            {isExportingDawProject || isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
            DAWProject
          </button>

          <button 
            onClick={() => setShowCopilot(true)}
            className={`w-full sm:w-auto px-8 py-4 rounded-full font-black text-xs uppercase tracking-widest transition-all shadow-xl hover:scale-105 active:scale-95 flex items-center gap-2 justify-center bg-gradient-to-r from-sky-500 to-indigo-600 hover:from-sky-400 hover:to-indigo-500 text-white shadow-sky-500/25 border border-sky-400/40`}
            title="Chat with AI Mix Engineer about this recipe (auto-synced to your Gear Rack & Sample Vault)"
          >
            <Bot className="w-4 h-4 animate-pulse text-cyan-200" />
            <span>Studio AI Co-Pilot</span>
          </button>

          {undoStack.length > 0 && (
            <button
              onClick={handleUndoCoPilot}
              className="w-full sm:w-auto px-6 py-4 rounded-full font-black text-xs uppercase tracking-widest transition-all shadow-xl hover:scale-105 active:scale-95 flex items-center gap-2 justify-center bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-400/40 shadow-amber-500/20"
              title={`Undo: ${undoStack[undoStack.length - 1]?.summary}`}
            >
              <Undo2 className="w-4 h-4 text-amber-400" />
              <span>Undo Co-Pilot ({undoStack.length})</span>
            </button>
          )}

          {copilotBanner && (
            <div className="w-full mt-3 p-3.5 rounded-2xl bg-cyan-950/40 border border-cyan-500/30 flex items-center justify-between text-xs text-cyan-200 animate-in fade-in slide-in-from-top-2">
              <div className="flex items-center gap-2 font-mono">
                <Sparkles className="w-4 h-4 text-cyan-400 animate-pulse" />
                <span className="font-bold text-white">{copilotBanner.message}</span>
              </div>
              {undoStack.length > 0 && (
                <button
                  onClick={handleUndoCoPilot}
                  className="px-3 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 text-[10px] font-bold uppercase tracking-wider transition-all flex items-center gap-1 font-sans"
                >
                  <Undo2 className="w-3 h-3" />
                  <span>Revert</span>
                </button>
              )}
            </div>
          )}
          
          {(dawType === 'Reaper' || dawType === 'REAPER') && (
            <div className="relative">
              <button 
                onClick={handlePushReaperSync}
                disabled={isPushingSync || isLoading}
                className={`w-full sm:w-auto px-8 py-4 rounded-full font-black text-xs uppercase tracking-widest transition-all shadow-xl hover:scale-105 active:scale-95 flex items-center gap-2 justify-center ${
                  showSyncSuccess
                    ? 'bg-emerald-500 text-white shadow-[0_4px_15px_rgba(16,185,129,0.4)]'
                    : theme === 'coldest' || theme === 'chef-mode'
                    ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                    : 'bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30'
                }`}
              >
                {isPushingSync || isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Activity className="w-4 h-4" />}
                {showSyncSuccess ? t('synced') : t('sync_reaper_connect', 'Sync Connect')}
              </button>

              {showEmailInput && (
                <div className={`absolute bottom-full left-0 sm:left-auto sm:right-0 mb-4 p-4 rounded-2xl border shadow-2xl z-50 w-[calc(100vw-2.5rem)] max-w-[300px] sm:w-72 backdrop-blur-xl animate-in fade-in slide-in-from-bottom-4 ${
                  theme === 'coldest' || theme === 'chef-mode' 
                    ? 'bg-white/95 border-emerald-200' 
                    : 'bg-black/95 border-emerald-500/30'
                }`}>
                  <h4 className="font-bold text-sm mb-2 text-emerald-500">Connect to REAPER</h4>
                  <p className={`text-xs mb-4 ${theme === 'coldest' || theme === 'chef-mode' ? 'text-slate-600' : 'text-slate-400'}`}>
                    Enter your BeatGangsta email to sync this recipe directly to REAPER.
                  </p>
                  <input
                    type="email"
                    value={syncEmail}
                    onChange={(e) => setSyncEmail(e.target.value)}
                    placeholder="your@email.com"
                    className={`w-full p-3 rounded-xl text-sm mb-3 border focus:outline-none focus:ring-2 focus:ring-emerald-500 transition-all ${
                      theme === 'coldest' || theme === 'chef-mode'
                        ? 'bg-slate-50 border-slate-200 text-slate-900'
                        : 'bg-white/5 border-white/10 text-white'
                    }`}
                  />
                  <div className="flex gap-2">
                    <button
                      onClick={() => setShowEmailInput(false)}
                      className={`flex-1 p-2 rounded-xl text-xs font-bold transition-colors ${
                        theme === 'coldest' || theme === 'chef-mode'
                          ? 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          : 'bg-white/10 text-slate-300 hover:bg-white/20'
                      }`}
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handlePushReaperSync}
                      disabled={!syncEmail}
                      className="flex-1 p-2 rounded-xl text-xs font-bold bg-emerald-500 text-white hover:bg-emerald-600 disabled:opacity-50 transition-colors"
                    >
                      Connect
                    </button>
                  </div>
                </div>
              )}

              {syncPin && (
                <div className={`absolute bottom-full left-0 sm:left-auto sm:right-0 mb-4 p-4 rounded-2xl border shadow-2xl z-50 w-[calc(100vw-2.5rem)] max-w-[300px] sm:min-w-[280px] sm:w-auto backdrop-blur-xl animate-in fade-in slide-in-from-bottom-4 ${
                  theme === 'coldest' || theme === 'chef-mode' 
                    ? 'bg-white/95 border-emerald-200' 
                    : 'bg-black/95 border-emerald-500/30'
                }`}>
                  <div className="flex items-center gap-3 mb-2">
                    <div className="w-8 h-8 rounded-full bg-emerald-500/20 flex items-center justify-center">
                      <Activity className="w-4 h-4 text-emerald-500" />
                    </div>
                    <div>
                      <h4 className={`font-bold text-sm ${theme === 'coldest' || theme === 'chef-mode' ? 'text-slate-900' : 'text-white'}`}>
                        Ready to Sync!
                      </h4>
                      <p className={`text-[10px] ${theme === 'coldest' || theme === 'chef-mode' ? 'text-slate-500' : 'text-slate-400'}`}>
                        Sent to {syncEmail}
                      </p>
                    </div>
                  </div>
                  
                  <div className={`mt-4 p-3 rounded-xl border flex flex-col items-center justify-center gap-1 ${
                    theme === 'coldest' || theme === 'chef-mode'
                      ? 'bg-emerald-50 border-emerald-100'
                      : 'bg-emerald-500/10 border-emerald-500/20'
                  }`}>
                    <span className="text-[10px] font-bold uppercase tracking-widest text-emerald-600 dark:text-emerald-400">
                      Your Connect PIN
                    </span>
                    <span className="font-mono text-3xl font-black text-emerald-600 dark:text-emerald-400 tracking-widest">
                      {syncPin}
                    </span>
                  </div>
                  
                  <p className={`text-xs text-center mt-3 ${theme === 'coldest' || theme === 'chef-mode' ? 'text-slate-600' : 'text-slate-400'}`}>
                    Open the <strong className="text-emerald-500">BeatGangsta Connect</strong> script in REAPER to apply this recipe.
                  </p>

                  <button 
                    onClick={() => setSyncPin(null)}
                    className="mt-4 w-full p-2 text-xs font-bold text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 transition-colors"
                  >
                    Close
                  </button>
                </div>
              )}
            </div>
          )}

          <button 
            id="btn-save-recipe"
            onClick={handleSave}
            disabled={isSaved || isLoading || isCloudSyncing}
            className={`w-full sm:w-auto px-8 py-4 rounded-full font-black text-xs uppercase tracking-widest transition-all shadow-xl hover:scale-105 active:scale-95 flex items-center gap-2 justify-center ${
              isSaved 
                ? 'bg-black/10 text-current opacity-50 shadow-none' 
                : theme === 'coldest' || theme === 'chef-mode'
                ? 'bg-gradient-to-b from-sky-400 to-sky-500 text-white shadow-[0_4px_15px_rgba(14,165,233,0.4)] border border-sky-400'
                : 'bg-white text-black'
            }`}
          >
            {isLoading || isCloudSyncing ? <Loader2 className="w-4 h-4 animate-spin" /> : isSaved ? <Cloud className="w-4 h-4" /> : null}
            {isLoading || isCloudSyncing ? t('saving') : isSaved ? t('saved_to_vault') : t('save_to_vault')}
          </button>
        </div>
      </div>

      <div className="space-y-6 mb-8">
        <h4 className={`text-sm font-black uppercase tracking-widest ${theme === 'coldest' ? 'text-sky-400 opacity-100' : 'opacity-60'}`}>
          {recipe.isGangstaVox ? t('vocal_tracks') : t('instruments')}
        </h4>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {(Array.isArray(recipe.isGangstaVox ? recipe.gangstaVox?.vocalTracks : recipe.instruments) ? (recipe.isGangstaVox ? recipe.gangstaVox?.vocalTracks : recipe.instruments) : [])?.map((track, idx) => (
            <div key={idx} className={`p-6 rounded-[28px] border ${
              theme === 'coldest' ? 'bg-sky-900/40 border-sky-500/40 shadow-xl' : theme === 'crazy-bird' ? 'bg-red-950/70 border-red-800/60' : 'bg-black/40 border-white/20'
            }`}>
              <div className="flex justify-between items-start mb-4">
                  <div className="flex items-center gap-2">
                    <span className="font-black text-xl tracking-tight">{track.name}</span>
                    {(track as any).plugin && (
                      <div className="flex items-center gap-2">
                        <span className={`text-xs font-black uppercase tracking-widest ${theme === 'coldest' ? 'text-sky-400' : 'text-sky-400'}`}>{(track as any).plugin}</span>
                        <button 
                          onClick={() => handleRegenerate(track, idx, 0, recipe.isGangstaVox ? 'vocal-track' : 'instrument')}
                          disabled={regeneratingPluginId === `${recipe.isGangstaVox ? 'vocal-track' : 'instrument'}-${idx}-0`}
                          className="p-1 rounded-full bg-sky-500/10 hover:bg-sky-500/20 text-sky-400 transition-all"
                          title={t('regenerate_plugin') || 'Regenerate Plugin'}
                        >
                          <RefreshCw className={`w-3 h-3 ${regeneratingPluginId === `${recipe.isGangstaVox ? 'vocal-track' : 'instrument'}-${idx}-0` ? 'animate-spin' : ''}`} />
                        </button>
                      </div>
                    )}
                  </div>
                <span className={`text-[10px] font-black uppercase tracking-widest px-3 py-1.5 rounded-full border ${theme === 'coldest' ? 'bg-sky-500/20 border-sky-400/30 text-sky-200' : 'opacity-60 bg-white/10 border-white/20'}`}>{track.sourceSoundGoal}</span>
              </div>
              {track.loopGuide && <p className="text-sm font-medium opacity-90 mb-5 leading-relaxed">{track.loopGuide}</p>}
              
              {(track as any).midiNotes && (
                <div className={`mb-5 p-4 rounded-[20px] border ${theme === 'coldest' ? 'bg-black/40 border-sky-500/20' : 'bg-white/10 border-white/20'}`}>
                  <div className="flex items-center gap-2 mb-3">
                    <Music className={`w-4 h-4 ${theme === 'coldest' ? 'text-sky-400' : 'opacity-60'}`} />
                    <span className={`text-[9px] font-black uppercase tracking-[0.2em] ${theme === 'coldest' ? 'text-sky-400' : 'opacity-60'}`}>{t('analyzed_midi')}</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {Array.isArray((track as any).midiNotes) && (track as any).midiNotes.map((note: any, nIdx: number) => (
                      <span key={nIdx} className={`${theme === 'coldest' ? 'bg-sky-500/30 text-sky-100' : 'bg-white/20'} px-2 py-0.5 rounded-lg text-[10px] font-bold`}>
                        {Array.isArray(note.pitch) ? note.pitch.join('+') : note.pitch}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              
              {isMidiCapable(track.name, track.loopGuide) && (
                <div className="mb-4">
                  <div className="flex items-center justify-between mb-2">
                    <h5 className="text-[8px] font-black uppercase tracking-widest opacity-60">Full Song MIDI Stem (Drag to DAW Bar 1)</h5>
                  </div>
                  <div className="flex flex-col gap-2">
                    {/* Primary Hero Action: Single continuous full-song MIDI */}
                    <div>
                      <MidiDraggableButton 
                        instrument={track.name} 
                        loopGuide={track.loopGuide || ''} 
                        bpm={recipe.bpm} 
                        recipeTitle={recipe.title} 
                        theme={theme} 
                        dawType={dawType} 
                        isFullSong={true}
                        targetTotalBars={targetTotalBars}
                        detectedSectionLengths={recipe.detectedSectionLengths}
                        midiNotes={track.midiNotes} 
                      />
                    </div>
                  </div>
                </div>
              )}

              {track.deepDive && track.deepDive?.length > 0 && (
                <div className={`mt-4 p-4 rounded-2xl border ${
                  theme === 'coldest' ? 'bg-black/40 border-sky-500/20' : 'bg-white/10 border-white/20'
                } ${regeneratingPluginId === `${recipe.isGangstaVox ? 'vocal-track' : 'instrument'}-${idx}-0` ? 'opacity-50 blur-sm' : ''} relative`}>
                  {regeneratingPluginId === `${recipe.isGangstaVox ? 'vocal-track' : 'instrument'}-${idx}-0` && (
                    <div className="absolute inset-0 flex items-center justify-center z-10">
                      <Loader2 className="w-6 h-6 animate-spin text-sky-500" />
                    </div>
                  )}
                  <div className="flex justify-between items-center mb-2">
                    <h5 className={`text-[8px] font-black uppercase tracking-widest ${theme === 'coldest' ? 'text-sky-400' : 'opacity-60'}`}>{t('source_settings')}</h5>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {Array.isArray(track.deepDive) && track.deepDive?.map((s, sIdx) => (
                      <div key={sIdx} className="flex justify-between text-[9px] font-bold">
                        <span className={`${theme === 'coldest' ? 'text-sky-300/70' : 'opacity-60'}`}>{s.parameter}</span>
                        <span className="text-current">{s.value}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {track.busSend && (
                <div className="mt-3">
                  <span className={`text-[10px] font-bold ${theme === 'coldest' ? 'text-sky-300' : 'opacity-60'}`}>{t('sends_to')} </span>
                  <span className={`text-[10px] font-bold px-2 py-1 rounded-md ${
                    theme === 'coldest' ? 'bg-orange-500 text-white border border-orange-400' : 'bg-orange-500/30 text-orange-300 border border-orange-500/40'
                  }`}>{track.busSend}</span>
                </div>
              )}

              {(track.thdHeadspaceDb || recipe.stemThdSettings?.[track.name]) && (
                <div className="mt-3 p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-black uppercase tracking-wider text-[10px] text-amber-400">⚡ THD Headspace:</span>
                    <span className="font-mono font-bold text-amber-200">
                      {track.thdHeadspaceDb || recipe.stemThdSettings?.[track.name]}
                    </span>
                  </div>
                </div>
              )}

              {track.multiBandDetails?.isEnabled && (
                <div className="mt-4 p-4 rounded-xl relative overflow-hidden group">
                  <div className="absolute inset-0 bg-gradient-to-r from-teal-500/10 via-cyan-500/10 to-blue-500/10 group-hover:from-teal-500/20 group-hover:via-cyan-500/20 group-hover:to-blue-500/20 transition-all duration-500"></div>
                  <div className="absolute top-0 left-0 w-1 h-full bg-gradient-to-b from-teal-500 to-cyan-500"></div>
                  <div className="relative z-10 flex items-start gap-4">
                    <div className="w-10 h-10 rounded-full bg-cyan-500/20 border border-cyan-400/30 flex items-center justify-center flex-shrink-0">
                      <Layers className="w-5 h-5 text-cyan-400" />
                    </div>
                    <div>
                      <h5 className="text-[10px] uppercase tracking-widest font-black text-cyan-400 flex items-center gap-2 mb-1">
                        Gaffel Multiband Split <span className="bg-cyan-500/20 text-cyan-300 px-2 py-0.5 rounded-full">{track.multiBandDetails.bandCount} Bands</span>
                      </h5>
                      <div className="flex flex-wrap items-center gap-2 mb-2 text-[10px] font-bold text-cyan-100/70">
                        Split points: 
                        {Array.isArray(track.multiBandDetails.splitFrequencies) && track.multiBandDetails.splitFrequencies.map((freq: string, i: number) => (
                          <span key={i} className="bg-cyan-900/30 border border-cyan-500/30 px-1.5 py-0.5 rounded shadow-sm text-cyan-300">{freq}</span>
                        ))}
                      </div>
                      <p className="text-xs font-medium text-cyan-100/90 leading-relaxed max-w-lg mt-2">
                        {track.multiBandDetails.reasoning}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {Array.isArray(track.fxPlugins) && track.fxPlugins?.length > 0 && (
                <div className="mt-6 space-y-4">
                  <h5 className={`text-[8px] font-black uppercase tracking-widest ${theme === 'coldest' ? 'text-sky-400' : 'opacity-60'}`}>{t('fx_deep_dive')}</h5>
                  {(() => {
                    if (track.multiBandDetails?.isEnabled) {
                      const grouped = (track.fxPlugins || []).reduce((acc: any, dive: any) => {
                        const b = dive.band || 'General / Pre-Split';
                        if (!acc[b]) acc[b] = [];
                        acc[b].push(dive);
                        return acc;
                      }, {});
                      
                      return Object.entries(grouped).map(([bandName, plugins]: [string, any], bIdx) => (
                        <div key={`band-${bIdx}`} className="space-y-4 mb-6 last:mb-0 relative">
                          <div className="absolute -left-3 top-0 bottom-0 w-0.5 bg-cyan-500/20 rounded-full"></div>
                          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-cyan-500/10 border border-cyan-500/20 text-[10px] font-black tracking-widest uppercase text-cyan-300 ml-2 shadow-sm">
                            <Layers className="w-3 h-3 text-cyan-400" />
                            {bandName}
                          </div>
                          <div className="ml-2 space-y-4">
                            {plugins.map((dive: any) => {
                              const originalIdx = track.fxPlugins.indexOf(dive);
                              return (
                                <PluginBubble 
                                  key={originalIdx}
                                  name={dive.name}
                                  purpose={dive.purpose}
                                  deepDive={dive.deepDive}
                                  band={dive.band}
                                  routing={dive.routing}
                                  isRegenerating={regeneratingPluginId === `track-${idx}-${originalIdx}`}
                                  isCopilotUpdated={dive.isCopilotUpdated}
                                  onRegenerate={() => handleRegenerate(dive, idx, originalIdx, 'track')}
                                  onCorrect={onCorrectPlugin}
                                  onContactSupport={onContactSupport}
                                  onUpdateParameters={(newParams) => handleUpdatePluginParameters('instrument_fx', idx, originalIdx, newParams)}
                                  theme={theme}
                                  className={theme === 'coldest' ? 'bg-purple-900/40 border-purple-500/40 shadow-md' : 'bg-purple-900/20 border-purple-500/30'}
                                />
                              );
                            })}
                          </div>
                        </div>
                      ));
                    }
                    
                    return Array.isArray(track.fxPlugins) && track.fxPlugins.map((dive, dIdx) => (
                      <PluginBubble 
                        key={dIdx}
                        name={dive.name}
                        purpose={dive.purpose}
                        deepDive={dive.deepDive}
                        band={dive.band}
                        routing={dive.routing}
                        isRegenerating={regeneratingPluginId === `track-${idx}-${dIdx}`}
                        isCopilotUpdated={dive.isCopilotUpdated}
                        onRegenerate={() => handleRegenerate(dive, idx, dIdx, 'track')}
                        onCorrect={onCorrectPlugin}
                        onContactSupport={onContactSupport}
                        onUpdateParameters={(newParams) => handleUpdatePluginParameters('instrument_fx', idx, dIdx, newParams)}
                        theme={theme}
                        className={theme === 'coldest' ? 'bg-purple-900/40 border-purple-500/40 shadow-md' : 'bg-purple-900/20 border-purple-500/30'}
                      />
                    ));
                  })()}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {recipe.vocalElements && (
        <div className="space-y-6 mb-8">
          <h4 className={`text-sm font-black uppercase tracking-widest ${theme === 'coldest' ? 'text-sky-400 opacity-100' : 'opacity-60'}`}>{t('vocal_elements')}</h4>
          <div className="space-y-6">
            {Array.isArray(recipe.vocalElements.vocalTracks) && recipe.vocalElements.vocalTracks.map((layer, idx) => (
              <div key={idx} className={`p-6 rounded-3xl border ${
                theme === 'coldest' ? 'bg-purple-900/40 border-purple-500/40 shadow-md' : 'bg-purple-900/20 border-purple-500/30'
              }`}>
                <div className="flex justify-between items-start mb-4">
                  <div className="flex flex-col">
                    <h5 className={`font-black text-lg ${theme === 'coldest' ? 'text-purple-300' : 'text-purple-600 dark:text-purple-400'}`}>{layer.name}</h5>
                    {(layer as any).plugin && (
                      <div className="flex items-center gap-2">
                        <span className={`text-[10px] font-black uppercase tracking-widest ${theme === 'coldest' ? 'text-purple-400' : 'text-purple-400'}`}>{(layer as any).plugin}</span>
                        <button 
                          onClick={() => handleRegenerate(layer, idx, 0, 'vocal-track')}
                          disabled={regeneratingPluginId === `vocal-track-${idx}-0`}
                          className="p-1 rounded-full bg-purple-500/10 hover:bg-purple-500/20 text-purple-400 transition-all"
                          title={t('regenerate_plugin') || 'Regenerate Plugin'}
                        >
                          <RefreshCw className={`w-3 h-3 ${regeneratingPluginId === `vocal-track-${idx}-0` ? 'animate-spin' : ''}`} />
                        </button>
                      </div>
                    )}
                  </div>
                  <span className={`text-[10px] font-black uppercase tracking-widest px-2 py-1 rounded-md border ${theme === 'coldest' ? 'bg-black/40 border-purple-500/30 text-purple-200' : 'opacity-60 bg-black/5 border-black/10'}`}>{layer.sourceSoundGoal}</span>
                </div>

                {layer.deepDive && layer.deepDive?.length > 0 && (
                  <div className={`mb-4 p-4 rounded-2xl border ${
                    theme === 'coldest' ? 'bg-black/40 border-sky-500/20' : 'bg-white/5 border-white/10'
                  } ${regeneratingPluginId === `vocal-track-${idx}-0` ? 'opacity-50 blur-sm' : ''} relative`}>
                    {regeneratingPluginId === `vocal-track-${idx}-0` && (
                      <div className="absolute inset-0 flex items-center justify-center z-10">
                        <Loader2 className="w-6 h-6 animate-spin text-purple-500" />
                      </div>
                    )}
                    <div className="flex justify-between items-center mb-2">
                      <h5 className={`text-[8px] font-black uppercase tracking-widest ${theme === 'coldest' ? 'text-purple-400' : 'opacity-60'}`}>{t('source_settings')}</h5>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {Array.isArray(layer.deepDive) && layer.deepDive?.map((s, sIdx) => (
                        <div key={sIdx} className="flex justify-between text-[9px] font-bold">
                          <span className={`${theme === 'coldest' ? 'text-sky-300/70' : 'opacity-60'}`}>{s.parameter}</span>
                          <span className="text-current">{s.value}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {layer.loopGuide && <p className="text-xs font-bold opacity-90 mb-4">{layer.loopGuide}</p>}
                
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {Array.isArray(layer.fxPlugins) && layer.fxPlugins.map((dive, dIdx) => (
                    <PluginBubble 
                      key={dIdx}
                      name={dive.name}
                      purpose={dive.purpose}
                      deepDive={dive.deepDive}
                      band={dive.band}
                      routing={dive.routing}
                      isRegenerating={regeneratingPluginId === `layer-${idx}-${dIdx}`}
                      onRegenerate={() => handleRegenerate(dive, idx, dIdx, 'layer')}
                      onCorrect={onCorrectPlugin}
                      onContactSupport={onContactSupport}
                      onUpdateParameters={(newParams) => handleUpdatePluginParameters('layer_fx', idx, dIdx, newParams)}
                      theme={theme}
                    />
                  ))}
                </div>
                {layer.busSend && (
                  <div className="mt-4">
                    <span className={`text-[10px] font-bold ${theme === 'coldest' ? 'text-sky-300' : 'opacity-60'}`}>{t('sends_to')} </span>
                    <span className={`text-[10px] font-bold px-2 py-1 rounded-md ${
                      theme === 'coldest' ? 'bg-orange-500 text-white border border-orange-400' : 'bg-orange-500/30 text-orange-300 border border-orange-500/40'
                    }`}>{layer.busSend}</span>
                  </div>
                )}
              </div>
            ))}
            {recipe.vocalElements.layeringStrategy && (
              <div className={`p-6 rounded-3xl border ${
                theme === 'coldest' ? 'bg-purple-950/60 border-purple-500/40' : 'bg-purple-900/10 border-purple-500/20'
              }`}>
                <h5 className={`text-[10px] font-black uppercase tracking-widest mb-2 ${theme === 'coldest' ? 'text-purple-400' : 'opacity-50'}`}>{t('layering_strategy')}</h5>
                <p className="text-sm font-bold opacity-100">{recipe.vocalElements.layeringStrategy}</p>
              </div>
            )}
          </div>
        </div>
      )}

      {Array.isArray(recipe.busses) && recipe.busses?.length > 0 && (
        <div className="space-y-6 mb-8">
          <h4 className={`text-sm font-black uppercase tracking-widest ${theme === 'coldest' ? 'text-sky-400 opacity-100' : 'opacity-60'}`}>{t('busses')}</h4>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {Array.isArray(recipe.busses) && recipe.busses.map((bus, idx) => (
              <div key={idx} className={`p-5 rounded-3xl border ${
                theme === 'coldest' ? 'bg-orange-950/60 border-orange-500/40 shadow-md' : 'bg-orange-900/20 border-orange-500/30'
              }`}>
                <h5 className={`font-black text-lg mb-2 ${theme === 'coldest' ? 'text-orange-300' : 'text-orange-600 dark:text-orange-400'}`}>{bus.name}</h5>
                <div className="mb-4">
                  <span className={`text-[10px] font-bold ${theme === 'coldest' ? 'text-sky-300' : 'opacity-60'}`}>{t('receives_from')} </span>
                  <span className="text-[10px] font-bold">{Array.isArray(bus.tracksUsingBus) ? bus.tracksUsingBus.join(', ') : bus.tracksUsingBus}</span>
                </div>
                
                {bus.multiBandDetails?.isEnabled && (
                  <div className="mb-4 p-4 rounded-xl relative overflow-hidden group">
                    <div className="absolute inset-0 bg-gradient-to-r from-teal-500/10 via-cyan-500/10 to-blue-500/10 group-hover:from-teal-500/20 group-hover:via-cyan-500/20 group-hover:to-blue-500/20 transition-all duration-500"></div>
                    <div className="absolute top-0 left-0 w-1 h-full bg-gradient-to-b from-teal-500 to-cyan-500"></div>
                    <div className="relative z-10 flex items-start gap-4">
                      <div className="w-10 h-10 rounded-full bg-cyan-500/20 border border-cyan-400/30 flex items-center justify-center flex-shrink-0">
                        <Layers className="w-5 h-5 text-cyan-400" />
                      </div>
                      <div>
                        <h5 className="text-[10px] uppercase tracking-widest font-black text-cyan-400 flex items-center gap-2 mb-1">
                          Gaffel Multiband Split <span className="bg-cyan-500/20 text-cyan-300 px-2 py-0.5 rounded-full">{bus.multiBandDetails.bandCount} Bands</span>
                        </h5>
                        <div className="flex flex-wrap items-center gap-2 mb-2 text-[10px] font-bold text-cyan-100/70">
                          Split points: 
                          {Array.isArray(bus.multiBandDetails.splitFrequencies) && bus.multiBandDetails.splitFrequencies.map((freq: string, i: number) => (
                            <span key={i} className="bg-cyan-900/30 border border-cyan-500/30 px-1.5 py-0.5 rounded shadow-sm text-cyan-300">{freq}</span>
                          ))}
                        </div>
                        <p className="text-xs font-medium text-cyan-100/90 leading-relaxed max-w-lg mt-2">
                          {bus.multiBandDetails.reasoning}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                <div className="space-y-4">
                  {(() => {
                    if (bus.multiBandDetails?.isEnabled) {
                      const grouped = (bus.fxPlugins || []).reduce((acc: any, dive: any) => {
                        const b = dive.band || 'General / Pre-Split';
                        if (!acc[b]) acc[b] = [];
                        acc[b].push(dive);
                        return acc;
                      }, {});
                      
                      return Object.entries(grouped).map(([bandName, plugins]: [string, any], bIdx) => (
                        <div key={`band-${bIdx}`} className="space-y-4 mb-6 last:mb-0 relative">
                          <div className="absolute -left-3 top-0 bottom-0 w-0.5 bg-cyan-500/20 rounded-full"></div>
                          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-cyan-500/10 border border-cyan-500/20 text-[10px] font-black tracking-widest uppercase text-cyan-300 ml-2 shadow-sm">
                            <Layers className="w-3 h-3 text-cyan-400" />
                            {bandName}
                          </div>
                          <div className="ml-2 space-y-4">
                            {plugins.map((dive: any) => {
                              const originalIdx = bus.fxPlugins.indexOf(dive);
                              return (
                                <PluginBubble 
                                  key={originalIdx}
                                  name={dive.name}
                                  purpose={dive.purpose}
                                  deepDive={dive.deepDive}
                                  band={dive.band}
                                  routing={dive.routing}
                                  isRegenerating={regeneratingPluginId === `bus-${idx}-${originalIdx}`}
                                  onRegenerate={() => handleRegenerate(dive, idx, originalIdx, 'bus')}
                                  onCorrect={onCorrectPlugin}
                                  onContactSupport={onContactSupport}
                                  onUpdateParameters={(newParams) => handleUpdatePluginParameters('bus_fx', idx, originalIdx, newParams)}
                                  theme={theme}
                                  className={theme === 'coldest' ? 'bg-black/40 border-orange-500/20' : 'bg-black/30 border-white/10'}
                                />
                              );
                            })}
                          </div>
                        </div>
                      ));
                    }

                    return Array.isArray(bus.fxPlugins) && bus.fxPlugins.map((dive, dIdx) => (
                      <PluginBubble 
                        key={dIdx}
                        name={dive.name}
                        purpose={dive.purpose}
                        deepDive={dive.deepDive}
                        band={dive.band}
                        routing={dive.routing}
                        isRegenerating={regeneratingPluginId === `bus-${idx}-${dIdx}`}
                        isCopilotUpdated={dive.isCopilotUpdated}
                        onRegenerate={() => handleRegenerate(dive, idx, dIdx, 'bus')}
                        onCorrect={onCorrectPlugin}
                        onContactSupport={onContactSupport}
                        onUpdateParameters={(newParams) => handleUpdatePluginParameters('bus_fx', idx, dIdx, newParams)}
                        theme={theme}
                        className={theme === 'coldest' ? 'bg-black/40 border-orange-500/20' : 'bg-black/30 border-white/10'}
                      />
                    ));
                  })()}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {Array.isArray(recipe.masterPlugins) && recipe.masterPlugins?.length > 0 && (
        <div className="space-y-6 mb-8">
          <h4 className={`text-sm font-black uppercase tracking-widest ${theme === 'coldest' ? 'text-emerald-400 opacity-100' : 'opacity-40'}`}>{t('master_chain')}</h4>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {Array.isArray(recipe.masterPlugins) && recipe.masterPlugins.map((dive, idx) => (
              <PluginBubble 
                key={idx}
                name={dive.name}
                purpose={dive.purpose}
                deepDive={dive.deepDive}
                band={dive.band}
                routing={dive.routing}
                isRegenerating={regeneratingPluginId === `master-0-${idx}`}
                isCopilotUpdated={dive.isCopilotUpdated}
                onRegenerate={() => handleRegenerate(dive, 0, idx, 'master')}
                onCorrect={onCorrectPlugin}
                onContactSupport={onContactSupport}
                onUpdateParameters={(newParams) => handleUpdatePluginParameters('master', 0, idx, newParams)}
                theme={theme}
                className={theme === 'coldest' ? 'bg-emerald-950/60 border-emerald-500/40 shadow-md' : 'bg-emerald-900/10 border-emerald-500/20'}
              />
            ))}
          </div>
        </div>
      )}



      {recipe.drumKitAdvice && !recipe.isGangstaVox && (
        <div className="space-y-6 mb-8">
          <h4 className={`text-sm font-black uppercase tracking-widest ${theme === 'coldest' ? 'text-sky-400' : 'opacity-40'}`}>{t('drum_kit_advice', 'Drum Kit, Sample Selection & VST/JSFX Advice')}</h4>
          <div className={`p-6 rounded-[2.5rem] border grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6 ${
            theme === 'coldest' ? 'bg-orange-950/60 border-orange-500/40 shadow-md' : 'bg-orange-900/10 border-orange-500/20'
          }`}>
            {/* KICK DRUM */}
            <div className="space-y-3 p-4 rounded-3xl bg-black/30 border border-orange-500/10">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <h5 className={`font-black text-lg ${theme === 'coldest' ? 'text-orange-300' : 'text-orange-600 dark:text-orange-400'}`}>{t('kick')}</h5>
                {recipe.drumPatterns && (
                  <MidiDraggableButton
                    instrument="Kick"
                    bpm={recipe.bpm}
                    recipeTitle={recipe.title}
                    theme={theme}
                    dawType={dawType}
                    isFullSong={true}
                    targetTotalBars={targetTotalBars}
                    drumPart="kick"
                    drumPatterns={recipe.drumPatterns}
                    detectedSectionLengths={recipe.detectedSectionLengths}
                  />
                )}
              </div>
              
              {/* Muffling/Physical/Sample Advice */}
              {recipe.drumKitAdvice.kick && (
                <div>
                  <span className="text-[10px] uppercase font-black tracking-wider text-orange-400/70">Sample Selection & Acoustic Tuning</span>
                  <p className="text-xs font-bold opacity-90 leading-relaxed mt-1">{recipe.drumKitAdvice.kick}</p>
                </div>
              )}

              {/* Virtual Instrument */}
              {(recipe.drumKitAdvice.kickVirtualInstrumentObj || recipe.drumKitAdvice.kickVirtualInstrument) && (
                <div className="pt-2 border-t border-orange-500/10 space-y-1">
                  <span className="text-[10px] uppercase font-black tracking-wider text-orange-400/70 block">Virtual Instrument / Synth</span>
                  {recipe.drumKitAdvice.kickVirtualInstrumentObj ? (
                    <div className="space-y-1.5">
                      <p className="text-xs font-black text-white">{recipe.drumKitAdvice.kickVirtualInstrumentObj.name}</p>
                      <div className="grid grid-cols-2 gap-1 p-2 bg-black/40 rounded-xl border border-white/5">
                        {recipe.drumKitAdvice.kickVirtualInstrumentObj.deepDive?.map((s: any, idx: number) => (
                          <div key={idx} className="text-[9px] font-bold">
                            <span className="opacity-60 block text-[7px] uppercase tracking-wider">{s.parameter}</span>
                            <span className="text-orange-300 font-mono">{s.value}</span>
                            {s.explanation && <span className="opacity-40 font-normal block text-[7px] leading-tight mt-0.5">{s.explanation}</span>}
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs font-black text-white">{recipe.drumKitAdvice.kickVirtualInstrument}</p>
                  )}
                </div>
              )}

              {/* FX Chain */}
              {recipe.drumKitAdvice.kickFXPlugins && recipe.drumKitAdvice.kickFXPlugins.length > 0 && (
                <div className="pt-2 border-t border-orange-500/10 space-y-3">
                  <span className="text-[10px] uppercase font-black tracking-wider text-orange-400/70 block">Recommended Chain</span>
                  {recipe.drumKitAdvice.kickFXPlugins.map((fx, i) => (
                    <PluginBubble
                      key={i}
                      name={fx.name}
                      purpose={fx.purpose}
                      deepDive={fx.deepDive && fx.deepDive.length > 0 ? fx.deepDive : (fx.settings ? [{ parameter: 'Settings', value: fx.settings, explanation: '' }] : [])}
                      band={fx.band}
                      routing={fx.routing}
                      isRegenerating={regeneratingPluginId === `drum-fx-0-${i}`}
                      isCopilotUpdated={fx.isCopilotUpdated}
                      onRegenerate={() => handleRegenerate(fx, 0, i, 'drum-fx')}
                      onCorrect={onCorrectPlugin}
                      onContactSupport={onContactSupport}
                      onUpdateParameters={(newParams) => handleUpdatePluginParameters('drum_fx', 0, i, newParams)}
                      theme={theme}
                      className={theme === 'coldest' ? 'bg-white border-sky-100 text-[#082f49]' : 'bg-black/40 border-sky-500/30'}
                    />
                  ))}
                </div>
              )}
            </div>

            {/* SNARE DRUM */}
            <div className="space-y-3 p-4 rounded-3xl bg-black/30 border border-orange-500/10">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <h5 className={`font-black text-lg ${theme === 'coldest' ? 'text-orange-300' : 'text-orange-600 dark:text-orange-400'}`}>{t('snare')}</h5>
                {recipe.drumPatterns && (
                  <MidiDraggableButton
                    instrument="Snare"
                    bpm={recipe.bpm}
                    recipeTitle={recipe.title}
                    theme={theme}
                    dawType={dawType}
                    isFullSong={true}
                    targetTotalBars={targetTotalBars}
                    drumPart="snare"
                    drumPatterns={recipe.drumPatterns}
                    detectedSectionLengths={recipe.detectedSectionLengths}
                  />
                )}
              </div>
              
              {/* Muffling/Physical/Sample Advice */}
              {recipe.drumKitAdvice.snare && (
                <div>
                  <span className="text-[10px] uppercase font-black tracking-wider text-orange-400/70">Sample Selection & Acoustic Tuning</span>
                  <p className="text-xs font-bold opacity-90 leading-relaxed mt-1">{recipe.drumKitAdvice.snare}</p>
                </div>
              )}

              {/* Virtual Instrument */}
              {(recipe.drumKitAdvice.snareVirtualInstrumentObj || recipe.drumKitAdvice.snareVirtualInstrument) && (
                <div className="pt-2 border-t border-orange-500/10 space-y-1">
                  <span className="text-[10px] uppercase font-black tracking-wider text-orange-400/70 block">Virtual Instrument / Synth</span>
                  {recipe.drumKitAdvice.snareVirtualInstrumentObj ? (
                    <div className="space-y-1.5">
                      <p className="text-xs font-black text-white">{recipe.drumKitAdvice.snareVirtualInstrumentObj.name}</p>
                      <div className="grid grid-cols-2 gap-1 p-2 bg-black/40 rounded-xl border border-white/5">
                        {recipe.drumKitAdvice.snareVirtualInstrumentObj.deepDive?.map((s: any, idx: number) => (
                          <div key={idx} className="text-[9px] font-bold">
                            <span className="opacity-60 block text-[7px] uppercase tracking-wider">{s.parameter}</span>
                            <span className="text-orange-300 font-mono">{s.value}</span>
                            {s.explanation && <span className="opacity-40 font-normal block text-[7px] leading-tight mt-0.5">{s.explanation}</span>}
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs font-black text-white">{recipe.drumKitAdvice.snareVirtualInstrument}</p>
                  )}
                </div>
              )}

              {/* FX Chain */}
              {recipe.drumKitAdvice.snareFXPlugins && recipe.drumKitAdvice.snareFXPlugins.length > 0 && (
                <div className="pt-2 border-t border-orange-500/10 space-y-3">
                  <span className="text-[10px] uppercase font-black tracking-wider text-orange-400/70 block">Recommended Chain</span>
                  {recipe.drumKitAdvice.snareFXPlugins.map((fx, i) => (
                    <PluginBubble
                      key={i}
                      name={fx.name}
                      purpose={fx.purpose}
                      deepDive={fx.deepDive && fx.deepDive.length > 0 ? fx.deepDive : (fx.settings ? [{ parameter: 'Settings', value: fx.settings, explanation: '' }] : [])}
                      band={fx.band}
                      routing={fx.routing}
                      isRegenerating={regeneratingPluginId === `drum-fx-1-${i}`}
                      isCopilotUpdated={fx.isCopilotUpdated}
                      onRegenerate={() => handleRegenerate(fx, 1, i, 'drum-fx')}
                      onCorrect={onCorrectPlugin}
                      onContactSupport={onContactSupport}
                      onUpdateParameters={(newParams) => handleUpdatePluginParameters('drum_fx', 1, i, newParams)}
                      theme={theme}
                      className={theme === 'coldest' ? 'bg-white border-sky-100 text-[#082f49]' : 'bg-black/40 border-sky-500/30'}
                    />
                  ))}
                </div>
              )}
            </div>

            {/* HI-HATS */}
            <div className="space-y-3 p-4 rounded-3xl bg-black/30 border border-orange-500/10">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <h5 className={`font-black text-lg ${theme === 'coldest' ? 'text-orange-300' : 'text-orange-600 dark:text-orange-400'}`}>{t('hiHat', 'Hi-Hats')}</h5>
                {recipe.drumPatterns && (
                  <MidiDraggableButton
                    instrument="Hi-Hats"
                    bpm={recipe.bpm}
                    recipeTitle={recipe.title}
                    theme={theme}
                    dawType={dawType}
                    isFullSong={true}
                    targetTotalBars={targetTotalBars}
                    drumPart="hiHat"
                    drumPatterns={recipe.drumPatterns}
                    detectedSectionLengths={recipe.detectedSectionLengths}
                  />
                )}
              </div>
              
              {/* Muffling/Physical */}
              {recipe.drumKitAdvice.hiHat && (
                <div>
                  <span className="text-[10px] uppercase font-black tracking-wider text-orange-400/70">Acoustic & Style Advice</span>
                  <p className="text-xs font-bold opacity-90 leading-relaxed mt-1">{recipe.drumKitAdvice.hiHat}</p>
                </div>
              )}

              {/* Virtual Instrument */}
              {(recipe.drumKitAdvice.hiHatVirtualInstrumentObj || recipe.drumKitAdvice.hiHatVirtualInstrument) && (
                <div className="pt-2 border-t border-orange-500/10 space-y-1">
                  <span className="text-[10px] uppercase font-black tracking-wider text-orange-400/70 block">Virtual Instrument / Synth</span>
                  {recipe.drumKitAdvice.hiHatVirtualInstrumentObj ? (
                    <div className="space-y-1.5">
                      <p className="text-xs font-black text-white">{recipe.drumKitAdvice.hiHatVirtualInstrumentObj.name}</p>
                      <div className="grid grid-cols-2 gap-1 p-2 bg-black/40 rounded-xl border border-white/5">
                        {recipe.drumKitAdvice.hiHatVirtualInstrumentObj.deepDive?.map((s: any, idx: number) => (
                          <div key={idx} className="text-[9px] font-bold">
                            <span className="opacity-60 block text-[7px] uppercase tracking-wider">{s.parameter}</span>
                            <span className="text-orange-300 font-mono">{s.value}</span>
                            {s.explanation && <span className="opacity-40 font-normal block text-[7px] leading-tight mt-0.5">{s.explanation}</span>}
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs font-black text-white">{recipe.drumKitAdvice.hiHatVirtualInstrument}</p>
                  )}
                </div>
              )}

              {/* FX Chain */}
              {recipe.drumKitAdvice.hiHatFXPlugins && recipe.drumKitAdvice.hiHatFXPlugins.length > 0 && (
                <div className="pt-2 border-t border-orange-500/10 space-y-3">
                  <span className="text-[10px] uppercase font-black tracking-wider text-orange-400/70 block">Recommended Chain</span>
                  {recipe.drumKitAdvice.hiHatFXPlugins.map((fx, i) => (
                    <PluginBubble
                      key={i}
                      name={fx.name}
                      purpose={fx.purpose}
                      deepDive={fx.deepDive && fx.deepDive.length > 0 ? fx.deepDive : (fx.settings ? [{ parameter: 'Settings', value: fx.settings, explanation: '' }] : [])}
                      band={fx.band}
                      routing={fx.routing}
                      isRegenerating={regeneratingPluginId === `drum-fx-2-${i}`}
                      isCopilotUpdated={fx.isCopilotUpdated}
                      onRegenerate={() => handleRegenerate(fx, 2, i, 'drum-fx')}
                      onCorrect={onCorrectPlugin}
                      onContactSupport={onContactSupport}
                      onUpdateParameters={(newParams) => handleUpdatePluginParameters('drum_fx', 2, i, newParams)}
                      theme={theme}
                      className={theme === 'coldest' ? 'bg-white border-sky-100 text-[#082f49]' : 'bg-black/40 border-sky-500/30'}
                    />
                  ))}
                </div>
              )}

              {/* Toms (Fallback / Extra info) */}
              {recipe.drumKitAdvice.toms && (
                <div className="pt-2 border-t border-orange-500/10">
                  <span className="text-[10px] uppercase font-black tracking-wider text-orange-400/70">Acoustic Toms & Percussion Tuning</span>
                  <p className="text-xs font-bold opacity-90 leading-relaxed mt-1">{recipe.drumKitAdvice.toms}</p>
                </div>
              )}
            </div>

            {/* CLAPS & PERCUSSION */}
            {(recipe.drumKitAdvice.clap || recipe.drumKitAdvice.clapVirtualInstrument || recipe.drumKitAdvice.clapVirtualInstrumentObj || (recipe.drumKitAdvice.clapFXPlugins && recipe.drumKitAdvice.clapFXPlugins.length > 0)) && (
              <div className="space-y-3 p-4 rounded-3xl bg-black/30 border border-orange-500/10">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <h5 className={`font-black text-lg ${theme === 'coldest' ? 'text-orange-300' : 'text-orange-600 dark:text-orange-400'}`}>{t('clap', 'Claps & Percussion')}</h5>
                  {recipe.drumPatterns && (
                    <MidiDraggableButton
                      instrument="Clap"
                      bpm={recipe.bpm}
                      recipeTitle={recipe.title}
                      theme={theme}
                      dawType={dawType}
                      isFullSong={true}
                      targetTotalBars={targetTotalBars}
                      drumPart="clap"
                      drumPatterns={recipe.drumPatterns}
                      detectedSectionLengths={recipe.detectedSectionLengths}
                    />
                  )}
                </div>
                
                {/* Acoustic / Style Advice */}
                {recipe.drumKitAdvice.clap && (
                  <div>
                    <span className="text-[10px] uppercase font-black tracking-wider text-orange-400/70">Acoustic & Style Advice</span>
                    <p className="text-xs font-bold opacity-90 leading-relaxed mt-1">{recipe.drumKitAdvice.clap}</p>
                  </div>
                )}

                {/* Virtual Instrument */}
                {(recipe.drumKitAdvice.clapVirtualInstrumentObj || recipe.drumKitAdvice.clapVirtualInstrument) && (
                  <div className="pt-2 border-t border-orange-500/10 space-y-1">
                    <span className="text-[10px] uppercase font-black tracking-wider text-orange-400/70 block">Virtual Instrument / Synth</span>
                    {recipe.drumKitAdvice.clapVirtualInstrumentObj ? (
                      <div className="space-y-1.5">
                        <p className="text-xs font-black text-white">{recipe.drumKitAdvice.clapVirtualInstrumentObj.name}</p>
                        <div className="grid grid-cols-2 gap-1 p-2 bg-black/40 rounded-xl border border-white/5">
                          {recipe.drumKitAdvice.clapVirtualInstrumentObj.deepDive?.map((s: any, idx: number) => (
                            <div key={idx} className="text-[9px] font-bold">
                              <span className="opacity-60 block text-[7px] uppercase tracking-wider">{s.parameter}</span>
                              <span className="text-orange-300 font-mono">{s.value}</span>
                              {s.explanation && <span className="opacity-40 font-normal block text-[7px] leading-tight mt-0.5">{s.explanation}</span>}
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs font-black text-white">{recipe.drumKitAdvice.clapVirtualInstrument}</p>
                    )}
                  </div>
                )}

                {/* FX Chain */}
                {recipe.drumKitAdvice.clapFXPlugins && recipe.drumKitAdvice.clapFXPlugins.length > 0 && (
                  <div className="pt-2 border-t border-orange-500/10 space-y-3">
                    <span className="text-[10px] uppercase font-black tracking-wider text-orange-400/70 block">Recommended Chain</span>
                    {recipe.drumKitAdvice.clapFXPlugins.map((fx, i) => (
                      <PluginBubble
                        key={i}
                        name={fx.name}
                        purpose={fx.purpose}
                        deepDive={fx.deepDive && fx.deepDive.length > 0 ? fx.deepDive : (fx.settings ? [{ parameter: 'Settings', value: fx.settings, explanation: '' }] : [])}
                        band={fx.band}
                        routing={fx.routing}
                        isRegenerating={regeneratingPluginId === `drum-fx-3-${i}`}
                        isCopilotUpdated={fx.isCopilotUpdated}
                        onRegenerate={() => handleRegenerate(fx, 3, i, 'drum-fx')}
                        onCorrect={onCorrectPlugin}
                        onContactSupport={onContactSupport}
                        onUpdateParameters={(newParams) => handleUpdatePluginParameters('drum_fx', 3, i, newParams)}
                        theme={theme}
                        className={theme === 'coldest' ? 'bg-white border-sky-100 text-[#082f49]' : 'bg-black/40 border-sky-500/30'}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* BASS / 808 */}
            {(recipe.drumKitAdvice.bass || recipe.drumKitAdvice.bassVirtualInstrument || recipe.drumKitAdvice.bassVirtualInstrumentObj || (recipe.drumKitAdvice.bassFXPlugins && recipe.drumKitAdvice.bassFXPlugins.length > 0)) && (
              <div className="space-y-3 p-4 rounded-3xl bg-black/30 border border-orange-500/10">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <h5 className={`font-black text-lg ${theme === 'coldest' ? 'text-orange-300' : 'text-orange-600 dark:text-orange-400'}`}>{t('bass', 'Bass & Sub/808')}</h5>
                  {(() => {
                    const bassTrack = recipe.instruments?.find(i => i.name.toLowerCase().includes('bass') || i.name.toLowerCase().includes('808') || i.name.toLowerCase().includes('sub'));
                    if (bassTrack) {
                      return (
                        <MidiDraggableButton
                          instrument={bassTrack.name}
                          bpm={recipe.bpm}
                          recipeTitle={recipe.title}
                          theme={theme}
                          dawType={dawType}
                          isFullSong={true}
                          targetTotalBars={targetTotalBars}
                          detectedSectionLengths={recipe.detectedSectionLengths}
                          midiNotes={bassTrack.midiNotes}
                        />
                      );
                    }
                    return null;
                  })()}
                </div>
                
                {/* Acoustic / Style Advice */}
                {recipe.drumKitAdvice.bass && (
                  <div>
                    <span className="text-[10px] uppercase font-black tracking-wider text-orange-400/70">Low End Tuning & Pocket</span>
                    <p className="text-xs font-bold opacity-90 leading-relaxed mt-1">{recipe.drumKitAdvice.bass}</p>
                  </div>
                )}

                {/* Virtual Instrument */}
                {(recipe.drumKitAdvice.bassVirtualInstrumentObj || recipe.drumKitAdvice.bassVirtualInstrument) && (
                  <div className="pt-2 border-t border-orange-500/10 space-y-1">
                    <span className="text-[10px] uppercase font-black tracking-wider text-orange-400/70 block">Virtual Instrument / Synth</span>
                    {recipe.drumKitAdvice.bassVirtualInstrumentObj ? (
                      <div className="space-y-1.5">
                        <p className="text-xs font-black text-white">{recipe.drumKitAdvice.bassVirtualInstrumentObj.name}</p>
                        <div className="grid grid-cols-2 gap-1 p-2 bg-black/40 rounded-xl border border-white/5">
                          {recipe.drumKitAdvice.bassVirtualInstrumentObj.deepDive?.map((s: any, idx: number) => (
                            <div key={idx} className="text-[9px] font-bold">
                              <span className="opacity-60 block text-[7px] uppercase tracking-wider">{s.parameter}</span>
                              <span className="text-orange-300 font-mono">{s.value}</span>
                              {s.explanation && <span className="opacity-40 font-normal block text-[7px] leading-tight mt-0.5">{s.explanation}</span>}
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs font-black text-white">{recipe.drumKitAdvice.bassVirtualInstrument}</p>
                    )}
                  </div>
                )}

                {/* FX Chain */}
                {recipe.drumKitAdvice.bassFXPlugins && recipe.drumKitAdvice.bassFXPlugins.length > 0 && (
                  <div className="pt-2 border-t border-orange-500/10 space-y-3">
                    <span className="text-[10px] uppercase font-black tracking-wider text-orange-400/70 block">Recommended Chain</span>
                    {recipe.drumKitAdvice.bassFXPlugins.map((fx, i) => (
                      <PluginBubble
                        key={i}
                        name={fx.name}
                        purpose={fx.purpose}
                        deepDive={fx.deepDive && fx.deepDive.length > 0 ? fx.deepDive : (fx.settings ? [{ parameter: 'Settings', value: fx.settings, explanation: '' }] : [])}
                        band={fx.band}
                        routing={fx.routing}
                        isRegenerating={regeneratingPluginId === `drum-fx-4-${i}`}
                        isCopilotUpdated={fx.isCopilotUpdated}
                        onRegenerate={() => handleRegenerate(fx, 4, i, 'drum-fx')}
                        onCorrect={onCorrectPlugin}
                        onContactSupport={onContactSupport}
                        onUpdateParameters={(newParams) => handleUpdatePluginParameters('drum_fx', 4, i, newParams)}
                        theme={theme}
                        className={theme === 'coldest' ? 'bg-white border-sky-100 text-[#082f49]' : 'bg-black/40 border-sky-500/30'}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      <button 
        onClick={toggleExpanded}
        className={`w-full py-4 rounded-2xl font-black text-xs uppercase tracking-widest transition-all flex items-center justify-center gap-2 ${
          theme === 'coldest' ? 'bg-white/40 hover:bg-white/60 border border-white/50' : 'bg-white/5 hover:bg-white/10'
        }`}
      >
        {expanded ? t('hide_arrangement_advice') : t('show_arrangement_advice')}
      </button>

      {!recipe.gangstaVox && (
        <div className="mt-8 pt-4 border-t border-purple-500/20">
          <label className="block text-[10px] font-black uppercase tracking-widest text-purple-400 mb-2">Vocal Vibe / Goal (Optional)</label>
          <input 
            type="text" 
            value={vocalVibeGoal}
            onChange={(e) => setVocalVibeGoal(e.target.value)}
            placeholder="e.g. Modern rap with aggressive autotune, warm vintage soul, airy pop..."
            className={`w-full p-4 rounded-2xl text-xs font-bold outline-none border transition-all ${
              theme === 'coldest' ? 'bg-black/60 border-purple-500/30 text-white focus:border-purple-500' : 'bg-white border-purple-200 text-purple-950 focus:border-purple-500'
            }`}
          />
        </div>
      )}



      {expanded && (
        <motion.div 
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          className="mt-8 pt-8 border-t border-current/10 grid grid-cols-1 lg:grid-cols-2 gap-8"
        >
          <div>
            <h4 className="text-sm font-black uppercase tracking-widest opacity-40 mb-6">{t('arrangement')}</h4>
            <div className="space-y-4">
              {typeof recipe.arrangement === 'object' && !Array.isArray(recipe.arrangement) && Object.entries(recipe.arrangement || {}).map(([section, guide]) => (
                <div key={section} className={`p-4 rounded-2xl border ${
                  theme === 'coldest' ? 'bg-black/40 border-sky-500/20' : 'bg-black/20 border-white/5'
                }`}>
                  <h5 className={`font-black capitalize mb-1 ${theme === 'coldest' ? 'text-sky-300' : ''}`}>{section}</h5>
                  <p className="text-xs font-bold opacity-90">{guide as string}</p>
                </div>
              ))}
            </div>
          </div>
          
          <div>
            <h4 className={`text-sm font-black uppercase tracking-widest mb-6 ${theme === 'coldest' ? 'text-sky-400' : 'opacity-40'}`}>{t('mixing_advice')}</h4>
            <div className={`p-6 rounded-3xl border mb-6 ${
              theme === 'coldest' ? 'bg-sky-900/40 border-sky-500/40 text-white' : 'bg-sky-900/20 border-sky-500/30 text-sky-100'
            }`}>
              <p className="text-sm font-bold leading-relaxed">{recipe.mixingAdvice}</p>
            </div>
          </div>

          {/* Stem Headspace & THD Calibration Matrix */}
          {(recipe.stemThdSettings || (recipe.instruments && recipe.instruments.some(i => i.thdHeadspaceDb))) && (
            <div className="mb-6">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-8 h-8 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 font-black text-sm">
                  ⚡
                </div>
                <div>
                  <h4 className={`text-sm font-black uppercase tracking-widest ${theme === 'coldest' ? 'text-amber-400' : 'text-amber-500 dark:text-amber-400'}`}>
                    Stem Headspace & THD Calibration Matrix (Separate Stem Limits in dB)
                  </h4>
                  <p className="text-[11px] font-bold opacity-70">
                    Individual Total Harmonic Distortion (THD) limits in dB for analog drive headspace, transients & master ceiling
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {recipe.stemThdSettings ? (
                  Object.entries(recipe.stemThdSettings).map(([stemName, thdVal], sIdx) => (
                    <div key={sIdx} className={`p-4 rounded-2xl border flex flex-col justify-between ${
                      theme === 'coldest' ? 'bg-amber-950/20 border-amber-500/30 text-amber-100' : 'bg-black/30 border-amber-500/20 text-white'
                    }`}>
                      <div className="flex justify-between items-center mb-1">
                        <span className="text-xs font-black uppercase tracking-wider text-amber-400">{stemName}</span>
                        <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">THD Headspace</span>
                      </div>
                      <span className="text-xs font-mono font-bold leading-relaxed">{thdVal}</span>
                    </div>
                  ))
                ) : (
                  recipe.instruments?.map((inst, iIdx) => (
                    inst.thdHeadspaceDb && (
                      <div key={iIdx} className={`p-4 rounded-2xl border flex flex-col justify-between ${
                        theme === 'coldest' ? 'bg-amber-950/20 border-amber-500/30 text-amber-100' : 'bg-black/30 border-amber-500/20 text-white'
                      }`}>
                        <div className="flex justify-between items-center mb-1">
                          <span className="text-xs font-black uppercase tracking-wider text-amber-400">{inst.name}</span>
                          <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">THD Headspace</span>
                        </div>
                        <span className="text-xs font-mono font-bold leading-relaxed">{inst.thdHeadspaceDb}</span>
                      </div>
                    )
                  ))
                )}
              </div>
            </div>
          )}
        </motion.div>
      )}

      {showGangstaVox && recipe.gangstaVox && (
        <motion.div 
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          className="mt-8 pt-8 border-t border-purple-500/30"
        >
          <h3 className="text-xl font-black mb-6 uppercase tracking-widest text-purple-500">{t('gangstavox_guide')}</h3>
          
          {recipe.gangstaVox.trackingChain && (
            <div className="mb-8">
              <h4 className={`text-sm font-black uppercase tracking-widest mb-4 ${theme === 'coldest' ? 'text-sky-400' : 'opacity-40'}`}>{t('apollo_tracking_chain')}</h4>
              <div className={`p-6 rounded-3xl border ${theme === 'coldest' ? 'bg-black/40 border-sky-500/20' : 'bg-black/20 border-white/5'}`}>
                {recipe.gangstaVox.trackingChain.dspUsageNote && (
                  <p className="text-xs font-bold opacity-100 mb-4 text-orange-500 whitespace-pre-wrap">{recipe.gangstaVox.trackingChain.dspUsageNote}</p>
                )}
                {recipe.gangstaVox.trackingChain.unisonPlugin && (
                  <div className="mb-6">
                    <h5 className={`text-[10px] font-black uppercase tracking-widest mb-4 ${theme === 'coldest' ? 'text-sky-400' : 'opacity-30'}`}>{t('unison_slot')}</h5>
                    <PluginBubble 
                      name={recipe.gangstaVox.trackingChain.unisonPlugin.name}
                      purpose={recipe.gangstaVox.trackingChain.unisonPlugin.purpose}
                      deepDive={recipe.gangstaVox.trackingChain.unisonPlugin.deepDive}
                      isRegenerating={regeneratingPluginId === 'tracking-unison-0-0'}
                      onRegenerate={() => handleRegenerate(recipe.gangstaVox!.trackingChain!.unisonPlugin, 0, 0, 'tracking-unison')}
                      onCorrect={onCorrectPlugin}
                      onContactSupport={onContactSupport}
                      onUpdateParameters={(newParams) => handleUpdatePluginParameters('tracking-unison', 0, 0, newParams)}
                      theme={theme}
                      className={theme === 'coldest' ? 'bg-sky-900/40 border-sky-500/40 shadow-md' : 'bg-white/5 border-white/10'}
                    />
                  </div>
                )}
                <div className="space-y-4">
                  <h5 className={`text-[10px] font-black uppercase tracking-widest mb-4 ${theme === 'coldest' ? 'text-sky-400' : 'opacity-30'}`}>{t('tracking_inserts')}</h5>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {Array.isArray(recipe.gangstaVox.trackingChain.inserts) && recipe.gangstaVox.trackingChain.inserts?.map((dive, dIdx) => (
                      <PluginBubble 
                        key={dIdx}
                        name={dive.name}
                        purpose={dive.purpose}
                        deepDive={dive.deepDive}
                        isRegenerating={regeneratingPluginId === `tracking-insert-0-${dIdx}`}
                        onRegenerate={() => handleRegenerate(dive, 0, dIdx, 'tracking-insert')}
                        onCorrect={onCorrectPlugin}
                        onContactSupport={onContactSupport}
                        onUpdateParameters={(newParams) => handleUpdatePluginParameters('tracking-insert', 0, dIdx, newParams)}
                        theme={theme}
                        className={theme === 'coldest' ? 'bg-sky-900/40 border-sky-500/40 shadow-md' : 'bg-white/5 border-white/10'}
                      />
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-8 pt-6 border-t border-sky-500/20">
                  {recipe.gangstaVox.trackingChain.aux1 && recipe.gangstaVox.trackingChain.aux1?.length > 0 && (
                    <div>
                      <h5 className={`text-[10px] font-black uppercase tracking-widest mb-4 ${theme === 'coldest' ? 'text-sky-400' : 'opacity-30'}`}>AUX 1 (Reverb/Comfort/Parallel)</h5>
                      <div className="flex flex-col gap-3">
                        {recipe.gangstaVox.trackingChain.aux1?.map((dive, dIdx) => (
                          <PluginBubble 
                            key={dIdx}
                            name={dive.name}
                            purpose={dive.purpose}
                            deepDive={dive.deepDive}
                            isRegenerating={regeneratingPluginId === `tracking-aux1-0-${dIdx}`}
                            onRegenerate={() => handleRegenerate(dive, 0, dIdx, 'vocal-track-fx')} 
                            onCorrect={onCorrectPlugin}
                            onContactSupport={onContactSupport}
                            onUpdateParameters={(newParams) => handleUpdatePluginParameters('tracking-aux1', 0, dIdx, newParams)}
                            theme={theme}
                            className={theme === 'coldest' ? 'bg-sky-900/40 border-sky-500/40 shadow-md' : 'bg-white/5 border-white/10'}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                  {recipe.gangstaVox.trackingChain.aux2 && recipe.gangstaVox.trackingChain.aux2?.length > 0 && (
                    <div>
                      <h5 className={`text-[10px] font-black uppercase tracking-widest mb-4 ${theme === 'coldest' ? 'text-sky-400' : 'opacity-30'}`}>AUX 2 (Delay/FX)</h5>
                      <div className="flex flex-col gap-3">
                        {recipe.gangstaVox.trackingChain.aux2?.map((dive, dIdx) => (
                          <PluginBubble 
                            key={dIdx}
                            name={dive.name}
                            purpose={dive.purpose}
                            deepDive={dive.deepDive}
                            isRegenerating={regeneratingPluginId === `tracking-aux2-0-${dIdx}`}
                            onRegenerate={() => handleRegenerate(dive, 0, dIdx, 'vocal-track-fx')}
                            onCorrect={onCorrectPlugin}
                            onContactSupport={onContactSupport}
                            onUpdateParameters={(newParams) => handleUpdatePluginParameters('tracking-aux2', 0, dIdx, newParams)}
                            theme={theme}
                            className={theme === 'coldest' ? 'bg-sky-900/40 border-sky-500/40 shadow-md' : 'bg-white/5 border-white/10'}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {recipe.gangstaVox.trackingChain.dawRoutingInstructions && (
                  <div className="mt-8 pt-6 border-t border-sky-500/20">
                    <h5 className={`text-[10px] font-black uppercase tracking-widest mb-4 ${theme === 'coldest' ? 'text-sky-400' : 'opacity-30'}`}>DAW I/O Routing Guide</h5>
                    <div className={`p-4 rounded-2xl text-xs font-bold whitespace-pre-wrap ${theme === 'coldest' ? 'bg-black/40 text-sky-200' : 'bg-white/5 text-white/70'}`}>
                      {recipe.gangstaVox.trackingChain.dawRoutingInstructions}
                    </div>
                  </div>
                )}

                {recipe.gangstaVox.trackingChain.dspUsageNote && (
                  <div className="mt-4 pt-4 border-t border-sky-500/10">
                    <h5 className={`text-[10px] font-black uppercase tracking-widest mb-3 ${theme === 'coldest' ? 'text-sky-500/60' : 'opacity-30'}`}>DSP Usage Note</h5>
                    <div className={`p-3 rounded-xl text-[10px] font-medium leading-relaxed ${theme === 'coldest' ? 'bg-sky-950/30 text-sky-300' : 'bg-black/20 text-white/50'}`}>
                      {recipe.gangstaVox.trackingChain.dspUsageNote}
                    </div>
                  </div>
                )}

                <div className="mt-8 pt-6 border-t border-sky-500/20">
                  <h5 className={`text-[10px] font-black uppercase tracking-widest mb-4 ${theme === 'coldest' ? 'text-sky-400' : 'opacity-30'}`}>
                    Redefine Apollo Tracking Vibe
                  </h5>
                  <div className="relative">
                    <div className="flex flex-col sm:flex-row gap-2">
                       <div className="relative flex-1">
                        <input
                          type="text"
                          value={trackingVibeSearch}
                          onChange={(e) => setTrackingVibeSearch(e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && handleRegenerateTrackingChainSubmit()}
                          placeholder="e.g. Z-Ro vocals this time..."
                          className={`w-full px-4 py-3 rounded-xl font-bold text-xs outline-none transition-all ${
                            theme === 'coldest' ? 'bg-black/60 border border-sky-500/30 focus:border-sky-500 text-white' : 'bg-black/20 border border-white/10 text-white'
                          }`}
                        />
                        <Search className="absolute right-3 top-3 w-4 h-4 opacity-30" />
                      </div>
                      <button
                        onClick={handleRegenerateTrackingChainSubmit}
                        disabled={isRegeneratingTrackingChain || !trackingVibeSearch.trim()}
                        className={`px-6 py-3 min-h-[44px] rounded-xl font-black text-[10px] uppercase tracking-widest transition-all whitespace-nowrap min-w-[120px] flex items-center justify-center ${
                          theme === 'coldest' 
                            ? 'bg-sky-500 text-white hover:bg-sky-400 disabled:opacity-50' 
                            : 'bg-white/10 text-white hover:bg-white/20 disabled:opacity-50'
                        }`}
                      >
                        {isRegeneratingTrackingChain ? (
                           <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          'Regenerate Chain'
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="space-y-8">
            {Array.isArray(recipe.gangstaVox?.vocalTracks) && recipe.gangstaVox.vocalTracks.map((layer, idx) => (
              <div key={idx}>
                <h4 className={`text-sm font-black uppercase tracking-widest mb-4 ${theme === 'coldest' ? 'text-sky-400' : 'opacity-40'}`}>{layer.name}</h4>
                <div className={`p-4 sm:p-6 rounded-3xl border ${theme === 'coldest' ? 'bg-sky-900/40 border-sky-500/40 shadow-xl' : 'bg-black/20 border-white/5'}`}>
                  <div className="mb-6">
                    <div className="flex justify-between items-center mb-2">
                      <h5 className={`text-[10px] font-black uppercase tracking-widest ${theme === 'coldest' ? 'text-sky-400' : 'opacity-30'}`}>{t('source_sound_goal')}</h5>
                      {(layer as any).plugin && (
                         <button 
                            onClick={() => handleRegenerate(layer, idx, 0, 'vocal-track')}
                            disabled={regeneratingPluginId === `vocal-track-${idx}-0`}
                            className="p-1 rounded-full bg-sky-500/10 hover:bg-sky-500/20 text-sky-400 transition-all"
                            title={t('regenerate_plugin') || 'Regenerate Plugin'}
                          >
                            <RefreshCw className={`w-3 h-3 ${regeneratingPluginId === `vocal-track-${idx}-0` ? 'animate-spin' : ''}`} />
                          </button>
                      )}
                    </div>
                    <p className="text-sm font-bold opacity-100">{layer.sourceSoundGoal}</p>
                    {(layer as any).plugin && (
                      <span className={`text-[10px] font-black uppercase tracking-widest mt-1 block ${theme === 'coldest' ? 'text-sky-400' : 'text-sky-400'}`}>{(layer as any).plugin}</span>
                    )}
                  </div>

                  {layer.deepDive && layer.deepDive?.length > 0 && (
                    <div className={`mb-6 p-4 rounded-2xl border ${
                      theme === 'coldest' ? 'bg-black/40 border-sky-500/20' : 'bg-white/5 border-white/10'
                    } ${regeneratingPluginId === `vocal-track-${idx}-0` ? 'opacity-50 blur-sm' : ''} relative`}>
                      {regeneratingPluginId === `vocal-track-${idx}-0` && (
                        <div className="absolute inset-0 flex items-center justify-center z-10">
                          <Loader2 className="w-6 h-6 animate-spin text-sky-500" />
                        </div>
                      )}
                      <div className="flex justify-between items-center mb-2">
                        <h5 className={`text-[8px] font-black uppercase tracking-widest ${theme === 'coldest' ? 'text-sky-400' : 'opacity-60'}`}>{t('source_settings')}</h5>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {Array.isArray(layer.deepDive) && layer.deepDive?.map((s, sIdx) => (
                          <div key={sIdx} className="flex justify-between text-[9px] font-bold">
                            <span className={`${theme === 'coldest' ? 'text-sky-300/70' : 'opacity-60'}`}>{s.parameter}</span>
                            <span className="text-current">{s.value}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {layer.loopGuide && (
                    <div className="mb-6">
                      <h5 className={`text-[10px] font-black uppercase tracking-widest mb-2 ${theme === 'coldest' ? 'text-sky-400' : 'opacity-30'}`}>{t('recording_arrangement_guide')}</h5>
                      <p className="text-sm font-bold opacity-100">{layer.loopGuide}</p>
                    </div>
                  )}
                  
                  {layer.fxPlugins && layer.fxPlugins?.length > 0 && (
                    <div className="mb-6">
                      <h5 className={`text-[10px] font-black uppercase tracking-widest mb-4 ${theme === 'coldest' ? 'text-sky-400' : 'opacity-30'}`}>{t('processing_chain')}</h5>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {Array.isArray(layer.fxPlugins) && layer.fxPlugins.map((dive, dIdx) => (
                        <PluginBubble 
                          key={dIdx}
                          name={dive.name}
                          purpose={dive.purpose}
                          deepDive={dive.deepDive}
                          isRegenerating={regeneratingPluginId === `vocal-track-fx-${idx}-${dIdx}`}
                          onRegenerate={() => handleRegenerate(dive, idx, dIdx, 'vocal-track-fx')}
                          onCorrect={onCorrectPlugin}
                          onContactSupport={onContactSupport}
                          onUpdateParameters={(newParams) => handleUpdatePluginParameters('layer_fx', idx, dIdx, newParams)}
                          theme={theme}
                          className={theme === 'coldest' ? 'bg-purple-900/40 border-purple-500/40 shadow-md' : 'bg-white/5 border-white/10'}
                        />
                        ))}
                      </div>
                    </div>
                  )}

                  {layer.busSend && (
                    <div className="mt-4">
                      <h5 className={`text-[10px] font-black uppercase tracking-widest mb-2 ${theme === 'coldest' ? 'text-sky-400' : 'opacity-30'}`}>{t('bus_routing')}</h5>
                      <span className={`text-[10px] font-bold px-3 py-1.5 rounded-xl border ${
                        theme === 'coldest' ? 'bg-orange-500 text-white border-orange-400' : 'bg-orange-500/20 text-orange-400 border-orange-500/30'
                      }`}>{t('sends_to')} {layer.busSend}</span>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="mt-8">
            <h4 className="text-sm font-black uppercase tracking-widest opacity-40 mb-4">{t('layering_strategy')}</h4>
            <div className={`p-6 rounded-3xl border ${theme === 'coldest' ? 'bg-white/50 border-white/40' : 'bg-black/20 border-white/5'}`}>
              <p className="text-sm font-bold opacity-90">{recipe.gangstaVox.layeringStrategy}</p>
            </div>
          </div>
        </motion.div>
      )}

      <div className={`mt-8 p-4 sm:p-6 rounded-3xl border ${theme === 'coldest' ? 'bg-[#020617]/80 border-sky-500/30' : 'bg-sky-900/20 border-sky-500/30'}`}>
        <h4 className={`text-sm font-black uppercase tracking-widest mb-2 ${theme === 'coldest' ? 'text-sky-400' : 'text-sky-600 dark:text-sky-400'}`}>{t('need_specific_help')}</h4>
        <p className="text-xs font-bold opacity-90 mb-4">{t('specific_help_desc')}</p>
        
        <div className="flex flex-col sm:flex-row gap-2 mb-6">
          <input
            id="specific-help-query"
            type="text"
            value={specificHelpQuery}
            onChange={(e) => setSpecificHelpQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSpecificHelpSearch()}
            placeholder={t('specific_help_placeholder')}
            className={`flex-1 px-4 py-3 rounded-xl font-bold text-sm outline-none transition-all ${
              theme === 'coldest' ? 'bg-black/60 border-2 border-sky-500/30 focus:border-sky-500 text-white' : 'bg-black/40 border-2 border-sky-500/30 focus:border-sky-500'
            }`}
          />
          <button
            onClick={handleSpecificHelpSearch}
            disabled={isLoadingSpecificHelp || !specificHelpQuery.trim()}
            aria-label="Ask Specific Help"
            className={`px-6 py-3 min-h-[44px] rounded-xl font-black text-xs uppercase tracking-widest transition-all flex items-center justify-center disabled:opacity-50 ${
              theme === 'coldest' ? 'bg-sky-600 text-white hover:bg-sky-700 shadow-lg shadow-sky-900/20' : 'bg-sky-500 text-white hover:bg-sky-600'
            }`}
          >
            {isLoadingSpecificHelp ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
          </button>
        </div>

        {chatHistory.length > 0 && (
          <div className="space-y-4 mt-6 pt-6 border-t border-sky-500/20 max-h-[400px] overflow-y-auto custom-scrollbar pr-2">
            {chatHistory.map((msg, idx) => (
              <motion.div 
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                key={idx} 
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div className={`max-w-[85%] p-4 rounded-2xl border ${
                  msg.role === 'user' 
                    ? (theme === 'coldest' ? 'bg-sky-600 text-white border-sky-700 rounded-tr-sm' : 'bg-sky-500 text-white border-sky-600 rounded-tr-sm')
                    : (theme === 'coldest' ? 'bg-white border-sky-100 rounded-tl-sm' : 'bg-black/40 border-sky-500/20 rounded-tl-sm')
                }`}>
                  {msg.role === 'model' && (
                    <div className="flex items-center gap-2 mb-2">
                      <div className="w-5 h-5 rounded-full bg-sky-500 flex items-center justify-center text-[8px] font-black text-white">{t('ai')}</div>
                      <span className="text-[10px] font-black uppercase tracking-widest text-sky-500">{t('architect')}</span>
                    </div>
                  )}
                  <div className="text-sm font-bold opacity-90 leading-relaxed whitespace-pre-wrap markdown-body">
                    <Markdown>{msg.content}</Markdown>
                  </div>
                </div>
              </motion.div>
            ))}
            <div ref={chatEndRef} />
          </div>
        )}
      </div>


      {/* Error Modal */}
      <ErrorModal
        isOpen={errorModal.isOpen}
        onClose={() => setErrorModal(prev => ({ ...prev, isOpen: false }))}
        title={errorModal.title}
        errorMessage={errorModal.message}
        stackTrace={errorModal.stack}
      />

      {/* Studio AI Co-Pilot Chat Drawer */}
      <StudioCopilotChat
        isOpen={showCopilot}
        onClose={() => setShowCopilot(false)}
        recipe={recipe as any}
        plugins={plugins}
        userEmail={userEmail}
        theme={theme}
        onApplyRecipeMutation={handleApplyCoPilotRecipeMutation}
        onUndo={handleUndoCoPilot}
        canUndo={undoStack.length > 0}
        undoSummary={undoStack[undoStack.length - 1]?.summary}
      />
    </motion.div>
  );
};
