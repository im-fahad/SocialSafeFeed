/**
 * Setup presets: a starting point for the person who uses this browser.
 *
 * A preset chooses the categories, strictness, Shorts mode and YouTube Restricted Mode, and
 * suggests channel packs. Whatever the preset, the music and dance filters and the thumbnail
 * check are turned on, and the safety checks run on every video. Blocked channels, keyword
 * rules, websites, the PIN, the AI settings and the history are left as they are.
 */
import { msg } from '../i18n';
import type { RestrictedMode, Settings, ShortsMode, Strictness } from '../shared/types';
import { APPROVABLE_CATEGORY_IDS, type ApprovableCategoryId } from './categories';
import { addPack, findPack, type AddPackResult, type ChannelPackId } from './channel-packs';

export interface Preset {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly categories: readonly ApprovableCategoryId[];
  readonly strictness: Strictness;
  readonly shortsMode: ShortsMode;
  readonly restrictedMode: RestrictedMode;
  /** Islamic content is always part of this preset, not an option. */
  readonly islamicAlways: boolean;
  /** Packs suggested for this preset. */
  readonly packs: readonly ChannelPackId[];
  /** Further packs suggested when the interface is in Bangla. */
  readonly banglaPacks: readonly ChannelPackId[];
}

export const PRESETS = [
  {
    id: 'young-child',
    label: msg('Young child (under 8)'),
    description: msg('Children’s shows, gentle cartoons and simple learning. Maximum strictness and no Shorts.'),
    categories: ['kids', 'cartoons', 'education', 'science', 'nature'],
    strictness: 'maximum',
    shortsMode: 'block-all',
    restrictedMode: 'strict',
    islamicAlways: false,
    packs: ['young-children'],
    banglaPacks: [],
  },
  {
    id: 'child',
    label: msg('Child (8–12)'),
    description: msg('Learning, science, hobbies and sport, plus children’s shows. No Shorts.'),
    categories: [
      'kids',
      'cartoons',
      'animation',
      'education',
      'science',
      'technology',
      'programming',
      'history',
      'nature',
      'documentaries',
      'sports',
      'crafts',
      'cooking',
    ],
    strictness: 'strict',
    shortsMode: 'block-all',
    restrictedMode: 'strict',
    islamicAlways: false,
    packs: ['science', 'nature'],
    banglaPacks: ['bangla-learning'],
  },
  {
    id: 'teen',
    label: msg('Teenager (13–17)'),
    description: msg('Learning, news, sport, health and hobbies. Approved Shorts only.'),
    categories: [
      'education',
      'science',
      'technology',
      'programming',
      'history',
      'finance',
      'news',
      'documentaries',
      'sports',
      'fitness',
      'health',
      'nature',
      'travel',
      'cooking',
      'crafts',
      'cars',
      'animation',
    ],
    strictness: 'strict',
    shortsMode: 'approved-only',
    restrictedMode: 'strict',
    islamicAlways: false,
    packs: ['science', 'programming', 'nature'],
    banglaPacks: ['bangla-learning'],
  },
  {
    id: 'adult-halal',
    label: msg('Adult, halal focus'),
    description: msg('Islamic learning, knowledge, news and everyday topics. Music and dance stay hidden.'),
    categories: [
      'islamic',
      'education',
      'science',
      'technology',
      'programming',
      'history',
      'finance',
      'news',
      'documentaries',
      'nature',
      'travel',
      'cooking',
      'health',
      'fitness',
      'sports',
      'home',
      'cars',
      'crafts',
    ],
    strictness: 'strict',
    shortsMode: 'approved-only',
    restrictedMode: 'moderate',
    islamicAlways: true,
    packs: ['islamic', 'science', 'nature'],
    banglaPacks: ['bangla-learning', 'bangla-news'],
  },
] as const satisfies readonly Preset[];

export type PresetId = (typeof PRESETS)[number]['id'];

export function findPreset(id: PresetId): Preset {
  const preset = PRESETS.find((p) => p.id === id);
  if (!preset) throw new Error(`Unknown preset: ${id}`);
  return preset;
}

export interface PresetChoice {
  /** Include Islamic content. Ignored when the preset always includes it. */
  islamic: boolean;
  /** Channel packs to add. */
  packs: readonly ChannelPackId[];
}

/** The packs to tick by default. */
export function suggestedPacks(preset: Preset, islamic: boolean, lang: 'en' | 'bn'): ChannelPackId[] {
  const packs: ChannelPackId[] = [...preset.packs];
  if ((islamic || preset.islamicAlways) && !packs.includes('islamic')) packs.push('islamic');
  if (lang === 'bn') packs.push(...preset.banglaPacks);
  return [...new Set(packs)];
}

export interface PresetResult {
  settings: Settings;
  packs: { id: ChannelPackId; result: AddPackResult }[];
}

/** Applies a preset and the chosen packs. Pure: returns new settings. */
export function applyPreset(settings: Settings, preset: Preset, choice: PresetChoice, now = Date.now()): PresetResult {
  const wanted = new Set<ApprovableCategoryId>(preset.categories);
  if (choice.islamic || preset.islamicAlways) wanted.add('islamic');
  else wanted.delete('islamic');
  const categories = { ...settings.categories };
  for (const id of APPROVABLE_CATEGORY_IDS) categories[id] = wanted.has(id);

  let next: Settings = {
    ...settings,
    enabled: true,
    categories,
    strictness: preset.strictness,
    shortsMode: preset.shortsMode,
    restrictedMode: preset.restrictedMode,
    blockMusic: true,
    blockDance: true,
    thumbnailAnalysis: true,
    imageModel: true,
    setupDone: true,
  };
  const packs: PresetResult['packs'] = [];
  for (const id of new Set(choice.packs)) {
    const result = addPack(next, findPack(id), now);
    packs.push({ id, result });
    next = result.settings;
  }
  return { settings: next, packs };
}
