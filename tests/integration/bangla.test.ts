/**
 * Bengali and Banglish titles: the same allowlist and safety rules as English ones.
 */
import { describe, expect, it } from 'vitest';
import { ClassificationEngine } from '../../src/classifier/classification-engine';
import { ALL_CATEGORY_IDS } from '../../src/rules/categories';
import { BANGLA_TERMS } from '../../src/rules/bangla';
import { PhraseMatcher } from '../../src/shared/utils/matcher';
import { bengaliStems, normalizeAndTokenize } from '../../src/shared/utils/text';
import type { Settings } from '../../src/shared/types';
import { FakeThumbnail, makeMeta, makeSettings } from '../helpers';

function engine(settings: Settings = makeSettings((s) => {
  s.categories.cooking = true;
  s.categories.cartoons = true;
})): ClassificationEngine {
  return new ClassificationEngine(settings, { thumbnail: new FakeThumbnail(), ai: null, now: () => 1_000 });
}

async function classify(title: string, channel = 'Some Channel', e = engine()) {
  return (await e.classify(makeMeta({ title, channel: { name: channel, handle: null, id: null } }))).result;
}

describe('Bengali word lists', () => {
  it('only uses known category ids', () => {
    for (const id of Object.keys(BANGLA_TERMS)) expect(ALL_CATEGORY_IDS).toContain(id);
  });

  it.each([
    ['শিশুদের জন্য বাংলা ছড়া | আতা গাছে তোতা পাখি', 'kids'],
    ['বাংলা বর্ণমালা শিখি - স্বরবর্ণ', 'kids'],
    ['Bangla Chora Gaan for kids', 'kids'],
    ['সূরা ইয়াসিন - হৃদয় ছোঁয়া কুরআন তেলাওয়াত', 'islamic'],
    ['নামাজের নিয়ম - সহিহ পদ্ধতিতে নামাজ শিক্ষা', 'islamic'],
    ['New Bangla Waz Mahfil 2026', 'islamic'],
    ['এসএসসি গণিত অধ্যায় ৩ - বীজগণিত', 'education'],
    ['মহাকাশ কত বড়? মহাবিশ্বের রহস্য', 'science'],
    ['আজকের খবর | সর্বশেষ সংবাদ', 'news'],
    ['সুন্দরবনের বন্যপ্রাণী - প্রামাণ্যচিত্র', 'documentaries'],
    ['গরুর মাংস ভুনা রান্নার রেসিপি', 'cooking'],
    ['মীনা কার্টুন নতুন পর্ব', 'cartoons'],
  ])('allows "%s" as %s', async (title, category) => {
    const r = await classify(title);
    expect(r.decision).toBe('ALLOWED');
    expect(r.category).toBe(category);
  });

  it('recognises a well-known Bangladeshi channel by name', async () => {
    const r = await classify('প্রধান উপদেষ্টার বক্তব্য', 'Somoy TV');
    expect(r.decision).toBe('ALLOWED');
    expect(r.category).toBe('news');
  });

  it.each([
    'বাংলা নতুন গান ২০২৬ | অফিসিয়াল মিউজিক ভিডিও',
    'বিয়ে বাড়িতে মেয়েদের নাচ',
    'Bangla new dj gaan',
    'হট ভাবির ভিডিও',
    'ভাবিদের নাচ',
    'নায়িকার হট দৃশ্য',
    'চটি গল্প পর্ব ২',
    'নতুন রোমান্টিক নাটক | প্রেমের গল্প',
  ])('hides "%s"', async (title) => {
    expect((await classify(title)).decision).not.toBe('ALLOWED');
  });

  it('safety terms win over category words', async () => {
    const r = await classify('শিশুদের জন্য ছড়া - নাচের ভিডিও');
    expect(r.decision).toBe('BLOCKED');
  });

  it('keeps children\'s rhymes, where music is expected, separate from songs', async () => {
    expect((await classify('শিশুদের ছড়া গান - আয় আয় চাঁদ মামা')).decision).toBe('ALLOWED');
  });

  it('does not treat a slipper (চটি) as an erotic story', async () => {
    const r = await classify('চটি জুতা তৈরি - হাতের কাজ', 'Some Channel', engine(makeSettings((s) => (s.categories.crafts = true))));
    expect(r.decision).toBe('ALLOWED');
  });
});

describe('Bengali word endings', () => {
  // bengaliStems takes normalised tokens (NFKD splits ো and য়).
  const word = (w: string): string => normalizeAndTokenize(w)[0] ?? '';
  const stems = (w: string): string[] => bengaliStems(word(w));

  it('strips one case, plural or definite ending', () => {
    expect(stems('নামাজের')).toContain(word('নামাজ'));
    expect(stems('শিশুদের')).toContain(word('শিশু'));
    expect(stems('কার্টুনগুলো')).toContain(word('কার্টুন'));
    expect(stems('মেয়ের')).toContain(word('মেয়ে'));
    expect(stems('ঘর')).toEqual([]);
    expect(stems('videos')).toEqual([]);
  });

  it('lets only the last word of a term carry an ending', () => {
    const m = new PhraseMatcher([{ phrase: 'হট ভাবি', data: 1 }, { phrase: 'নামাজ', data: 2 }]);
    const hits = (text: string): number[] => m.match(normalizeAndTokenize(text)).map((x) => x.data);
    expect(hits('হট ভাবির ভিডিও')).toEqual([1]);
    expect(hits('হটের ভাবি')).toEqual([]);
    expect(hits('নামাজের সময়')).toEqual([2]);
  });

  it('classifies inflected titles', async () => {
    expect((await classify('নামাজের গুরুত্ব ও ফজিলত')).category).toBe('islamic');
    expect((await classify('ডোরেমনের নতুন পর্ব')).category).toBe('cartoons');
  });
});

describe('Bengali text normalisation', () => {
  it('reads a word with a zero-width joiner as one word', () => {
    expect(normalizeAndTokenize('র\u200D্যাব প্র\u200D্যাংক')).toEqual(['র্যাব', 'প্র্যাংক']);
  });

  it('removes zero-width characters used to break up words', async () => {
    expect((await classify('s\u200Be\u200Bx\u200By science')).decision).toBe('BLOCKED');
    expect((await classify('সেক্\u200Cস বিজ্ঞান')).decision).toBe('BLOCKED');
  });

  it('reads Bengali digits as digits', async () => {
    expect(normalizeAndTokenize('১৮+ ১০ মিনিট')).toEqual(['18plus', '10', 'মিনিট']);
    expect((await classify('১৮+ বিজ্ঞান')).decision).toBe('BLOCKED');
  });

  it('matches both encodings of য় and ড়', () => {
    const composed = 'বড়\u09DF';
    expect(normalizeAndTokenize(composed)).toEqual(normalizeAndTokenize('বড\u09BCয\u09BC'));
  });
});
