import { describe, expect, it } from 'vitest';
import { ClassificationEngine } from '../../src/classifier/classification-engine';
import { isApprovableCategory } from '../../src/rules/categories';
import {
  CHANNEL_PACKS,
  addPack,
  findPack,
  isChannelPackId,
  packCategories,
  packProgress,
  removePack,
  type PackChannel,
} from '../../src/rules/channel-packs';
import { channelKey, normalizeChannelId, normalizeHandle } from '../../src/rules/channel-identity';
import { LIMITS } from '../../src/shared/constants';
import { sanitizeSettings } from '../../src/shared/settings';
import type { ApprovedChannel, Settings } from '../../src/shared/types';
import { FakeThumbnail, makeMeta, makeSettings } from '../helpers';

const ALL_CHANNELS = CHANNEL_PACKS.flatMap<PackChannel>((p) => p.channels);
const SCIENCE_PACK = findPack('science');
const YOUNG = findPack('young-children');

function approvedEntry(n: number): ApprovedChannel {
  const ref = { name: `Hand ${String(n)}`, handle: `@hand${String(n)}`, id: null };
  return { ...ref, key: channelKey(ref), category: 'education', addedAt: 1 };
}

describe('pack data', () => {
  it('has unique pack ids, each with a label, description and channels', () => {
    expect(new Set(CHANNEL_PACKS.map((p) => p.id)).size).toBe(CHANNEL_PACKS.length);
    for (const p of CHANNEL_PACKS) {
      expect(p.label.length).toBeGreaterThan(0);
      expect(p.description.length).toBeGreaterThan(0);
      expect(p.channels.length).toBeGreaterThanOrEqual(3);
    }
  });

  it('stores handles and ids exactly as the matcher normalises them', () => {
    for (const c of ALL_CHANNELS) {
      expect(normalizeHandle(c.handle), c.name).toBe(c.handle);
      expect(normalizeChannelId(c.id), c.name).toBe(c.id);
      expect(isApprovableCategory(c.category), c.name).toBe(true);
    }
  });

  it('never lists the same channel twice', () => {
    expect(new Set(ALL_CHANNELS.map((c) => c.id)).size).toBe(ALL_CHANNELS.length);
    expect(new Set(ALL_CHANNELS.map((c) => c.handle)).size).toBe(ALL_CHANNELS.length);
  });

  it('recognises only known pack ids', () => {
    expect(isChannelPackId('science')).toBe(true);
    expect(isChannelPackId('nope')).toBe(false);
    expect(isChannelPackId(3)).toBe(false);
  });
});

describe('addPack', () => {
  it('approves every channel by id and handle, tagged with the pack', () => {
    const r = addPack(makeSettings(), SCIENCE_PACK, 42);
    expect(r.added).toBe(SCIENCE_PACK.channels.length);
    const approved = r.settings.channels.approved;
    expect(approved).toHaveLength(SCIENCE_PACK.channels.length);
    for (const a of approved) {
      expect(a).toMatchObject({ pack: 'science', addedAt: 42 });
      expect(a.key).toMatch(/^id:UC/);
      expect(a.handle).toMatch(/^@/);
    }
    expect(packProgress(r.settings, SCIENCE_PACK)).toEqual({ approved: approved.length, total: approved.length });
  });

  it("turns on the pack's categories that were off, and reports them", () => {
    const before = makeSettings();
    expect(before.categories.cartoons).toBe(false);
    const r = addPack(before, YOUNG);
    expect(r.turnedOn).toEqual(['cartoons']);
    expect(r.settings.categories.cartoons).toBe(true);
    expect(r.settings.categories.kids).toBe(true);
    expect(packCategories(YOUNG)).toEqual(['kids', 'cartoons']);
  });

  it('never unblocks a channel the parent blocked', () => {
    const veritasium = SCIENCE_PACK.channels.find((c) => c.handle === '@veritasium');
    if (!veritasium) throw new Error('fixture');
    const blockedRef = { name: 'Veritasium', handle: '@veritasium', id: null };
    const s = makeSettings((x) => (x.channels.blocked = [{ ...blockedRef, key: channelKey(blockedRef), addedAt: 1 }]));
    const r = addPack(s, SCIENCE_PACK);
    expect(r.skippedBlocked).toBe(1);
    expect(r.settings.channels.blocked).toHaveLength(1);
    expect(r.settings.channels.approved.some((a) => a.id === veritasium.id)).toBe(false);
  });

  it('keeps a channel the parent already approved, with their category', () => {
    const ref = { name: 'Khan Academy', handle: '@khanacademy', id: null };
    const s = makeSettings((x) => (x.channels.approved = [{ ...ref, key: channelKey(ref), category: 'kids', addedAt: 1 }]));
    const r = addPack(s, SCIENCE_PACK);
    expect(r.alreadyApproved).toBe(1);
    const khan = r.settings.channels.approved.filter((a) => a.name === 'Khan Academy');
    expect(khan).toEqual([{ ...ref, key: channelKey(ref), category: 'kids', addedAt: 1 }]);
  });

  it('is idempotent', () => {
    const once = addPack(makeSettings(), SCIENCE_PACK).settings;
    const twice = addPack(once, SCIENCE_PACK);
    expect(twice.added).toBe(0);
    expect(twice.alreadyApproved).toBe(SCIENCE_PACK.channels.length);
    expect(twice.settings.channels.approved).toEqual(once.channels.approved);
  });

  it('stops at the approved-list limit', () => {
    const s = makeSettings((x) => {
      x.channels.approved = Array.from({ length: LIMITS.channelsPerList - 2 }, (_, i) => approvedEntry(i));
    });
    const r = addPack(s, SCIENCE_PACK);
    expect(r.added).toBe(2);
    expect(r.skippedFull).toBe(SCIENCE_PACK.channels.length - 2);
    expect(r.settings.channels.approved).toHaveLength(LIMITS.channelsPerList);
  });
});

describe('removePack', () => {
  it('removes only the channels the pack added and leaves categories on', () => {
    const hand = approvedEntry(1);
    let s: Settings = makeSettings((x) => (x.channels.approved = [hand]));
    s = addPack(s, YOUNG).settings;
    s = addPack(s, SCIENCE_PACK).settings;
    const after = removePack(s, YOUNG);
    expect(after.channels.approved.some((a) => a.pack === 'young-children')).toBe(false);
    expect(after.channels.approved.filter((a) => a.pack === 'science')).toHaveLength(SCIENCE_PACK.channels.length);
    expect(after.channels.approved).toContainEqual(hand);
    expect(after.categories.cartoons).toBe(true);
  });
});

describe('stored settings', () => {
  it('keeps a known pack tag and drops an unknown one', () => {
    const s = addPack(makeSettings(), SCIENCE_PACK).settings;
    const raw = JSON.parse(JSON.stringify(s)) as { channels: { approved: Record<string, unknown>[] } };
    const first = raw.channels.approved[0];
    const second = raw.channels.approved[1];
    if (!first || !second) throw new Error('fixture');
    second['pack'] = 'made-up-pack';
    const clean = sanitizeSettings(raw);
    expect(clean.channels.approved[0]?.pack).toBe('science');
    expect(clean.channels.approved[1]).not.toHaveProperty('pack');
  });
});

describe('pack channels are still checked', () => {
  // Science Max has no built-in name hint (src/rules/categories.ts), so only the pack approves it.
  const max = SCIENCE_PACK.channels.find((c) => c.handle === '@sciencemax');
  if (!max) throw new Error('fixture');
  const settings = addPack(makeSettings(), SCIENCE_PACK).settings;
  const engine = new ClassificationEngine(settings, { thumbnail: new FakeThumbnail(), ai: null, now: () => 1_000 });
  // On a feed card YouTube often shows only the display name and a channel link.
  const channel = { name: max.name, handle: null, id: max.id };

  it('needs the pack: the same video is not shown without it', async () => {
    const plain = new ClassificationEngine(makeSettings(), { thumbnail: new FakeThumbnail(), ai: null, now: () => 1_000 });
    const out = await plain.classify(makeMeta({ title: 'Episode 12', channel }));
    expect(out.result.decision).not.toBe('ALLOWED');
  });

  it('allows an ordinary video from the channel', async () => {
    const out = await engine.classify(makeMeta({ title: 'Episode 12', channel }));
    expect(out.result.decision).toBe('ALLOWED');
  });

  it('hides an unsafe video even though the channel is in a pack', async () => {
    const out = await engine.classify(makeMeta({ title: 'Episode 13: bikini special', channel }));
    expect(out.result.decision).toBe('BLOCKED');
  });

  it('does not match a look-alike channel with the same name', async () => {
    const fake = { name: max.name, handle: '@sciencemax-clips', id: null };
    const out = await engine.classify(makeMeta({ title: 'Episode 12', channel: fake }));
    expect(out.result.decision).not.toBe('ALLOWED');
  });
});
