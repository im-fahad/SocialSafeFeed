/**
 * Channel packs: ready-made lists of trusted channels a parent can approve in one step.
 *
 * - Every entry was checked on youtube.com on 2026-12-19: the @handle resolves to the channel id
 *   listed here, the channel shows YouTube's verified badge, and the display name matches. A
 *   channel whose official handle could not be confirmed was left out rather than guessed.
 * - Entries carry the id and the handle, so a look-alike channel with the same display name
 *   never matches (see channelMatches).
 * - Approving a channel adds a category signal only. Every video from these channels still
 *   goes through the blocked words, safety checks and thumbnail check.
 */
import { msg } from '../i18n';
import { LIMITS } from '../shared/constants';
import type { ApprovedChannel, Settings } from '../shared/types';
import type { ApprovableCategoryId } from './categories';
import { channelKey, channelMatches } from './channel-identity';

export const PACKS_VERIFIED_ON = '2026-12-19';

export interface PackChannel {
  readonly name: string;
  /** Lower-case handle with the leading "@", as normalizeHandle stores it. */
  readonly handle: string;
  /** The channel's "UC…" id. */
  readonly id: string;
  readonly category: ApprovableCategoryId;
}

export interface ChannelPack {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly channels: readonly PackChannel[];
}

export const CHANNEL_PACKS = [
  {
    id: 'young-children',
    label: msg('Young children'),
    description: msg('Learning, songs and gentle cartoons for toddlers and young children.'),
    channels: [
      { name: 'Sesame Street', handle: '@sesamestreet', id: 'UCoookXUzPciGrEZEXmh4Jjg', category: 'kids' },
      { name: 'Ms Rachel - Toddler Learning Videos', handle: '@msrachel', id: 'UCG2CL6EUjG8TVT1Tpl9nJdg', category: 'kids' },
      { name: 'Numberblocks', handle: '@numberblocks', id: 'UCPlwvN0w4qFSP1FllALB92w', category: 'kids' },
      { name: 'Alphablocks', handle: '@officialalphablocks', id: 'UC_qs3c0ehDvZkbiEbOj6Drg', category: 'kids' },
      { name: 'Super Simple Songs - Kids Songs', handle: '@supersimplesongs', id: 'UCLsooMJoIpl_7ux2jvdPB-Q', category: 'kids' },
      { name: 'PBS KIDS', handle: '@pbskids', id: 'UCrNnk0wFBnCS1awGjq_ijGQ', category: 'kids' },
      { name: 'Blippi - Educational Videos for Kids', handle: '@blippi', id: 'UC5PYHgAzJ1wLEidB58SK6Xw', category: 'kids' },
      { name: 'Bluey - Official Channel', handle: '@blueyofficialchannel', id: 'UCVzLLZkDuFGAE2BGdBuBNBg', category: 'cartoons' },
      { name: 'Nat Geo Kids', handle: '@natgeokids', id: 'UCXVCgDuD_QCkI7gTKU7-tpg', category: 'kids' },
      { name: 'SciShow Kids', handle: '@scishowkids', id: 'UCRFIPG2u1DxKLNuE3y2SjHA', category: 'kids' },
      { name: 'Peekaboo Kidz', handle: '@peekaboo_kidz', id: 'UCxlJ45KjG4XVcQ_hd8j227A', category: 'kids' },
    ],
  },
  {
    id: 'science',
    label: msg('Science & curiosity'),
    description: msg('Science explainers, experiments and lessons for older children and adults.'),
    channels: [
      { name: 'Kurzgesagt – In a Nutshell', handle: '@kurzgesagt', id: 'UCsXVk37bltHxD1rDPwtNM8Q', category: 'science' },
      { name: 'Veritasium', handle: '@veritasium', id: 'UCHnyfMqiRRG1u-2MsSQLbXA', category: 'science' },
      { name: 'SciShow', handle: '@scishow', id: 'UCZYTClx2T1of7BRZ86-8fow', category: 'science' },
      { name: 'Mark Rober', handle: '@markrober', id: 'UCY1kMZp36IQSyNx_9h4mpCg', category: 'science' },
      { name: 'SmarterEveryDay', handle: '@smartereveryday', id: 'UC6107grRI4m0o2-emgoDnAA', category: 'science' },
      { name: 'minutephysics', handle: '@minutephysics', id: 'UCUHW94eEFW7hkUMVaZz4eDg', category: 'science' },
      { name: 'Vsauce', handle: '@vsauce', id: 'UC6nSFpj9HTCZ5t-N3Rm3-HA', category: 'science' },
      { name: 'Science Max - Scholastic', handle: '@sciencemax', id: 'UCbprhISv-0ReKPPyhf7-Dtw', category: 'science' },
      { name: 'TED-Ed', handle: '@teded', id: 'UCsooa4yRKGN_zEE8iknghZA', category: 'education' },
      { name: 'CrashCourse', handle: '@crashcourse', id: 'UCX6b17PVsYBQ0ip5gyeme-Q', category: 'education' },
      { name: 'Khan Academy', handle: '@khanacademy', id: 'UC4a-Gbdw7vOaccHmFo40b9g', category: 'education' },
    ],
  },
  {
    id: 'islamic',
    label: msg('Islamic learning'),
    description: msg('Lectures, Quran study and Islamic reminders, plus Islamic cartoons for children.'),
    channels: [
      { name: 'Yaqeen Institute', handle: '@yaqeeninstituteofficial', id: 'UC3vHW2h22WE-pNi5WJtRIjg', category: 'islamic' },
      { name: 'Nouman Ali Khan - Official - Bayyinah', handle: '@bayyinah', id: 'UCRtiU-lpcBSi-ipFKyfIkug', category: 'islamic' },
      { name: 'OnePath Network', handle: '@onepathnetwork', id: 'UCQHRLH8RQIrdGWMhf5heWiA', category: 'islamic' },
      { name: 'Mufti Menk', handle: '@muftimenkofficial', id: 'UCNB_OaI4524fASt8h0IL8dw', category: 'islamic' },
      { name: 'Omar & Hana - Islamic Cartoons for Kids', handle: '@omarhanaislamicsongsforkids', id: 'UC178EmfQAV3OT-UpuO6WUMg', category: 'islamic' },
      { name: 'One4kids', handle: '@one4kids-zaky', id: 'UC5vfWTTPnKdFp-8s0KbqJhw', category: 'islamic' },
    ],
  },
  {
    id: 'bangla-learning',
    label: msg('Bangla learning'),
    description: msg('School lessons, skills and programming taught in Bangla.'),
    channels: [
      { name: '10 Minute School', handle: '@10msmain', id: 'UCL89KKkLs0tZKld-iIS3NGw', category: 'education' },
      { name: 'Shikho', handle: '@shikho', id: 'UCYfTpKVP5YQ7t7p6_eJhSEQ', category: 'education' },
      { name: 'Anisul Islam', handle: '@anisul-islam', id: 'UCEXwc6mNh7Lakj6lX-7a2Mg', category: 'programming' },
      { name: 'Stack Learner', handle: '@stacklearner', id: 'UCrmHQdRbYKFsB602Duho4Tw', category: 'programming' },
    ],
  },
  {
    id: 'bangla-news',
    label: msg('Bangla news'),
    description: msg('Bangladeshi and Bangla-language news channels. News can show distressing events; it suits teenagers and adults.'),
    channels: [
      { name: 'Jamuna TV', handle: '@jamunatvbd', id: 'UCN6sm8iHiPd0cnoUardDAnw', category: 'news' },
      { name: 'BBC News বাংলা', handle: '@bbcbangla', id: 'UChPD2BQ2dJ-w00klQQkc-Qg', category: 'news' },
      { name: 'Prothom Alo', handle: '@prothomalo', id: 'UCeG7m5-AJ4I0H4EIleIty4Q', category: 'news' },
      { name: 'Channel 24', handle: '@channel24digital', id: 'UCHLqIOMPk20w-6cFgkA90jw', category: 'news' },
      { name: 'Ekattor TV', handle: '@ekattortelevision', id: 'UCtqvtAVmad5zywaziN6CbfA', category: 'news' },
    ],
  },
  {
    id: 'programming',
    label: msg('Programming'),
    description: msg('Coding courses and computer science.'),
    channels: [
      { name: 'freeCodeCamp.org', handle: '@freecodecamp', id: 'UC8butISFwT-Wl7EV0hUK0BQ', category: 'programming' },
      { name: 'CS50', handle: '@cs50', id: 'UCcabW7890RKJzL968QWEykA', category: 'programming' },
      { name: 'The Coding Train', handle: '@thecodingtrain', id: 'UCvjgXvBlbQiydffZU7m1_aw', category: 'programming' },
      { name: 'Fireship', handle: '@fireship', id: 'UCsBjURrPoezykLs9EqgamOA', category: 'programming' },
      { name: 'Traversy Media', handle: '@traversymedia', id: 'UC29ju8bIPH5as8OGnQzwJyA', category: 'programming' },
      { name: 'Computerphile', handle: '@computerphile', id: 'UC9-y-6csu5WGm29I7JiwpnA', category: 'programming' },
    ],
  },
  {
    id: 'nature',
    label: msg('Nature & documentaries'),
    description: msg('Wildlife and documentary channels.'),
    channels: [
      { name: 'National Geographic', handle: '@natgeo', id: 'UCpVm7bg6pXKo1Pr6k5kxG9A', category: 'documentaries' },
      { name: 'Nat Geo Animals', handle: '@natgeoanimals', id: 'UCDPk9MG2RexnOMGTD-YnSnA', category: 'nature' },
      { name: 'BBC Earth', handle: '@bbcearth', id: 'UCwmZiChSryoWQCZMIQezgTg', category: 'nature' },
      { name: 'Free Documentary', handle: '@freedocumentary', id: 'UCijcd0GR0fkxCAZwkiuWqtQ', category: 'documentaries' },
      { name: 'DW Documentary', handle: '@dwdocumentary', id: 'UCW39zufHfsuGgpLviKh297Q', category: 'documentaries' },
    ],
  },
] as const satisfies readonly ChannelPack[];

export type ChannelPackId = (typeof CHANNEL_PACKS)[number]['id'];

export function isChannelPackId(value: unknown): value is ChannelPackId {
  return typeof value === 'string' && CHANNEL_PACKS.some((p) => p.id === value);
}

export function findPack(id: ChannelPackId): ChannelPack {
  const pack = CHANNEL_PACKS.find((p) => p.id === id);
  if (!pack) throw new Error(`Unknown channel pack: ${id}`);
  return pack;
}

/** The categories a pack's channels belong to, in first-seen order. */
export function packCategories(pack: ChannelPack): ApprovableCategoryId[] {
  return [...new Set(pack.channels.map((c) => c.category))];
}

/** How many of the pack's channels are on the approved list (from the pack or added by hand). */
export function packProgress(settings: Settings, pack: ChannelPack): { approved: number; total: number } {
  const approved = pack.channels.filter((c) => settings.channels.approved.some((a) => channelMatches(a, c))).length;
  return { approved, total: pack.channels.length };
}

export interface AddPackResult {
  settings: Settings;
  /** Channels newly approved. */
  added: number;
  /** Already approved (their category is left as the parent set it). */
  alreadyApproved: number;
  /** On the blocked list: a pack never unblocks a channel. */
  skippedBlocked: number;
  /** Not added because the approved list is full. */
  skippedFull: number;
  /** Categories this added that were off. */
  turnedOn: ApprovableCategoryId[];
}

/**
 * Approves a pack's channels and turns on the categories they belong to, since an approved
 * channel only helps a video into a category that is on. Channels the parent blocked stay
 * blocked, and existing approvals keep their category.
 */
export function addPack(settings: Settings, pack: ChannelPack, now = Date.now()): AddPackResult {
  const approved = [...settings.channels.approved];
  let added = 0;
  let alreadyApproved = 0;
  let skippedBlocked = 0;
  let skippedFull = 0;
  for (const c of pack.channels) {
    if (settings.channels.blocked.some((b) => channelMatches(b, c))) {
      skippedBlocked++;
      continue;
    }
    if (approved.some((a) => channelMatches(a, c))) {
      alreadyApproved++;
      continue;
    }
    if (approved.length >= LIMITS.channelsPerList) {
      skippedFull++;
      continue;
    }
    const entry: ApprovedChannel = {
      key: channelKey(c),
      name: c.name,
      handle: c.handle,
      id: c.id,
      category: c.category,
      addedAt: now,
      pack: pack.id,
    };
    approved.push(entry);
    added++;
  }
  const turnedOn = packCategories(pack).filter((id) => !settings.categories[id]);
  const categories = { ...settings.categories };
  for (const id of turnedOn) categories[id] = true;
  return {
    settings: { ...settings, categories, channels: { ...settings.channels, approved } },
    added,
    alreadyApproved,
    skippedBlocked,
    skippedFull,
    turnedOn,
  };
}

/** Removes the channels this pack added. Channels approved by hand and categories stay as they are. */
export function removePack(settings: Settings, pack: ChannelPack): Settings {
  return {
    ...settings,
    channels: { ...settings.channels, approved: settings.channels.approved.filter((a) => a.pack !== pack.id) },
  };
}
