import { describe, expect, it } from 'vitest';
import { ProfileManager } from '../../src/background/profile-manager';
import { UsageTracker } from '../../src/background/usage-tracker';
import { STORAGE_KEYS } from '../../src/shared/constants';
import { emptyUsage, sanitizeUsage } from '../../src/shared/limits';
import {
  cleanProfileName,
  createProfile,
  defaultProfiles,
  deleteProfile,
  isProfileId,
  MAX_PROFILES,
  nextProfileId,
  ProfileError,
  profileLabel,
  profileList,
  renameProfile,
  sanitizeProfiles,
  switchProfile,
  withoutUsage,
  type ProfilesState,
} from '../../src/shared/profiles';
import { defaultSettings, sanitizeSettings } from '../../src/shared/settings';
import type { Settings } from '../../src/shared/types';
import { makeSettings, memoryArea, vid } from '../helpers';

const NOON = new Date(2026, 0, 15, 12).getTime();

/** Live settings that differ from the defaults in rules and in every shared setting. */
const live = (): Settings =>
  makeSettings((s) => {
    s.categories.science = true;
    s.shortsMode = 'block-all';
    s.limits.dailyMinutes = 60;
    s.uiLanguage = 'bn';
    s.privacy.historyRetentionDays = 30;
    s.sites.facebook = false;
    s.setupDone = true;
  });

const withTwo = (): ProfilesState => createProfile(defaultProfiles(), 'Sara', 'fresh', live(), defaultSettings());

describe('profile names', () => {
  it('collapses spaces, removes control and direction characters and caps the length', () => {
    expect(cleanProfileName('  Sara   Ali ')).toBe('Sara Ali');
    expect(cleanProfileName('Sa\u0000ra\u202e')).toBe('Sara');
    expect(cleanProfileName('x'.repeat(100))).toHaveLength(40);
    // 41 Bangla conjuncts (two code points joined by a virama, three code units each) keep 40 whole.
    expect(cleanProfileName('ক্ষ'.repeat(41))).toBe('ক্ষ'.repeat(40));
    expect(cleanProfileName('   ')).toBeNull();
    expect(cleanProfileName(5)).toBeNull();
  });

  it('shows the unnamed first profile as the main profile', () => {
    expect(profileLabel({ name: '' })).toBe('Main profile');
    expect(profileLabel({ name: 'Sara' })).toBe('Sara');
  });

  it('accepts only short ids that start with p', () => {
    expect(isProfileId('p1')).toBe(true);
    expect(isProfileId('p12ab')).toBe(true);
    for (const id of ['', 'p', '1', 'P1', 'p1-', '../p1', 'p'.repeat(20), 7]) expect(isProfileId(id)).toBe(false);
  });
});

describe('sanitizeProfiles', () => {
  it('starts with one unnamed profile', () => {
    expect(sanitizeProfiles(undefined, NOON)).toEqual(defaultProfiles());
    expect(sanitizeProfiles({ activeId: 'p1', profiles: 'x' }, NOON)).toEqual(defaultProfiles());
    expect(sanitizeProfiles({ activeId: 'p1', profiles: [] }, NOON)).toEqual(defaultProfiles());
  });

  it('drops broken and duplicate entries, keeps at most six and never stores a copy for the active one', () => {
    const raw = {
      activeId: 'p2',
      profiles: [
        { id: 'p1', name: 'A', settings: live(), usage: emptyUsage(NOON) },
        { id: 'p1', name: 'Duplicate', settings: null, usage: null },
        { id: 'bad id', name: 'B', settings: null, usage: null },
        null,
        { id: 'p2', name: 'C', settings: live(), usage: emptyUsage(NOON) },
        ...Array.from({ length: 8 }, (_, i) => ({ id: `p${String(i + 3)}`, name: `N${String(i)}`, settings: null, usage: null })),
      ],
    };
    const state = sanitizeProfiles(raw, NOON);
    expect(state.profiles).toHaveLength(MAX_PROFILES);
    expect(state.profiles.map((p) => p.id)).toEqual(['p1', 'p2', 'p3', 'p4', 'p5', 'p6']);
    expect(state.activeId).toBe('p2');
    const active = state.profiles.find((p) => p.id === 'p2');
    expect(active?.settings).toBeNull();
    expect(active?.usage).toBeNull();
    expect(state.profiles[0]?.settings?.limits.dailyMinutes).toBe(60);
  });

  it('falls back to the first profile when the active id is unknown', () => {
    const state = sanitizeProfiles({ activeId: 'p9', profiles: [{ id: 'p3', name: 'X', settings: live(), usage: null }] }, NOON);
    expect(state.activeId).toBe('p3');
    expect(state.profiles[0]?.settings).toBeNull();
  });

  it('sanitizes the stored settings of other profiles', () => {
    const state = sanitizeProfiles(
      { activeId: 'p1', profiles: [{ id: 'p1', name: '' }, { id: 'p2', name: 'B', settings: { shortsMode: 'nonsense', enabled: 'yes' } }] },
      NOON,
    );
    expect(state.profiles[1]?.settings).toEqual(sanitizeSettings({ shortsMode: 'nonsense', enabled: 'yes' }));
  });
});

describe('profile changes', () => {
  it('adds a fresh profile with the defaults, Quick setup pending and the shared settings', () => {
    const state = withTwo();
    expect(profileList(state)).toEqual({
      activeId: 'p1',
      profiles: [
        { id: 'p1', name: '', active: true },
        { id: 'p2', name: 'Sara', active: false },
      ],
    });
    const added = state.profiles[1]?.settings;
    expect(added?.setupDone).toBe(false);
    expect(added?.shortsMode).toBe(defaultSettings().shortsMode);
    expect(added?.limits).toEqual(defaultSettings().limits);
    expect(added?.uiLanguage).toBe('bn');
    expect(added?.privacy.historyRetentionDays).toBe(30);
    expect(added?.sites.facebook).toBe(false);
  });

  it('adds a copy of the live settings that does not share objects with them', () => {
    const settings = live();
    const state = createProfile(defaultProfiles(), 'Copy', 'copy', settings, defaultSettings());
    const copy = state.profiles[1]?.settings;
    expect(copy).toEqual(settings);
    settings.channels.approved.push({ key: '@x', name: 'X', handle: '@x', id: null, category: 'science', addedAt: 1 });
    expect(copy?.channels.approved).toHaveLength(0);
  });

  it('refuses empty and duplicate names (the main profile’s label included) and a seventh profile', () => {
    expect(() => createProfile(defaultProfiles(), '  ', 'copy', live(), defaultSettings())).toThrow(ProfileError);
    expect(() => createProfile(withTwo(), 'sara', 'copy', live(), defaultSettings())).toThrow('There is already a profile called “sara”.');
    expect(() => createProfile(withTwo(), 'Main Profile', 'copy', live(), defaultSettings())).toThrow(ProfileError);
    let state = defaultProfiles();
    for (let i = 1; i < MAX_PROFILES; i++) state = createProfile(state, `Child ${String(i)}`, 'fresh', live(), defaultSettings());
    expect(state.profiles).toHaveLength(MAX_PROFILES);
    expect(() => createProfile(state, 'One more', 'fresh', live(), defaultSettings())).toThrow('There can be at most 6 profiles.');
  });

  it('reuses the lowest free id', () => {
    let state = createProfile(withTwo(), 'Omar', 'fresh', live(), defaultSettings());
    state = deleteProfile(state, 'p2');
    expect(nextProfileId(state)).toBe('p2');
  });

  it('renames, keeping its own name allowed', () => {
    const state = renameProfile(withTwo(), 'p2', 'SARA');
    expect(state.profiles[1]?.name).toBe('SARA');
    expect(renameProfile(state, 'p1', 'Parent').profiles[0]?.name).toBe('Parent');
    expect(() => renameProfile(state, 'p1', 'sara')).toThrow(ProfileError);
    expect(() => renameProfile(state, 'p7', 'X')).toThrow('That profile no longer exists.');
  });

  it('never deletes the profile in use', () => {
    expect(() => deleteProfile(withTwo(), 'p1')).toThrow('Switch to another profile before deleting this one.');
    expect(deleteProfile(withTwo(), 'p2').profiles).toHaveLength(1);
    expect(() => deleteProfile(withTwo(), 'p5')).toThrow(ProfileError);
  });

  it('switches: the live settings and usage are stored, the other profile becomes live', () => {
    const state = withTwo();
    const liveUsage = { ...emptyUsage(NOON), seconds: 600 };
    const result = switchProfile(state, 'p2', { settings: live(), usage: liveUsage }, NOON);
    expect(result.state.activeId).toBe('p2');
    expect(result.settings.setupDone).toBe(false);
    expect(result.settings.uiLanguage).toBe('bn');
    expect(result.usage).toEqual(emptyUsage(NOON));
    const stored = result.state.profiles.find((p) => p.id === 'p1');
    expect(stored?.settings).toEqual(live());
    expect(stored?.usage?.seconds).toBe(600);
    expect(result.state.profiles.find((p) => p.id === 'p2')?.settings).toBeNull();

    // Back again: the time counted before is still there, and shared settings follow the live ones.
    const changed = { ...result.settings, uiLanguage: 'en' as const };
    const back = switchProfile(result.state, 'p1', { settings: changed, usage: result.usage }, NOON);
    expect(back.usage.seconds).toBe(600);
    expect(back.settings.limits.dailyMinutes).toBe(60);
    expect(back.settings.uiLanguage).toBe('en');
  });

  it('switching to the profile in use changes nothing', () => {
    const state = withTwo();
    const usage = emptyUsage(NOON);
    const result = switchProfile(state, 'p1', { settings: live(), usage }, NOON);
    expect(result.state).toBe(state);
    expect(result.usage).toBe(usage);
    expect(() => switchProfile(state, 'p4', { settings: live(), usage }, NOON)).toThrow(ProfileError);
  });

  it('forgets the time of stored profiles', () => {
    const state = switchProfile(withTwo(), 'p2', { settings: live(), usage: { ...emptyUsage(NOON), seconds: 60 } }, NOON).state;
    expect(withoutUsage(state).profiles.every((p) => p.usage === null)).toBe(true);
  });
});

describe('ProfileManager', () => {
  const setup = (): { area: ReturnType<typeof memoryArea>; tracker: UsageTracker; manager: ProfileManager; clock: { now: number } } => {
    const clock = { now: NOON };
    const area = memoryArea({ [STORAGE_KEYS.settings]: live() });
    const tracker = new UsageTracker(area, () => clock.now);
    return { area, tracker, manager: new ProfileManager(area, tracker, () => clock.now), clock };
  };

  it('lists the main profile before anything is stored', async () => {
    const { manager } = setup();
    expect(await manager.list()).toEqual({ activeId: 'p1', profiles: [{ id: 'p1', name: '', active: true }] });
  });

  it('switches settings, usage and profiles in one write', async () => {
    const { area, tracker, manager } = setup();
    await tracker.tick(20);
    await manager.create('Sara', 'fresh');
    let writes = 0;
    const set = area.set.bind(area);
    area.set = (items) => {
      writes++;
      expect(Object.keys(items).sort()).toEqual([STORAGE_KEYS.profiles, STORAGE_KEYS.settings, STORAGE_KEYS.usage].sort());
      return set(items);
    };
    const list = await manager.switchTo('p2');
    expect(writes).toBe(1);
    expect(list.activeId).toBe('p2');
    expect(sanitizeSettings(area.data[STORAGE_KEYS.settings]).setupDone).toBe(false);
    expect(sanitizeUsage(area.data[STORAGE_KEYS.usage], NOON).seconds).toBe(0);
    const stored = sanitizeProfiles(area.data[STORAGE_KEYS.profiles], NOON);
    expect(stored.profiles.find((p) => p.id === 'p1')?.usage?.seconds).toBe(20);
  });

  it('counts a tick queued during a switch in exactly one profile', async () => {
    const { area, tracker, manager, clock } = setup();
    await manager.create('Sara', 'fresh');
    clock.now = NOON + 60_000;
    await Promise.all([tracker.tick(10), manager.switchTo('p2'), tracker.tick(5), tracker.shortViewed(vid(1))]);
    const liveUsage = sanitizeUsage(area.data[STORAGE_KEYS.usage], clock.now);
    const main = sanitizeProfiles(area.data[STORAGE_KEYS.profiles], clock.now).profiles.find((p) => p.id === 'p1');
    expect(main?.usage?.seconds).toBe(10);
    expect(liveUsage.seconds).toBe(5);
    expect(liveUsage.shortIds).toEqual([vid(1)]);
  });

  it('reports errors in the interface language and keeps storage as it was', async () => {
    const { area, manager } = setup();
    await manager.create('Sara', 'copy');
    const before = structuredClone(area.data);
    await expect(manager.create('SARA', 'copy')).rejects.toThrow(ProfileError);
    await expect(manager.remove('p1')).rejects.toThrow(ProfileError);
    expect(area.data).toEqual(before);
  });

  it('renames and deletes', async () => {
    const { manager } = setup();
    await manager.create('Sara', 'copy');
    await manager.rename('p1', 'Parent');
    const list = await manager.remove('p2');
    expect(list.profiles).toEqual([{ id: 'p1', name: 'Parent', active: true }]);
  });

  it('forgets stored time on clear, keeping the profiles', async () => {
    const { tracker, manager } = setup();
    await tracker.tick(20);
    await manager.create('Sara', 'copy');
    await manager.switchTo('p2');
    const list = await manager.clearUsage();
    expect(list.profiles).toHaveLength(2);
    await manager.switchTo('p1');
    expect((await tracker.read()).seconds).toBe(0);
  });
});
