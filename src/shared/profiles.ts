/**
 * Profiles: named sets of filtering rules and time limits, for children who share one Chrome
 * profile. The active profile lives in the usual settings and usage keys, so content scripts
 * and the engine never need to know profiles exist; the others are stored in `ysf.profiles`.
 *
 * Switching (in the service worker, behind the parent PIN) stores the live settings and usage
 * in the profile being left and loads the other one, in a single storage write.
 */
import { t } from '../i18n';
import { emptyUsage, sanitizeUsage, type UsageRecord } from './limits';
import { sanitizeSettings } from './settings';
import type { Settings } from './types';

export const MAX_PROFILES = 6;
export const PROFILE_NAME_MAX = 40;
const PROFILE_ID = /^p[0-9a-z]{1,12}$/;

/**
 * Settings that stay the same in every profile: they belong to the browser or to the parent,
 * not to a child (interface language, history retention, AI review and its consent, websites).
 */
export const SHARED_SETTINGS = ['uiLanguage', 'privacy', 'ai', 'sites'] as const satisfies readonly (keyof Settings)[];

export interface StoredProfile {
  id: string;
  /** Empty for the first profile until it is named ("Main profile" is shown). */
  name: string;
  /** Null for the active profile: its settings are the live ones. */
  settings: Settings | null;
  /** Null for the active profile, and for one that has not been used yet. */
  usage: UsageRecord | null;
}

export interface ProfilesState {
  activeId: string;
  profiles: StoredProfile[];
}

export interface ProfileSummary {
  id: string;
  name: string;
  active: boolean;
}

export interface ProfileList {
  activeId: string;
  profiles: ProfileSummary[];
}

export type ProfileStart = 'copy' | 'fresh';

export class ProfileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProfileError';
  }
}

export function isProfileId(value: unknown): value is string {
  return typeof value === 'string' && PROFILE_ID.test(value);
}

export function defaultProfiles(): ProfilesState {
  return { activeId: 'p1', profiles: [{ id: 'p1', name: '', settings: null, usage: null }] };
}

/** A name as typed: spaces collapsed, control characters removed, at most 40 characters. Null if empty. */
export function cleanProfileName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const name = raw.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
  if (name === '') return null;
  // Cut by user-perceived characters, so a Bangla conjunct or an emoji is never split.
  const characters = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(name)].map((s) => s.segment);
  return characters.slice(0, PROFILE_NAME_MAX).join('').trim();
}

/** The name to show: "Main profile" for the unnamed first profile. */
export function profileLabel(profile: { name: string }): string {
  return profile.name === '' ? t('Main profile') : profile.name;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Stored profiles, checked entry by entry. The active one always exists and holds no copy. */
export function sanitizeProfiles(raw: unknown, now: number): ProfilesState {
  if (!isRecord(raw) || !Array.isArray(raw['profiles'])) return defaultProfiles();
  const profiles: StoredProfile[] = [];
  for (const entry of raw['profiles']) {
    if (!isRecord(entry) || !isProfileId(entry['id']) || profiles.some((p) => p.id === entry['id'])) continue;
    profiles.push({
      id: entry['id'],
      name: cleanProfileName(entry['name']) ?? '',
      settings: entry['settings'] === null || entry['settings'] === undefined ? null : sanitizeSettings(entry['settings']),
      usage: entry['usage'] === null || entry['usage'] === undefined ? null : sanitizeUsage(entry['usage'], now),
    });
    if (profiles.length === MAX_PROFILES) break;
  }
  const first = profiles[0];
  if (!first) return defaultProfiles();
  const active = profiles.find((p) => p.id === raw['activeId']) ?? first;
  return {
    activeId: active.id,
    profiles: profiles.map((p) => (p.id === active.id ? { ...p, settings: null, usage: null } : p)),
  };
}

export function profileList(state: ProfilesState): ProfileList {
  return {
    activeId: state.activeId,
    profiles: state.profiles.map((p) => ({ id: p.id, name: p.name, active: p.id === state.activeId })),
  };
}

/** The lowest free id (p1, p2, …). */
export function nextProfileId(state: ProfilesState): string {
  for (let n = 1; ; n++) {
    const id = `p${String(n)}`;
    if (!state.profiles.some((p) => p.id === id)) return id;
  }
}

/** `target` with the settings every profile shares taken from `from`. */
export function withShared(target: Settings, from: Settings): Settings {
  return { ...target, uiLanguage: from.uiLanguage, privacy: from.privacy, ai: from.ai, sites: from.sites };
}

function checkName(state: ProfilesState, raw: unknown, exceptId: string | null): string {
  const name = cleanProfileName(raw);
  if (name === null) throw new ProfileError(t('Give the profile a name.'));
  const taken = state.profiles.some((p) => p.id !== exceptId && profileLabel(p).toLocaleLowerCase() === name.toLocaleLowerCase());
  if (taken) throw new ProfileError(t('There is already a profile called “{name}”.', { name }));
  return name;
}

/**
 * Adds a profile. It starts as a copy of the live settings, or from the strict defaults (Quick
 * setup then opens for it); either way with the shared settings and no time used.
 */
export function createProfile(state: ProfilesState, rawName: unknown, start: ProfileStart, live: Settings, fresh: Settings): ProfilesState {
  if (state.profiles.length >= MAX_PROFILES) throw new ProfileError(t('There can be at most {n} profiles.', { n: MAX_PROFILES }));
  const name = checkName(state, rawName, null);
  const settings = withShared(start === 'copy' ? structuredClone(live) : { ...fresh, setupDone: false }, live);
  return { ...state, profiles: [...state.profiles, { id: nextProfileId(state), name, settings, usage: null }] };
}

export function renameProfile(state: ProfilesState, id: string, rawName: unknown): ProfilesState {
  if (!state.profiles.some((p) => p.id === id)) throw new ProfileError(t('That profile no longer exists.'));
  const name = checkName(state, rawName, id);
  return { ...state, profiles: state.profiles.map((p) => (p.id === id ? { ...p, name } : p)) };
}

export function deleteProfile(state: ProfilesState, id: string): ProfilesState {
  if (id === state.activeId) throw new ProfileError(t('Switch to another profile before deleting this one.'));
  if (!state.profiles.some((p) => p.id === id)) throw new ProfileError(t('That profile no longer exists.'));
  return { ...state, profiles: state.profiles.filter((p) => p.id !== id) };
}

export interface SwitchResult {
  state: ProfilesState;
  settings: Settings;
  usage: UsageRecord;
}

/** Stores the live settings and usage in the active profile and makes `id` the live one. */
export function switchProfile(state: ProfilesState, id: string, live: { settings: Settings; usage: UsageRecord }, now: number): SwitchResult {
  const target = state.profiles.find((p) => p.id === id);
  if (!target) throw new ProfileError(t('That profile no longer exists.'));
  if (id === state.activeId) return { state, settings: live.settings, usage: live.usage };
  const settings = withShared(target.settings ?? live.settings, live.settings);
  const usage = target.usage ? sanitizeUsage(target.usage, now) : emptyUsage(now);
  return {
    state: {
      activeId: id,
      profiles: state.profiles.map((p) => {
        if (p.id === state.activeId) return { ...p, settings: live.settings, usage: live.usage };
        if (p.id === id) return { ...p, settings: null, usage: null };
        return p;
      }),
    },
    settings,
    usage,
  };
}

/** Forgets the time counted in every stored profile (part of "Delete all data"). */
export function withoutUsage(state: ProfilesState): ProfilesState {
  return { ...state, profiles: state.profiles.map((p) => ({ ...p, usage: null })) };
}
