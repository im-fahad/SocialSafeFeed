/**
 * Built-in safety lexicon.
 *
 * HARD_BLOCK_TERMS always block, before any allow rule, channel approval or category match,
 * and cannot be disabled by the user. They are deliberately precise phrases to limit
 * false positives (e.g. "strip club", not "strip").
 *
 * RISK_TERMS add weighted risk per dimension. A video is blocked when the combined risk
 * for a dimension reaches the threshold of the active strictness profile.
 *
 * Matching also runs against de-obfuscated variants of the text (leetspeak such as "s3xy",
 * spaced letters such as "s e x y", stylised Unicode letters).
 */
import type { RiskDimension } from '../shared/types';
import type { Weighted } from './categories';

export const HARD_BLOCK_TERMS: readonly (readonly [term: string, dimension: RiskDimension])[] = [
  ['porn', 'adult'], ['porno', 'adult'], ['pornography', 'adult'], ['pornhub', 'adult'], ['xvideos', 'adult'],
  ['xxx', 'adult'], ['nsfw', 'adult'], ['18+', 'adult'], ['18 plus only', 'adult'], ['adults only', 'adult'],
  ['adult only', 'adult'], ['adult content', 'adult'], ['onlyfans', 'adult'], ['only fans', 'adult'],
  ['fansly', 'adult'], ['nudes', 'adult'], ['nudity', 'adult'], ['naked', 'adult'], ['topless', 'adult'],
  ['hentai', 'adult'], ['rule 34', 'adult'], ['camgirl', 'adult'], ['cam girl', 'adult'], ['milf', 'adult'],
  ['playboy', 'adult'], ['brazzers', 'adult'], ['uncensored version', 'adult'], ['adult movie', 'adult'],
  ['adult movies', 'adult'], ['adult film', 'adult'], ['blue film', 'adult'], ['ecchi', 'adult'],
  ['sex', 'sexual'], ['sexual', 'sexual'], ['sexting', 'sexual'], ['erotic', 'sexual'], ['erotica', 'sexual'],
  ['orgasm', 'sexual'], ['foreplay', 'sexual'], ['fetish', 'sexual'], ['bdsm', 'sexual'], ['kamasutra', 'sexual'],
  ['strip club', 'sexual'], ['stripper', 'sexual'], ['striptease', 'sexual'], ['escort service', 'sexual'],
  ['lap dance', 'sexual'], ['hookup', 'sexual'], ['one night stand', 'sexual'],
  ['sexy', 'suggestive'], ['lingerie', 'suggestive'], ['twerk', 'suggestive'], ['twerking', 'suggestive'],
  ['thirst trap', 'suggestive'], ['braless', 'suggestive'], ['see through', 'suggestive'], ['boobs', 'suggestive'],
  ['wardrobe malfunction', 'suggestive'], ['pole dance', 'suggestive'], ['pole dancing', 'suggestive'],
  ['🔞', 'adult'], ['🍆', 'sexual'], ['🍑', 'suggestive'],
];

export const RISK_TERMS: Readonly<Record<RiskDimension, readonly Weighted[]>> = {
  adult: [
    ['nude', 0.85], ['explicit', 0.55], ['uncensored', 0.6], ['mature content', 0.7], ['adult', 0.3],
    ['18 plus', 0.75], ['r rated', 0.6], ['not for kids', 0.6], ['viewer discretion', 0.5],
    // Adult-oriented animation, so approving Cartoons or Animation does not let it through.
    ['adult cartoon', 0.85], ['adult cartoons', 0.85], ['adult animation', 0.85], ['adult swim', 0.6],
    ['south park', 0.6], ['family guy', 0.6], ['rick and morty', 0.6],
  ],
  sexual: [
    ['sensual', 0.75], ['seductive', 0.8], ['seduce', 0.8], ['seduction', 0.8], ['kinky', 0.9], ['steamy', 0.8],
    ['make out', 0.85], ['making out', 0.85], ['bed scene', 0.9], ['wedding night', 0.6], ['condom', 0.8],
    ['animal mating', 0.85], ['animals mating', 0.85],
    ['intimate', 0.45], ['romantic scene', 0.6], ['kissing scene', 0.8], ['💦', 0.5], ['👅', 0.6],
  ],
  suggestive: [
    ['hot girl', 0.85], ['hot girls', 0.85], ['hottest', 0.45], ['bikini', 0.85], ['swimsuit', 0.65],
    ['swimwear', 0.65], ['underwear', 0.65], ['bra', 0.5], ['thong', 0.85], ['booty', 0.75], ['butt', 0.5],
    ['cleavage', 0.85], ['busty', 0.9], ['curvy', 0.6], ['provocative', 0.6], ['try on haul', 0.65],
    ['yoga pants', 0.6], ['leggings', 0.4], ['flirty', 0.6], ['baddie', 0.6], ['gone wild', 0.8],
    ['body reveal', 0.7], ['hot', 0.15], ['bold scene', 0.8], ['item song', 0.75], ['item number', 0.75],
    ['hot scene', 0.9], ['hot scenes', 0.9], ['hot web series', 0.95], ['bold web series', 0.95], ['waifu', 0.65],
    ['fan service', 0.85], ['fanservice', 0.85], ['gym girl', 0.75], ['gym girls', 0.75],
    ['👙', 0.7], ['🥵', 0.55], ['💋', 0.4],
  ],
  dance: [
    ['dance', 0.75], ['dances', 0.75], ['dancing', 0.75], ['dancer', 0.7], ['dancers', 0.7],
    ['choreography', 0.85], ['dance challenge', 0.95], ['dance cover', 0.95], ['tiktok dance', 0.95],
    ['dance practice', 0.95], ['belly dance', 0.95], ['belly dancing', 0.95], ['shuffle dance', 0.9],
    ['zumba', 0.6], ['bachata', 0.7], ['salsa dance', 0.9], ['breakdance', 0.85], ['ballet', 0.6],
    ['mujra', 0.95], ['twerk', 0.95],
  ],
  music: [
    ['official music video', 0.95], ['music video', 0.9], ['official video', 0.55], ['official audio', 0.9],
    ['lyric video', 0.9], ['lyrics', 0.7], ['song', 0.55], ['songs', 0.5], ['album', 0.6], ['remix', 0.85],
    ['ft', 0.45], ['feat', 0.5], ['concert', 0.6], ['live performance', 0.6], ['acoustic', 0.5], ['dj', 0.7],
    ['edm', 0.8], ['rap', 0.65], ['kpop', 0.7], ['k pop', 0.7], ['bass boosted', 0.9], ['slowed reverb', 0.9],
    ['nightcore', 0.9], ['lofi', 0.65], ['karaoke', 0.8], ['mv', 0.65], ['singing', 0.5], ['instrumental', 0.5],
    ['piano', 0.35], ['guitar', 0.35], ['beats', 0.4], ['🎵', 0.4], ['🎶', 0.4],
  ],
};

/**
 * Contexts where music is expected and generally acceptable: nursery rhymes for young
 * children and vocal-only Islamic nasheeds. Music risk is reduced (not removed) when these
 * appear. Suggestive/adult risk is never reduced.
 */
export const MUSIC_DAMPENING_CONTEXT: readonly string[] = [
  'nursery rhymes', 'nursery rhyme', 'kids songs', 'kids song', 'childrens songs', 'for kids', 'for toddlers',
  'abc song', 'phonics', 'lullaby', 'lullabies', 'learn colors', 'learn numbers',
  'nasheed', 'nasheeds', 'naat', 'hamd', 'vocals only', 'no music', 'نشيد', 'نعت', 'নাশিদ', 'গজল',
];

export const MUSIC_DAMPENING_FACTOR = 0.35;
