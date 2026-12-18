/**
 * Keeps the profiles (src/shared/profiles.ts) in storage. Every change runs in the usage
 * tracker's queue, and a switch writes the settings, the usage record and the profiles in one
 * storage call, so content scripts see the new profile all at once.
 */
import { STORAGE_KEYS } from '../shared/constants';
import { sanitizeUsage } from '../shared/limits';
import {
  createProfile,
  deleteProfile,
  profileList,
  renameProfile,
  sanitizeProfiles,
  switchProfile,
  withoutUsage,
  type ProfileList,
  type ProfileStart,
  type ProfilesState,
} from '../shared/profiles';
import { defaultSettings } from '../shared/settings';
import type { KeyValueArea } from '../storage/settings-storage';
import { loadSettings } from '../storage/settings-storage';
import type { UsageTracker } from './usage-tracker';

export class ProfileManager {
  constructor(
    private readonly area: KeyValueArea,
    private readonly usage: UsageTracker,
    private readonly now: () => number = Date.now,
  ) {}

  private async read(): Promise<ProfilesState> {
    const raw = await this.area.get(STORAGE_KEYS.profiles);
    return sanitizeProfiles(raw[STORAGE_KEYS.profiles], this.now());
  }

  private change(mutate: (state: ProfilesState) => Promise<ProfilesState> | ProfilesState): Promise<ProfileList> {
    return this.usage.exclusive(async () => {
      const next = await mutate(await this.read());
      await this.area.set({ [STORAGE_KEYS.profiles]: next });
      return profileList(next);
    });
  }

  list(): Promise<ProfileList> {
    return this.read().then(profileList);
  }

  create(name: string, start: ProfileStart): Promise<ProfileList> {
    return this.change(async (state) => createProfile(state, name, start, await loadSettings(this.area), defaultSettings()));
  }

  rename(id: string, name: string): Promise<ProfileList> {
    return this.change((state) => renameProfile(state, id, name));
  }

  remove(id: string): Promise<ProfileList> {
    return this.change((state) => deleteProfile(state, id));
  }

  switchTo(id: string): Promise<ProfileList> {
    return this.usage.exclusive(async () => {
      const now = this.now();
      const [state, settings, rawUsage] = await Promise.all([this.read(), loadSettings(this.area), this.area.get(STORAGE_KEYS.usage)]);
      const usage = sanitizeUsage(rawUsage[STORAGE_KEYS.usage], now);
      const result = switchProfile(state, id, { settings, usage }, now);
      await this.area.set({
        [STORAGE_KEYS.settings]: result.settings,
        [STORAGE_KEYS.usage]: result.usage,
        [STORAGE_KEYS.profiles]: result.state,
      });
      return profileList(result.state);
    });
  }

  /** Forgets the time counted in the profiles that are not active (part of "Delete all data"). */
  clearUsage(): Promise<ProfileList> {
    return this.change(withoutUsage);
  }
}
