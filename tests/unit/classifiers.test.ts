import { describe, expect, it } from 'vitest';
import { CategoryClassifier } from '../../src/classifier/category-classifier';
import { prepareVideo } from '../../src/classifier/classifier.interface';
import { KeywordClassifier } from '../../src/classifier/keyword-classifier';
import { RiskClassifier } from '../../src/classifier/risk-classifier';
import { channelKey } from '../../src/rules/channel-identity';
import type { ApprovedChannel, KeywordRules } from '../../src/shared/types';
import { makeMeta, makeSettings } from '../helpers';

const rules = (patch: Partial<KeywordRules> = {}): KeywordRules => ({ ...makeSettings().keywords, ...patch });

describe('KeywordClassifier', () => {
  it('blocks built-in safety terms, including obfuscated ones', () => {
    const k = new KeywordClassifier(rules());
    expect(k.classify(prepareVideo(makeMeta({ title: 'Funny NSFW compilation' }))).hardBlock).toMatchObject({ source: 'builtin', term: 'nsfw' });
    expect(k.classify(prepareVideo(makeMeta({ title: 'S3XY beach video' }))).hardBlock?.term).toBe('sexy');
    expect(k.classify(prepareVideo(makeMeta({ title: 's e x y moves' }))).hardBlock?.term).toBe('sexy');
    expect(k.classify(prepareVideo(makeMeta({ title: 'Rated 18+ only' }))).hardBlock?.term).toBe('18+');
  });

  it('checks the description and channel name too', () => {
    const k = new KeywordClassifier(rules());
    expect(k.classify(prepareVideo(makeMeta({ title: 'Video', description: 'link to my onlyfans' }))).hardBlock).not.toBeNull();
    expect(k.classify(prepareVideo(makeMeta({ title: 'Video', channel: { name: 'Hentai Zone', handle: null, id: null } }))).hardBlock).not.toBeNull();
  });

  it('applies user blocked keywords and phrases as whole words', () => {
    const k = new KeywordClassifier(rules({ blocked: ['prank'], blockedPhrases: ['gone wrong'] }));
    expect(k.classify(prepareVideo(makeMeta({ title: 'Epic PRANK on dad' }))).hardBlock).toMatchObject({ source: 'user', term: 'prank' });
    expect(k.classify(prepareVideo(makeMeta({ title: 'Experiment gone wrong' }))).hardBlock?.term).toBe('gone wrong');
    expect(k.classify(prepareVideo(makeMeta({ title: 'Pranksters history documentary' }))).hardBlock).toBeNull();
  });

  it('blocked terms override allowed keywords', () => {
    const k = new KeywordClassifier(rules({ allowed: ['robotics'], blocked: ['prank'] }));
    const out = k.classify(prepareVideo(makeMeta({ title: 'Robotics prank' })));
    expect(out.hardBlock).not.toBeNull();
    expect(out.allowedKeyword).toBeNull();
    expect(k.classify(prepareVideo(makeMeta({ title: 'Robotics sexy edition' }))).allowedKeyword).toBeNull();
  });

  it('reports allowed keywords from title or description but not from the channel name', () => {
    const k = new KeywordClassifier(rules({ allowed: ['robotics'] }));
    expect(k.classify(prepareVideo(makeMeta({ title: 'Robotics club week 3' }))).allowedKeyword).toBe('robotics');
    expect(k.classify(prepareVideo(makeMeta({ title: 'Week 3', channel: { name: 'Robotics fan', handle: null, id: null } }))).allowedKeyword).toBeNull();
  });
});

describe('RiskClassifier', () => {
  const risk = new RiskClassifier();
  const score = (title: string, description = ''): ReturnType<RiskClassifier['classify']> => risk.classify(prepareVideo(makeMeta({ title, description })));

  it('scores dance content', () => {
    expect(score('Viral TikTok dance challenge').risk.dance).toBeGreaterThanOrEqual(0.9);
  });

  it('scores music videos and dampens music for nursery rhymes and nasheeds', () => {
    expect(score('Artist - Song (Official Music Video)').risk.music).toBeGreaterThanOrEqual(0.9);
    const kids = score('Wheels on the Bus song | Nursery Rhymes for kids');
    expect(kids.musicDampened).toBe(true);
    expect(kids.risk.music).toBeLessThan(0.4);
  });

  it('scores suggestive content from several weak signals', () => {
    expect(score('Bikini try on haul').risk.suggestive).toBeGreaterThan(0.8);
  });

  it('weights a description match below a title match', () => {
    expect(score('Holiday', 'bikini').risk.suggestive).toBeLessThan(score('bikini').risk.suggestive);
  });

  it('gives ordinary educational titles no risk', () => {
    expect(Object.values(score('Photosynthesis explained for students').risk).every((v) => v === 0)).toBe(true);
  });
});

describe('CategoryClassifier', () => {
  const classify = (title: string, extra: Partial<Parameters<typeof makeMeta>[0]> = {}, approved: ApprovedChannel[] = [], custom: Partial<KeywordRules['category']> = {}) =>
    new CategoryClassifier(rules({ category: { ...makeSettings().keywords.category, ...custom } }), approved).classify(
      prepareVideo(makeMeta({ title, ...extra })),
    );

  it('detects each approvable category from context', () => {
    expect(classify('ABC song - learn colors for toddlers').scores.kids).toBeGreaterThan(0.9);
    expect(classify('Surah Al-Mulk beautiful Quran recitation').scores.islamic).toBeGreaterThan(0.9);
    expect(classify('Breaking news: election results live updates').scores.news).toBeGreaterThan(0.9);
    expect(classify('Kyoto travel guide: places to visit').scores.travel).toBeGreaterThan(0.9);
    expect(classify('TypeScript programming tutorial for web development').scores.technology).toBeGreaterThan(0.9);
    expect(classify('Calculus full course - lecture 1').scores.education).toBeGreaterThan(0.9);
    expect(classify('How a black hole bends light - astrophysics').scores.science).toBeGreaterThan(0.9);
    expect(classify('Full documentary: the deep ocean').scores.documentaries).toBeGreaterThan(0.9);
    expect(classify('Premier League highlights: Arsenal vs Chelsea').scores.sports).toBeGreaterThan(0.9);
  });

  it('uses exclusions so names do not count as the category', () => {
    expect(classify('Islamic State attack: what we know').scores.islamic).toBe(0);
    expect(classify('Best science fiction movies').scores.science).toBe(0);
    expect(classify('Rocket League ranked gameplay').scores.science).toBe(0);
  });

  it('scores entertainment-type categories', () => {
    expect(classify('Minecraft lets play episode 4').scores.gaming).toBeGreaterThan(0.8);
    expect(classify('Funny prank on my brother').scores.entertainment).toBeGreaterThan(0.6);
    expect(classify('How to flirt on a first date').scores.romance).toBeGreaterThan(0.8);
  });

  const top = (out: ReturnType<typeof classify>): string =>
    Object.entries(out.scores).reduce((a, b) => (b[1] > a[1] ? b : a))[0];

  it.each([
    ['Spider-Man: Beyond the Spider-Verse | Official Trailer', 'movies'],
    ['Inception ending explained', 'movies'],
    ['Coke Studio Bangla | Season 3 | Official Music Video', 'music'],
    ['Patar Bashori | Coke Studio Bangla | Season 4', 'music'],
    ['Learn guitar: easy guitar lesson for beginners', 'music'],
    ['Tom and Jerry | Classic Cartoon Compilation', 'cartoons'],
    ['Gopal Bhar | Bangla cartoon full episode', 'cartoons'],
    ['ঠাকুরমার ঝুলি | বাংলা কার্টুন', 'cartoons'],
    ['How Pixar makes a 3D animation shot', 'animation'],
    ['Stop motion animated short film', 'animation'],
    ['JavaScript tutorial for beginners', 'programming'],
    ['LeetCode 75: two pointers in Python', 'programming'],
    ['React JS crash course 2026', 'programming'],
    ['The fall of the Ottoman Empire explained', 'history'],
    ['Ancient Egypt: history of the pharaohs', 'history'],
    ['20 minute full body home workout, no equipment', 'fitness'],
    ['Yoga for beginners: morning stretching routine', 'fitness'],
    ['Doctor explains: symptoms of diabetes', 'health'],
    ['Mental health: how to manage anxiety', 'health'],
    ['Easy chicken biryani recipe', 'cooking'],
    ['Chocolate cake recipe: baking at home', 'cooking'],
    ['Wild animals of the African safari', 'nature'],
    ['How to draw a cat step by step: drawing tutorial', 'crafts'],
    ['Origami crane: easy paper craft', 'crafts'],
    ['Balcony vegetable garden tour', 'home'],
    ['2026 Toyota Camry car review and test drive', 'cars'],
    ['How index funds work: personal finance basics', 'finance'],
    ['Stand up comedy special: best jokes', 'comedy'],
    ['Daily vlog: 24 hour challenge with my friends', 'entertainment'],
    ['Hijab tutorial: modest fashion outfits', 'fashion'],
  ])('puts "%s" in %s', (title, expected) => {
    expect(top(classify(title))).toBe(expected);
  });

  it('uses exclusions for the new categories', () => {
    expect(classify('Use promo code SAVE10 at checkout').scores.programming).toBe(0);
    expect(classify('Messi made history tonight').scores.history).toBe(0);
    expect(classify('Political cartoons of the week').scores.cartoons).toBe(0);
    expect(classify('Best martial arts moves').scores.crafts).toBe(0);
  });

  it('lets a well-known channel seed every category it fits', () => {
    const out = classify('New video', { channel: { name: 'BBC Earth', handle: null, id: null } });
    expect(out.scores.documentaries).toBeGreaterThan(0.7);
    expect(out.scores.nature).toBeGreaterThan(0.7);
  });

  it('adds a category signal for an approved channel but nothing else', () => {
    const ref = { name: 'My Tutor', handle: '@mytutor', id: null };
    const approved: ApprovedChannel[] = [{ ...ref, key: channelKey(ref), category: 'education', addedAt: 1 }];
    const out = classify('Episode 12', { channel: ref }, approved);
    expect(out.approvedChannel?.category).toBe('education');
    expect(out.scores.education).toBeGreaterThan(0.9);
  });

  it('does not match an approved channel by display name when the handles differ', () => {
    const real = { name: 'My Tutor', handle: '@mytutor', id: null };
    const approved: ApprovedChannel[] = [{ ...real, key: channelKey(real), category: 'education', addedAt: 1 }];
    const out = classify('Episode 12', { channel: { name: 'My Tutor', handle: '@impostor', id: null } }, approved);
    expect(out.approvedChannel).toBeNull();
  });

  it('recognises well-known channels as a seed signal', () => {
    expect(classify('New video', { channel: { name: 'Khan Academy', handle: null, id: null } }).seedCategory).toBe('education');
  });

  it('uses custom category keywords', () => {
    expect(classify('Weekly robotics club meetup', {}, [], { technology: ['robotics club'] }).scores.technology).toBeGreaterThan(0.8);
  });
});
