import type { AppTheme } from '../types';

export interface StudioThemePalette {
  shellCard: string;
  innerCard: string;
  elevatedCard: string;
  accentCard: string;
  heading: string;
  subtext: string;
  muted: string;
  accentText: string;
  pillActive: string;
  pillInactive: string;
  primaryBtn: string;
  secondaryBtn: string;
  input: string;
  badge: string;
  badgeSuccess: string;
  badgeWarn: string;
  badgeError: string;
  barBg: string;
  barFill: string;
  divider: string;
}

/**
 * Shared BeatGangsta visual constitution aligned strictly to CritiqueCard.tsx and RecipeCard.tsx
 * across all 4 AppThemes: coldest, crazy-bird, hustle-time, and chef-mode.
 */
export function getStudioThemePalette(theme: AppTheme | string): StudioThemePalette {
  switch (theme) {
    case 'crazy-bird':
      return {
        shellCard: 'bg-[#1a0505]/95 border-red-500/35 text-red-50 shadow-2xl',
        innerCard: 'bg-black/45 border-red-500/25 text-red-50',
        elevatedCard: 'bg-red-950/35 border-red-500/40 text-white shadow-md',
        accentCard: 'bg-red-950/45 border-red-400/50 text-white shadow-md',
        heading: 'text-white',
        subtext: 'text-red-200/80',
        muted: 'text-red-300/60',
        accentText: 'text-red-400',
        pillActive: 'bg-red-600 text-white border-red-400 shadow-md',
        pillInactive: 'bg-black/40 hover:bg-black/60 text-red-200 border-red-500/25',
        primaryBtn: 'bg-red-600 hover:bg-red-500 text-white shadow-lg shadow-red-600/25',
        secondaryBtn: 'bg-red-500/15 hover:bg-red-500/25 text-red-200 border-red-500/35',
        input: 'bg-black/50 border-red-500/30 focus:border-red-400 text-white placeholder:text-red-200/30',
        badge: 'bg-red-500/15 text-red-300 border-red-500/30',
        badgeSuccess: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
        badgeWarn: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
        badgeError: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
        barBg: 'bg-black/50',
        barFill: 'bg-gradient-to-t from-red-600 to-rose-400',
        divider: 'border-red-500/20',
      };

    case 'hustle-time':
      return {
        shellCard: 'bg-[#051a12]/95 border-yellow-500/35 text-yellow-50 shadow-2xl',
        innerCard: 'bg-black/40 border-yellow-500/25 text-yellow-50',
        elevatedCard: 'bg-emerald-950/45 border-yellow-500/40 text-white shadow-md',
        accentCard: 'bg-emerald-900/45 border-yellow-400/50 text-white shadow-md',
        heading: 'text-white',
        subtext: 'text-yellow-100/80',
        muted: 'text-yellow-200/60',
        accentText: 'text-yellow-400',
        pillActive: 'bg-yellow-500 text-emerald-950 border-yellow-300 shadow-md font-black',
        pillInactive: 'bg-black/40 hover:bg-black/60 text-yellow-200 border-yellow-500/25',
        primaryBtn: 'bg-yellow-500 hover:bg-yellow-400 text-emerald-950 shadow-lg shadow-yellow-500/20 font-black',
        secondaryBtn: 'bg-yellow-500/15 hover:bg-yellow-500/25 text-yellow-200 border-yellow-500/35',
        input: 'bg-black/45 border-yellow-500/30 focus:border-yellow-400 text-white placeholder:text-yellow-200/30',
        badge: 'bg-yellow-500/15 text-yellow-300 border-yellow-500/30',
        badgeSuccess: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/35',
        badgeWarn: 'bg-amber-500/20 text-amber-300 border-amber-500/35',
        badgeError: 'bg-red-500/20 text-red-300 border-red-500/40',
        barBg: 'bg-black/50',
        barFill: 'bg-gradient-to-t from-emerald-500 to-yellow-400',
        divider: 'border-yellow-500/20',
      };

    case 'chef-mode':
      return {
        shellCard: 'bg-white/95 border-orange-200 text-slate-900 shadow-xl',
        innerCard: 'bg-orange-50/75 border-orange-200 text-slate-900',
        elevatedCard: 'bg-white border-orange-200 text-slate-900 shadow-sm',
        accentCard: 'bg-orange-100/80 border-orange-300 text-slate-900 shadow-sm',
        heading: 'text-slate-900',
        subtext: 'text-slate-600',
        muted: 'text-slate-500',
        accentText: 'text-orange-600',
        pillActive: 'bg-orange-500 text-white border-orange-400 shadow-md',
        pillInactive: 'bg-white hover:bg-orange-50 text-slate-700 border-orange-200',
        primaryBtn: 'bg-orange-500 hover:bg-orange-600 text-white shadow-lg shadow-orange-500/20',
        secondaryBtn: 'bg-orange-100 hover:bg-orange-200 text-orange-800 border-orange-200',
        input: 'bg-white border-orange-200 focus:border-orange-400 text-slate-900 placeholder:text-slate-400',
        badge: 'bg-orange-100 text-orange-700 border-orange-200',
        badgeSuccess: 'bg-emerald-100 text-emerald-700 border-emerald-200',
        badgeWarn: 'bg-amber-100 text-amber-800 border-amber-300',
        badgeError: 'bg-red-100 text-red-700 border-red-200',
        barBg: 'bg-orange-100',
        barFill: 'bg-gradient-to-t from-orange-500 to-amber-400',
        divider: 'border-orange-200',
      };

    case 'coldest':
    default:
      return {
        shellCard: 'bg-white/95 border-sky-100 text-slate-900 shadow-xl',
        innerCard: 'bg-sky-50/75 border-sky-200/80 text-slate-900',
        elevatedCard: 'bg-white border-sky-100 text-slate-900 shadow-sm',
        accentCard: 'bg-sky-50 border-sky-300 text-slate-900 shadow-sm',
        heading: 'text-slate-900',
        subtext: 'text-slate-600',
        muted: 'text-slate-500',
        accentText: 'text-sky-600',
        pillActive: 'bg-sky-500 text-white border-sky-400 shadow-md',
        pillInactive: 'bg-white hover:bg-sky-50 text-slate-700 border-sky-200',
        primaryBtn: 'bg-sky-500 hover:bg-sky-600 text-white shadow-lg shadow-sky-500/20',
        secondaryBtn: 'bg-sky-100 hover:bg-sky-200 text-sky-800 border-sky-200',
        input: 'bg-white border-sky-200 focus:border-sky-400 text-slate-900 placeholder:text-slate-400',
        badge: 'bg-sky-100 text-sky-700 border-sky-200',
        badgeSuccess: 'bg-emerald-100 text-emerald-700 border-emerald-200',
        badgeWarn: 'bg-amber-100 text-amber-800 border-amber-300',
        badgeError: 'bg-red-100 text-red-700 border-red-200',
        barBg: 'bg-sky-100',
        barFill: 'bg-gradient-to-t from-sky-500 to-cyan-400',
        divider: 'border-sky-100',
      };
  }
}

export const ONE_SHOT_CATEGORIES_META: {
  id: string;
  label: string;
  color: string;
}[] = [
  { id: 'all', label: 'All One-Shots', color: '#38bdf8' },
  { id: 'kicks', label: 'Kicks', color: '#0ea5e9' },
  { id: '808s', label: '808s & Sub', color: '#f43f5e' },
  { id: 'snares', label: 'Snares', color: '#f59e0b' },
  { id: 'claps', label: 'Claps', color: '#ec4899' },
  { id: 'closed_hats', label: 'Closed Hats', color: '#10b981' },
  { id: 'open_hats', label: 'Open Hats', color: '#34d399' },
  { id: 'cymbals', label: 'Cymbals & Crashes', color: '#06b6d4' },
  { id: 'percs', label: 'Percussion', color: '#8b5cf6' },
  { id: 'toms', label: 'Toms', color: '#f97316' },
  { id: 'vox', label: 'Vox Chops', color: '#a855f7' },
  { id: 'fx', label: 'FX / Risers', color: '#6366f1' },
];
