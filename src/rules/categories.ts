/**
 * Category taxonomy.
 *
 * - Approvable categories can be enabled by the user. To add one, define it below and
 *   append it to APPROVABLE_CATEGORIES. A category new to an existing install starts
 *   disabled for that user; `defaultEnabled` only applies to fresh installs.
 * - Restricted categories are never approvable. They exist so the engine can recognise
 *   "this is clearly romance / dating content" and compete against weak approvable
 *   matches instead of guessing.
 * - Categories are shown in sections (CATEGORY_GROUPS) in the dashboard and popup.
 * - `related` marks categories that naturally overlap (Programming and Technology,
 *   Cartoons and Kids). A disabled category never competes with, or blocks, an enabled
 *   category it is related to; the enabled category still has to match on its own.
 *
 * Term weights are 0..1. Roughly: 0.9 = decisive on its own, 0.6 = strong hint,
 * 0.3 = weak hint that needs corroboration. Matching is token-based (whole words and
 * phrases), case- and accent-insensitive.
 */

import { BANGLA_TERMS, type LocalTerms } from './bangla';

export type Weighted = readonly [term: string, weight: number];

export interface CategoryDefinition<Id extends string = string> {
  id: Id;
  label: string;
  description: string;
  terms: readonly Weighted[];
  /** Well-known channel names or @handles that strongly indicate the category. Never bypasses safety checks. */
  channels: readonly string[];
  /** Phrases whose tokens must not count towards this category (e.g. "islamic state" is news, not religious content). */
  exclude: readonly string[];
}

export const CATEGORY_GROUPS = [
  { id: 'kids', label: 'Kids & family', description: 'Content made for children, cartoons and animation.' },
  { id: 'learning', label: 'Learning', description: 'Lessons, science, technology, coding, history and money.' },
  { id: 'faith', label: 'Faith', description: 'Religious learning and reminders.' },
  { id: 'news', label: 'News & documentaries', description: 'Current affairs and documentary films.' },
  { id: 'sports', label: 'Sports & health', description: 'Matches, workouts and health information.' },
  { id: 'lifestyle', label: 'Lifestyle & hobbies', description: 'Travel, food, nature, crafts, home, vehicles and style.' },
  {
    id: 'entertainment',
    label: 'Entertainment',
    description: 'Movies, music, comedy, games and vlogs. Safety checks still hide adult, suggestive and dance content.',
  },
] as const;

export type CategoryGroupId = (typeof CATEGORY_GROUPS)[number]['id'];

export interface ApprovableDefinition<Id extends string = string> extends CategoryDefinition<Id> {
  group: CategoryGroupId;
  /** Enabled on a fresh install. */
  defaultEnabled: boolean;
  /** Ids of approvable categories that overlap with this one (the relation is symmetric). */
  related: readonly string[];
}

// ---------------------------------------------------------------- kids & family

const KIDS: ApprovableDefinition<'kids'> = {
  id: 'kids',
  label: 'Kids',
  description: 'Nursery rhymes, learning for young children, kids stories and cartoons for children.',
  group: 'kids',
  defaultEnabled: true,
  related: [],
  terms: [
    ['nursery rhymes', 0.92], ['nursery rhyme', 0.92], ['for kids', 0.85], ['for children', 0.85],
    ['for toddlers', 0.9], ['for preschoolers', 0.9], ['toddler', 0.6], ['toddlers', 0.65], ['preschool', 0.8],
    ['kindergarten', 0.75], ['kids songs', 0.9], ['kids song', 0.9], ['childrens songs', 0.9],
    ['abc song', 0.9], ['phonics', 0.85], ['learn colors', 0.85], ['learn colours', 0.85],
    ['learn numbers', 0.85], ['learn shapes', 0.85], ['bedtime story', 0.85], ['bedtime stories', 0.85],
    ['story time', 0.55], ['kids story', 0.85], ['kids stories', 0.85], ['childrens story', 0.85],
    ['cartoon for kids', 0.92], ['kids cartoon', 0.85], ['lullaby', 0.8], ['lullabies', 0.8],
    ['kids learning', 0.85], ['learning videos for kids', 0.92], ['educational videos for kids', 0.92],
    ['peppa pig', 0.9], ['bluey', 0.85], ['sesame street', 0.9], ['cocomelon', 0.9], ['pinkfong', 0.9],
    ['numberblocks', 0.9], ['alphablocks', 0.9], ['blippi', 0.85], ['super simple songs', 0.92],
    ['paw patrol', 0.88], ['masha and the bear', 0.9], ['ms rachel', 0.9],
    ['kids', 0.4], ['children', 0.35], ['baby', 0.3], ['cartoon', 0.4], ['cartoons', 0.4],
    ['fairy tale', 0.6], ['fairy tales', 0.6], ['puppet', 0.45], ['coloring', 0.4], ['colouring', 0.4],
    ['crafts for kids', 0.9], ['alphabet', 0.5], ['counting', 0.35], ['toys', 0.3],
  ],
  channels: [
    'cocomelon - nursery rhymes', 'cocomelon', 'super simple songs - kids songs', 'super simple songs',
    'pinkfong baby shark - kids songs & stories', 'pinkfong', 'peppa pig - official channel', 'bluey - official channel',
    'sesame street', 'numberblocks', 'alphablocks', 'blippi', 'ms rachel - toddler learning videos',
    'little baby bum - nursery rhymes & kids songs', 'scishow kids', 'pbs kids', 'national geographic kids',
    'storyline online', 'jack hartmann kids music channel', 'kids learning tube', 'omar & hana', 'zaky',
  ],
  exclude: ['kids react', 'not for kids', 'kids prank', 'baby daddy', 'baby mama', 'sugar baby', 'kid gamer'],
};

const CARTOONS: ApprovableDefinition<'cartoons'> = {
  id: 'cartoons',
  label: 'Cartoons',
  description: 'Cartoon shows such as Tom and Jerry, Looney Tunes, Doraemon, Oggy and Gopal Bhar.',
  group: 'kids',
  defaultEnabled: false,
  related: ['kids', 'animation'],
  terms: [
    ['cartoon', 0.75], ['cartoons', 0.75], ['cartoon episode', 0.92], ['classic cartoon', 0.92],
    ['classic cartoons', 0.92], ['cartoon network', 0.85], ['tom and jerry', 0.95], ['tom jerry', 0.9],
    ['looney tunes', 0.95], ['bugs bunny', 0.92], ['mickey mouse', 0.92], ['donald duck', 0.9],
    ['scooby doo', 0.92], ['spongebob', 0.92], ['oggy and the cockroaches', 0.95], ['oggy', 0.8],
    ['doraemon', 0.92], ['shinchan', 0.92], ['shin chan', 0.92], ['motu patlu', 0.92], ['chhota bheem', 0.92],
    ['chota bheem', 0.92], ['gopal bhar', 0.92], ['meena cartoon', 0.95], ['thakurmar jhuli', 0.92],
    ['mr bean animated', 0.95], ['mr bean cartoon', 0.95], ['pink panther', 0.85], ['popeye', 0.9],
    ['ben 10', 0.9], ['smurfs', 0.85], ['nickelodeon', 0.75], ['disney channel', 0.7], ['animated series', 0.6],
    // Bengali, Hindi, Urdu, Arabic
    ['কার্টুন', 0.85], ['ঠাকুরমার ঝুলি', 0.92], ['গোপাল ভাঁড়', 0.92], ['মীনা', 0.55], ['कार्टून', 0.85],
    ['کارٹون', 0.85], ['كرتون', 0.85], ['رسوم متحركة', 0.9],
  ],
  channels: [
    'cartoon network', 'cartoon network india', 'cartoon network uk', 'boomerang official', 'wb kids',
    'tom and jerry', 'looney tunes', 'oggy and the cockroaches', 'oggy and the cockroaches - official',
    'doraemon', 'mr bean cartoon world', 'spongebob squarepants official', 'nickelodeon', 'ssoftoons',
  ],
  exclude: ['political cartoon', 'political cartoons', 'adult cartoon', 'adult cartoons'],
};

const ANIMATION: ApprovableDefinition<'animation'> = {
  id: 'animation',
  label: 'Animation',
  description: 'Animated films and shorts, anime, stop-motion and how animation is made.',
  group: 'kids',
  defaultEnabled: false,
  related: ['kids', 'cartoons', 'movies'],
  terms: [
    ['animation', 0.85], ['animations', 0.8], ['animated', 0.7], ['animated short', 0.95],
    ['animated short film', 0.97], ['animated movie', 0.95], ['animated film', 0.95], ['animated series', 0.85],
    ['3d animation', 0.92], ['2d animation', 0.92], ['stop motion', 0.9], ['claymation', 0.92],
    ['motion graphics', 0.75], ['animator', 0.8], ['animators', 0.8], ['animatic', 0.85], ['pixar', 0.85],
    ['dreamworks', 0.85], ['studio ghibli', 0.92], ['ghibli', 0.85], ['disney animation', 0.92],
    ['blender animation', 0.92], ['anime', 0.65], ['anime episode', 0.85], ['how to animate', 0.92],
    ['animation process', 0.92], ['cgi', 0.5], ['vfx', 0.6], ['frame by frame', 0.6], ['short film', 0.45],
    ['অ্যানিমেশন', 0.85], ['এনিমেশন', 0.85], ['एनिमेशन', 0.85],
  ],
  channels: [
    'pixar', 'dreamworks animation', 'walt disney animation studios', 'cgmeetup', 'the animation workshop',
    'gobelins', 'alan becker', 'cartoon brew', 'blender', 'studio ghibli', 'crunchyroll',
  ],
  exclude: ['adult animation'],
};

// ---------------------------------------------------------------- learning

const EDUCATION: ApprovableDefinition<'education'> = {
  id: 'education',
  label: 'Education',
  description: 'Lessons, lectures, courses, tutorials and explainers.',
  group: 'learning',
  defaultEnabled: true,
  related: [],
  terms: [
    ['lesson', 0.7], ['lessons', 0.7], ['lecture', 0.85], ['lectures', 0.85], ['full course', 0.92],
    ['course', 0.6], ['crash course', 0.85], ['tutorial', 0.45], ['how to', 0.3], ['explained', 0.6],
    ['learn', 0.45], ['learning', 0.45], ['study', 0.45], ['class', 0.35], ['classroom', 0.6],
    ['university', 0.55], ['exam', 0.65], ['exam preparation', 0.9], ['math', 0.75], ['maths', 0.75],
    ['mathematics', 0.85], ['algebra', 0.85], ['calculus', 0.9], ['geometry', 0.8], ['grammar', 0.75],
    ['english lesson', 0.92], ['vocabulary', 0.7], ['history', 0.45], ['geography', 0.75], ['economics', 0.7],
    ['philosophy', 0.65], ['literature', 0.6], ['masterclass', 0.6], ['for beginners', 0.55],
    ['step by step', 0.4], ['introduction to', 0.6], ['fundamentals', 0.6], ['basics', 0.4],
    ['homework', 0.6], ['ielts', 0.9], ['toefl', 0.9], ['sat prep', 0.9], ['gcse', 0.9], ['a level', 0.6],
    ['ted ed', 0.85], ['ted talk', 0.6], ['study tips', 0.75], ['language learning', 0.9],
  ],
  channels: [
    'khan academy', 'crashcourse', 'ted-ed', 'ted', '3blue1brown', 'numberphile', 'professor dave explains',
    'the organic chemistry tutor', 'mit opencourseware', 'stanford', 'harvard university', 'oxford mathematics',
    'cgp grey', 'wendover productions', 'real engineering', 'practical engineering', 'big think', 'tedx talks',
    'amoeba sisters', 'bozeman science', 'easy english', 'bbc learning english', 'kurzgesagt – in a nutshell',
  ],
  exclude: ['how to twerk', 'how to flirt', 'school prank', 'school drama'],
};

const SCIENCE: ApprovableDefinition<'science'> = {
  id: 'science',
  label: 'Science',
  description: 'Physics, chemistry, biology, space, nature and research.',
  group: 'learning',
  defaultEnabled: true,
  related: [],
  terms: [
    ['science', 0.8], ['scientific', 0.75], ['physics', 0.9], ['chemistry', 0.9], ['biology', 0.9],
    ['astronomy', 0.92], ['astrophysics', 0.95], ['space', 0.45], ['nasa', 0.85], ['spacex', 0.7],
    ['rocket launch', 0.8], ['telescope', 0.8], ['james webb', 0.9], ['hubble', 0.85], ['planet', 0.6],
    ['planets', 0.6], ['galaxy', 0.7], ['black hole', 0.9], ['universe', 0.6], ['cosmos', 0.65],
    ['quantum', 0.8], ['relativity', 0.85], ['experiment', 0.6], ['experiments', 0.6], ['laboratory', 0.7],
    ['evolution', 0.6], ['dna', 0.75], ['genetics', 0.85], ['molecule', 0.8], ['molecules', 0.8],
    ['atoms', 0.7], ['neuroscience', 0.92], ['brain', 0.35], ['climate change', 0.65], ['geology', 0.85],
    ['volcano', 0.6], ['earthquake', 0.45], ['marine biology', 0.92], ['ecology', 0.8], ['fossils', 0.75],
    ['dinosaurs', 0.6], ['paleontology', 0.9], ['microbiology', 0.9], ['research', 0.4], ['scientists', 0.75],
    ['discovery', 0.4], ['engineering', 0.45], ['wildlife', 0.45], ['insects', 0.55], ['botany', 0.85],
    ['solar system', 0.85], ['mars', 0.45], ['moon landing', 0.8], ['eclipse', 0.55], ['physicist', 0.85],
  ],
  channels: [
    'nasa', '@nasa', 'spacex', 'kurzgesagt – in a nutshell', 'kurzgesagt', 'veritasium', 'scishow',
    'pbs space time', 'smarter every day', 'mark rober', 'steve mould', 'physics girl', 'sabine hossenfelder',
    'scott manley', 'everyday astronaut', 'nilered', 'the royal institution', 'deep look', 'be smart',
    'cool worlds', 'anton petrov', 'startalk', 'new scientist', 'science channel', 'nature video', 'minutephysics',
    'vsauce', 'sixty symbols', 'periodic videos', 'esa',
  ],
  exclude: [
    'science fiction', 'sci fi', 'rocket league', 'space marine', 'kerbal space program', 'space engineers',
    'mad scientist',
  ],
};

const TECHNOLOGY: ApprovableDefinition<'technology'> = {
  id: 'technology',
  label: 'Technology',
  description: 'Gadgets, software, programming, computing and engineering.',
  group: 'learning',
  defaultEnabled: true,
  related: [],
  terms: [
    ['technology', 0.85], ['tech', 0.6], ['unboxing', 0.6], ['smartphone', 0.8], ['iphone', 0.7],
    ['android', 0.65], ['laptop', 0.7], ['macbook', 0.75], ['ipad', 0.65], ['gadget', 0.75], ['gadgets', 0.75],
    ['hands on', 0.4], ['specs', 0.5], ['benchmark', 0.65], ['programming', 0.8], ['coding', 0.8],
    ['javascript', 0.8], ['typescript', 0.8], ['python tutorial', 0.85], ['software', 0.7], ['hardware', 0.65],
    ['developer', 0.6], ['web development', 0.85], ['artificial intelligence', 0.85], ['ai', 0.5],
    ['machine learning', 0.9], ['computer', 0.6], ['computers', 0.6], ['pc build', 0.75], ['cpu', 0.7],
    ['gpu', 0.65], ['nvidia', 0.6], ['linux', 0.85], ['windows 11', 0.75], ['macos', 0.8], ['ios', 0.55],
    ['electronics', 0.75], ['arduino', 0.92], ['raspberry pi', 0.92], ['robotics', 0.8], ['robot', 0.5],
    ['3d printing', 0.85], ['smart home', 0.7], ['cybersecurity', 0.9], ['cloud computing', 0.9],
    ['review', 0.25], ['tutorial', 0.25], ['engineering', 0.5], ['chip', 0.35], ['semiconductor', 0.85],
    ['data science', 0.85], ['algorithm', 0.7], ['algorithms', 0.7], ['react js', 0.8], ['open source', 0.75],
  ],
  channels: [
    'marques brownlee', '@mkbhd', 'linus tech tips', 'the verge', 'unbox therapy', 'mrwhosetheboss', 'dave2d',
    'fireship', 'freecodecamp.org', 'computerphile', 'two minute papers', 'jeff geerling', 'traversy media',
    'web dev simplified', 'cnet', 'engadget', 'jerryrigeverything', 'techlinked', 'gamers nexus', 'ibm technology',
    'google for developers', 'microsoft developer', 'apple', 'samsung', 'the coding train', 'ben eater',
  ],
  exclude: ['tech house', 'tech n9ne'],
};

const PROGRAMMING: ApprovableDefinition<'programming'> = {
  id: 'programming',
  label: 'Programming',
  description: 'Coding tutorials, programming languages, frameworks, algorithms and software engineering.',
  group: 'learning',
  defaultEnabled: true,
  related: ['technology', 'education'],
  terms: [
    ['programming', 0.92], ['programmer', 0.85], ['programmers', 0.85], ['coding', 0.88], ['coder', 0.7],
    ['code', 0.35], ['source code', 0.75], ['programming language', 0.95], ['javascript', 0.92],
    ['typescript', 0.92], ['python programming', 0.95], ['python tutorial', 0.95], ['learn python', 0.95],
    ['python for beginners', 0.95], ['python', 0.5], ['java tutorial', 0.95], ['java programming', 0.95],
    ['c programming', 0.95], ['c tutorial', 0.9], ['cpp', 0.85], ['c sharp', 0.85], ['golang', 0.92],
    ['go programming', 0.95], ['rust programming', 0.95], ['rust lang', 0.92], ['rustlang', 0.92], ['kotlin', 0.85],
    ['swift programming', 0.95], ['swiftui', 0.92], ['php', 0.85], ['sql', 0.8], ['mysql', 0.85],
    ['postgresql', 0.9], ['mongodb', 0.9], ['html', 0.8], ['css', 0.8], ['tailwind css', 0.92],
    ['react js', 0.92], ['reactjs', 0.92], ['react native', 0.92], ['react tutorial', 0.95], ['next js', 0.92],
    ['nextjs', 0.92], ['node js', 0.92], ['nodejs', 0.92], ['vue js', 0.92], ['vuejs', 0.92],
    ['angular tutorial', 0.92], ['django', 0.85], ['laravel', 0.92], ['spring boot', 0.92], ['flutter', 0.75],
    ['docker', 0.85], ['kubernetes', 0.9], ['git', 0.5], ['github', 0.75], ['api', 0.45], ['rest api', 0.85],
    ['backend', 0.7], ['frontend', 0.7], ['full stack', 0.8], ['fullstack', 0.8], ['web development', 0.92],
    ['web developer', 0.85], ['app development', 0.85], ['software engineer', 0.8], ['software engineering', 0.85],
    ['software development', 0.85], ['data structures', 0.92], ['data structure', 0.92], ['algorithms', 0.75],
    ['algorithm', 0.7], ['leetcode', 0.95], ['competitive programming', 0.97], ['coding interview', 0.95],
    ['system design', 0.85], ['dsa', 0.85], ['debugging', 0.75], ['compiler', 0.75], ['vs code', 0.85],
    ['vscode', 0.85], ['neovim', 0.85], ['regex', 0.8], ['devops', 0.85], ['object oriented programming', 0.95],
    ['oop', 0.75], ['functional programming', 0.95], ['coding challenge', 0.85], ['hackathon', 0.8],
    ['open source', 0.6],
    ['প্রোগ্রামিং', 0.92], ['কোডিং', 0.88], ['প্রোগ্রামার', 0.85], ['प्रोग्रामिंग', 0.92], ['कोडिंग', 0.88],
    ['برمجة', 0.9],
  ],
  channels: [
    'freecodecamp.org', 'traversy media', 'the net ninja', 'net ninja', 'web dev simplified', 'fireship',
    'programming with mosh', 'codewithharry', 'code with harry', 'apna college', 'kunal kushwaha', 'neetcode',
    'abdul bari', 'cs dojo', 'tech with tim', 'corey schafer', 'theprimeagen', 'ben awad', 'kevin powell',
    'javascript mastery', 'sonny sangha', 'anisul islam', 'learn with sumit - lws', 'learn with sumit',
    'stack learner', 'programming hero', 'hitesh choudhary', 'chai aur code', 'take u forward', 'codebasics',
    'derek banas', 'the coding train', 'ben eater', 'bro code', 'jacob sorber',
  ],
  exclude: ['dress code', 'promo code', 'discount code', 'coupon code', 'zip code', 'python snake', 'ball python'],
};

const HISTORY: ApprovableDefinition<'history'> = {
  id: 'history',
  label: 'History',
  description: 'Historical events, empires and civilisations, wars, biographies and Islamic history.',
  group: 'learning',
  defaultEnabled: true,
  related: ['education', 'documentaries', 'islamic', 'science'],
  terms: [
    ['history', 0.75], ['historical', 0.75], ['history of', 0.85], ['ancient history', 0.95], ['world history', 0.95],
    ['history explained', 0.95], ['medieval', 0.75], ['middle ages', 0.85], ['ancient', 0.5], ['ancient egypt', 0.92],
    ['ancient rome', 0.92], ['ancient greece', 0.92], ['roman empire', 0.92], ['ottoman empire', 0.92],
    ['ottoman', 0.75], ['mughal', 0.8], ['mughal empire', 0.95], ['byzantine', 0.85], ['mesopotamia', 0.92],
    ['empire', 0.5], ['dynasty', 0.7], ['civilization', 0.65], ['civilisation', 0.65], ['world war', 0.75],
    ['ww1', 0.8], ['ww2', 0.8], ['wwi', 0.8], ['wwii', 0.8], ['cold war', 0.75], ['crusades', 0.85],
    ['pharaoh', 0.7], ['archaeology', 0.75], ['historian', 0.85], ['biography', 0.55], ['islamic history', 0.95],
    ['islamic golden age', 0.95], ['al andalus', 0.9], ['andalusia', 0.75], ['liberation war', 0.85],
    ['partition of india', 0.9], ['on this day in history', 0.95], ['battle of', 0.65],
    ['ইতিহাস', 0.9], ['মুক্তিযুদ্ধ', 0.92], ['इतिहास', 0.9], ['تاريخ', 0.75], ['تاریخ', 0.75],
  ],
  channels: [
    'kings and generals', 'historia civilis', 'oversimplified', 'epic history tv', 'history matters',
    'the history guy: history deserves to be remembered', 'extra history', 'simple history', 'invicta',
    'fall of civilizations', 'history hit', 'toldinstone', 'timeline - world history documentaries', 'the great war',
  ],
  exclude: [
    'browser history', 'browsing history', 'search history', 'watch history', 'clear history', 'chat history',
    'git history', 'made history', 'makes history', 'making history', 'history in the making', 'medical history',
    'credit history', 'battle of the bands',
  ],
};

const FINANCE: ApprovableDefinition<'finance'> = {
  id: 'finance',
  label: 'Business & finance',
  description: 'Personal finance, investing, economics, entrepreneurship and business case studies.',
  group: 'learning',
  defaultEnabled: false,
  related: ['news', 'education'],
  terms: [
    ['personal finance', 0.95], ['finance', 0.8], ['financial', 0.6], ['investing', 0.85], ['investment', 0.75],
    ['investments', 0.75], ['stock market', 0.88], ['stocks', 0.6], ['index funds', 0.92], ['budgeting', 0.85],
    ['saving money', 0.85], ['money tips', 0.85], ['business', 0.55], ['entrepreneur', 0.75],
    ['entrepreneurship', 0.85], ['startup', 0.6], ['startups', 0.65], ['small business', 0.85], ['marketing', 0.6],
    ['accounting', 0.85], ['banking', 0.65], ['interest rates', 0.75], ['real estate', 0.7], ['economy', 0.5],
    ['economics', 0.6], ['business case study', 0.95], ['islamic finance', 0.95], ['crypto', 0.5], ['bitcoin', 0.55],
    ['ব্যবসা', 0.8], ['বিনিয়োগ', 0.88], ['व्यापार', 0.8], ['निवेश', 0.88],
  ],
  channels: [
    'cnbc make it', 'the plain bagel', 'ben felix', 'two cents', 'economics explained', 'patrick boyle',
    'how money works', 'y combinator', 'harvard business review', 'the financial diet', 'bloomberg originals',
    'money & macro',
  ],
  exclude: ['monkey business', 'funny business', 'unfinished business'],
};

// ---------------------------------------------------------------- faith

const ISLAMIC: ApprovableDefinition<'islamic'> = {
  id: 'islamic',
  label: 'Islamic',
  description: 'Quran recitation, tafsir, hadith, lectures, nasheeds and Islamic reminders.',
  group: 'faith',
  defaultEnabled: true,
  related: [],
  terms: [
    ['quran', 0.92], ['koran', 0.9], ['al quran', 0.92], ['tafsir', 0.92], ['tafseer', 0.92],
    ['hadith', 0.9], ['hadees', 0.9], ['sunnah', 0.85], ['seerah', 0.9], ['sirah', 0.85],
    ['surah', 0.92], ['surat', 0.8], ['ayah', 0.75], ['ayat', 0.7], ['tilawat', 0.9], ['tilawah', 0.9],
    ['tajweed', 0.9], ['tajwid', 0.9], ['recitation', 0.45], ['islam', 0.8], ['islamic', 0.8],
    ['muslim', 0.65], ['muslims', 0.65], ['allah', 0.75], ['prophet muhammad', 0.9], ['rasulullah', 0.9],
    ['salah', 0.7], ['salat', 0.75], ['namaz', 0.85], ['jummah', 0.85], ['jumuah', 0.85], ['khutbah', 0.9],
    ['ramadan', 0.75], ['eid', 0.5], ['hajj', 0.8], ['umrah', 0.8], ['dua', 0.6], ['duaa', 0.75],
    ['dhikr', 0.85], ['zikr', 0.85], ['nasheed', 0.85], ['nasheeds', 0.85], ['naat', 0.8], ['iman', 0.55],
    ['deen', 0.7], ['fiqh', 0.9], ['aqeedah', 0.9], ['aqidah', 0.9], ['sheikh', 0.5], ['shaykh', 0.6],
    ['mufti', 0.7], ['imam', 0.5], ['masjid', 0.75], ['mosque', 0.6], ['makkah', 0.75], ['madinah', 0.75],
    ['kaaba', 0.85], ['ummah', 0.75], ['sahaba', 0.85], ['sahabah', 0.85], ['zakat', 0.8], ['sadaqah', 0.8],
    ['islamic reminder', 0.92], ['islamic lecture', 0.92], ['hifz', 0.85], ['hafiz', 0.7], ['qari', 0.75],
    ['subhanallah', 0.6], ['alhamdulillah', 0.6], ['mashallah', 0.45], ['inshallah', 0.4],
    ['waz', 0.75], ['bayan', 0.55],
    // Arabic
    ['القرآن', 0.92], ['قرآن', 0.92], ['تلاوة', 0.9], ['سورة', 0.9], ['حديث', 0.6], ['الإسلام', 0.85],
    ['اسلام', 0.8], ['دعاء', 0.75], ['نشيد', 0.85], ['خطبة', 0.85], ['تفسير', 0.85], ['رمضان', 0.75],
    ['صلاة', 0.75], ['الله', 0.6],
    // Urdu
    ['تلاوت', 0.9], ['نعت', 0.8], ['نماز', 0.8], ['اسلامی', 0.85], ['دعا', 0.6],
    // Bengali
    ['কুরআন', 0.92], ['কোরআন', 0.92], ['ইসলাম', 0.85], ['ইসলামিক', 0.85], ['ওয়াজ', 0.85],
    ['হাদিস', 0.85], ['নামাজ', 0.8], ['তেলাওয়াত', 0.9], ['সূরা', 0.85], ['দোয়া', 0.7], ['রমজান', 0.75],
  ],
  channels: [
    'yaqeen institute', 'one message foundation', 'merciful servant', 'omar suleiman', 'mufti menk',
    'the daily reminder', 'islamic guidance', 'free quran education', 'bayyinah institute', 'nouman ali khan',
    'quran central', 'muslim central', 'onepath network', 'assim al hakeem', 'islam net', 'smile2jannah',
  ],
  exclude: ['islamic state', 'isis', 'isil', 'daesh', 'jihadist', 'islamist militants', 'terrorist', 'terror attack'],
};

// ---------------------------------------------------------------- news & documentaries

const NEWS: ApprovableDefinition<'news'> = {
  id: 'news',
  label: 'News',
  description: 'News bulletins, current affairs, press conferences and reporting.',
  group: 'news',
  defaultEnabled: true,
  related: [],
  terms: [
    ['breaking news', 0.95], ['news', 0.7], ['live news', 0.9], ['news live', 0.9], ['headlines', 0.7],
    ['news update', 0.9], ['press conference', 0.85], ['bulletin', 0.7], ['newscast', 0.9], ['world news', 0.92],
    ['nightly news', 0.92], ['newshour', 0.9], ['election results', 0.85], ['election', 0.55], ['elections', 0.55],
    ['parliament', 0.6], ['prime minister', 0.6], ['president', 0.4], ['minister', 0.4], ['government', 0.35],
    ['ceasefire', 0.7], ['diplomacy', 0.55], ['sanctions', 0.5], ['geopolitics', 0.6], ['correspondent', 0.6],
    ['report', 0.25], ['reports', 0.3], ['economy', 0.35], ['inflation', 0.4], ['summit', 0.35],
    ['un security council', 0.85], ['white house', 0.55], ['live updates', 0.8], ['latest news', 0.92],
    ['top stories', 0.8], ['news analysis', 0.9], ['explainer', 0.3],
  ],
  channels: [
    'bbc news', 'cnn', 'al jazeera english', 'reuters', 'associated press', 'sky news', 'dw news',
    'france 24 english', 'nbc news', 'abc news', 'cbs news', 'pbs newshour', 'the guardian', 'bloomberg television',
    'cnbc', 'cnbc international', 'wion', 'ndtv', 'channel 4 news', 'global news', 'cbc news', 'euronews',
    'trt world', 'financial times', 'the economist', 'wall street journal', 'the new york times', 'cna',
    '@bbcnews', '@cnn', '@aljazeeraenglish', '@reuters', '@skynews', '@dwnews',
  ],
  exclude: ['celebrity news', 'entertainment news', 'showbiz news', 'gaming news', 'music news', 'fake news'],
};

const DOCUMENTARIES: ApprovableDefinition<'documentaries'> = {
  id: 'documentaries',
  label: 'Documentaries',
  description: 'Documentary films and series about nature, history, people and places.',
  group: 'news',
  defaultEnabled: true,
  related: [],
  terms: [
    ['documentary', 0.92], ['documentaries', 0.92], ['docuseries', 0.92], ['full documentary', 0.95],
    ['documentary film', 0.95], ['national geographic', 0.75], ['nat geo', 0.7], ['planet earth', 0.8],
    ['wildlife documentary', 0.95], ['history documentary', 0.95], ['the story of', 0.45], ['inside the', 0.3],
    ['investigative', 0.6], ['biography', 0.7], ['history of', 0.55], ['the rise and fall', 0.6],
    ['untold story', 0.5], ['how its made', 0.85], ['megastructures', 0.85], ['ancient', 0.4],
    ['civilization', 0.55], ['world war', 0.6], ['ww2', 0.6], ['wwii', 0.6], ['archaeology', 0.8],
    ['nature documentary', 0.95], ['true story', 0.35],
  ],
  channels: [
    'bbc earth', 'national geographic', 'dw documentary', 'pbs', 'nova pbs official', 'real stories',
    'free documentary', 'free documentary - nature', 'timeline - world history documentaries', 'discovery',
    'smithsonian channel', 'journeyman pictures', 'cna insider', 'bbc studios', 'our planet',
  ],
  exclude: ['mockumentary', 'documentary reaction'],
};

// ---------------------------------------------------------------- sports & health

const SPORTS: ApprovableDefinition<'sports'> = {
  id: 'sports',
  label: 'Sports',
  description: 'Matches, highlights, athletes and competitions.',
  group: 'sports',
  defaultEnabled: true,
  related: [],
  terms: [
    ['football', 0.75], ['soccer', 0.8], ['cricket', 0.8], ['basketball', 0.8], ['nba', 0.75], ['nfl', 0.75],
    ['premier league', 0.9], ['champions league', 0.9], ['la liga', 0.9], ['world cup', 0.75],
    ['olympics', 0.85], ['olympic', 0.75], ['tennis', 0.8], ['wimbledon', 0.9], ['formula 1', 0.9], ['f1', 0.65],
    ['grand prix', 0.8], ['motogp', 0.9], ['golf', 0.75], ['rugby', 0.85], ['baseball', 0.8], ['mlb', 0.75],
    ['hockey', 0.75], ['nhl', 0.75], ['boxing', 0.6], ['athletics', 0.75], ['marathon', 0.65],
    ['cycling', 0.6], ['tour de france', 0.9], ['match highlights', 0.95], ['highlights', 0.55], ['goals', 0.45],
    ['goal', 0.3], ['match', 0.4], ['tournament', 0.55], ['championship', 0.55], ['league', 0.35],
    ['transfer news', 0.85], ['ipl', 0.85], ['t20', 0.8], ['odi', 0.6], ['test match', 0.85],
    ['badminton', 0.85], ['table tennis', 0.85], ['volleyball', 0.7], ['chess', 0.55], ['skateboarding', 0.65],
    ['sports', 0.75], ['sport', 0.6], ['athlete', 0.6], ['stadium', 0.45], ['fifa world cup', 0.95],
  ],
  channels: [
    'espn', 'sky sports', 'sky sports football', 'nba', 'nfl', 'fifa', 'premier league', 'laliga',
    'icc', 'olympics', 'formula 1', 'tnt sports', 'bein sports', 'bundesliga', 'wimbledon', 'atp tour', 'wta',
    'mlb', 'nhl', 'uefa', 'cricket australia', 'england & wales cricket board',
  ],
  exclude: [
    'esports', 'fantasy football', 'football manager', 'nba 2k', 'fifa 23', 'fifa 24', 'fifa 25', 'ea fc',
    'ea sports fc', 'madden', 'efootball', 'rocket league',
  ],
};

const FITNESS: ApprovableDefinition<'fitness'> = {
  id: 'fitness',
  label: 'Fitness',
  description: 'Workouts, yoga, stretching, strength training and running. Revealing or suggestive videos stay hidden.',
  group: 'sports',
  defaultEnabled: false,
  related: ['sports', 'health', 'kids'],
  terms: [
    ['workout', 0.88], ['workouts', 0.88], ['home workout', 0.95], ['full body workout', 0.95], ['exercise', 0.75],
    ['exercises', 0.75], ['fitness', 0.88], ['gym', 0.65], ['gym workout', 0.95], ['strength training', 0.92],
    ['weight lifting', 0.85], ['weightlifting', 0.85], ['bodyweight', 0.85], ['calisthenics', 0.92],
    ['stretching', 0.8], ['stretches', 0.8], ['mobility', 0.6], ['yoga', 0.8], ['yoga for beginners', 0.95],
    ['pilates', 0.8], ['cardio', 0.85], ['hiit', 0.9], ['running tips', 0.88], ['push ups', 0.8], ['pushups', 0.8],
    ['pull ups', 0.8], ['squats', 0.6], ['abs workout', 0.95], ['fat loss', 0.7], ['weight loss', 0.7],
    ['muscle', 0.55], ['muscle building', 0.85], ['bodybuilding', 0.75], ['personal trainer', 0.8],
    ['ব্যায়াম', 0.88], ['যোগব্যায়াম', 0.9], ['व्यायाम', 0.88], ['योग', 0.8], ['تمارين', 0.85],
  ],
  channels: [
    'yoga with adriene', 'fitness blender', 'athlean-x', 'jeff nippard', 'calisthenicmovement',
    'heather robertson', 'tom merrick', 'jeremy ethier', 'growingannanas', 'move with nicole',
  ],
  exclude: ['yoga pants', 'gym girl', 'gym girls'],
};

const HEALTH: ApprovableDefinition<'health'> = {
  id: 'health',
  label: 'Health',
  description: 'Medical explainers, nutrition, mental health, first aid and healthy habits.',
  group: 'sports',
  defaultEnabled: false,
  related: ['fitness', 'science', 'kids', 'cooking'],
  terms: [
    ['health', 0.7], ['healthy', 0.45], ['health tips', 0.9], ['nutrition', 0.85], ['healthy eating', 0.9],
    ['mental health', 0.9], ['anxiety', 0.5], ['depression', 0.5], ['sleep', 0.35], ['doctor explains', 0.92],
    ['doctor', 0.5], ['medical', 0.7], ['medicine', 0.65], ['symptoms', 0.75], ['disease', 0.65],
    ['diabetes', 0.85], ['blood pressure', 0.8], ['heart health', 0.9], ['first aid', 0.92], ['cpr', 0.85],
    ['vitamin', 0.7], ['vitamins', 0.7], ['immune system', 0.8], ['hygiene', 0.7], ['dental', 0.75],
    ['physiotherapy', 0.9], ['physical therapy', 0.9], ['nurse', 0.4], ['wellness', 0.6], ['skin care', 0.35],
    ['স্বাস্থ্য', 0.85], ['স্বাস্থ্য টিপস', 0.95], ['ডাক্তার', 0.6], ['स्वास्थ्य', 0.85], ['صحة', 0.6],
  ],
  channels: [
    'doctor mike', 'mayo clinic', 'cleveland clinic', 'world health organization (who)', 'nhs',
    'medlife crisis', 'armando hasudungan', 'osmosis from elsevier', 'zero to finals', 'ninja nerd',
  ],
  exclude: ['health bar', 'health potion'],
};

// ---------------------------------------------------------------- lifestyle & hobbies

const TRAVEL: ApprovableDefinition<'travel'> = {
  id: 'travel',
  label: 'Travel',
  description: 'Destinations, travel guides, walking tours, journeys and exploration.',
  group: 'lifestyle',
  defaultEnabled: true,
  related: [],
  terms: [
    ['travel', 0.75], ['travel vlog', 0.85], ['travel guide', 0.92], ['travelling', 0.75], ['traveling', 0.75],
    ['things to do in', 0.9], ['places to visit', 0.92], ['itinerary', 0.85], ['backpacking', 0.85],
    ['road trip', 0.75], ['walking tour', 0.92], ['city tour', 0.85], ['4k walk', 0.85], ['walking in', 0.5],
    ['national park', 0.7], ['hiking', 0.6], ['trekking', 0.75], ['expedition', 0.55], ['trip to', 0.7],
    ['day trip', 0.75], ['exploring', 0.45], ['destination', 0.55], ['destinations', 0.6], ['tourist', 0.55],
    ['tourism', 0.7], ['travel tips', 0.92], ['flight review', 0.85], ['train journey', 0.85],
    ['hotel review', 0.75], ['sightseeing', 0.85], ['landmarks', 0.6], ['visiting', 0.4], ['tour of', 0.6],
    ['drone footage', 0.55], ['scenic drive', 0.8], ['cruise', 0.45],
  ],
  channels: [
    'kara and nate', 'lost leblanc', 'drew binsky', 'mark wiens', 'rick steves europe', 'lonely planet',
    'bald and bankrupt', 'indigo traveller', 'wanderlust', 'expedia', 'prowalk tours', 'nomadic samuel',
    'yes theory', 'lavendaire',
  ],
  exclude: ['time travel', 'time traveler', 'time traveller', 'travel size'],
};

const COOKING: ApprovableDefinition<'cooking'> = {
  id: 'cooking',
  label: 'Cooking & food',
  description: 'Recipes, cooking lessons, baking and food culture.',
  group: 'lifestyle',
  defaultEnabled: false,
  related: ['travel', 'health', 'kids'],
  terms: [
    ['recipe', 0.9], ['recipes', 0.9], ['cooking', 0.85], ['how to cook', 0.92], ['baking', 0.85], ['bake', 0.6],
    ['cake recipe', 0.95], ['chef', 0.65], ['kitchen', 0.5], ['cuisine', 0.75], ['street food', 0.8], ['food', 0.4],
    ['dessert', 0.65], ['desserts', 0.65], ['biryani', 0.8], ['curry', 0.6], ['pasta', 0.6], ['bread', 0.45],
    ['meal prep', 0.8], ['ingredients', 0.6], ['cookbook', 0.8], ['grill', 0.5], ['bbq', 0.6], ['barbecue', 0.65],
    ['homemade', 0.45], ['easy recipe', 0.95], ['iftar recipe', 0.95], ['breakfast ideas', 0.8],
    ['রান্না', 0.9], ['রেসিপি', 0.92], ['रेसिपी', 0.92], ['खाना', 0.6], ['وصفة', 0.85],
  ],
  channels: [
    'joshua weissman', 'binging with babish', 'babish culinary universe', 'gordon ramsay', 'jamie oliver', 'tasty',
    'bon appétit', 'j. kenji lópez-alt', 'sanjeev kapoor khazana', "kabita's kitchen", 'nisha madhulika',
    'village cooking channel', 'food fusion', "chef john - food wishes", 'food wishes', 'preppy kitchen',
  ],
  exclude: ['food challenge', 'eating challenge', 'cooking simulator', 'mukbang', 'food for thought'],
};

const NATURE: ApprovableDefinition<'nature'> = {
  id: 'nature',
  label: 'Nature & animals',
  description: 'Wildlife, pets, farm animals, birds, oceans and the natural world.',
  group: 'lifestyle',
  defaultEnabled: false,
  related: ['science', 'documentaries', 'travel', 'kids'],
  terms: [
    ['wildlife', 0.8], ['animals', 0.7], ['animal', 0.55], ['wild animals', 0.9], ['nature', 0.6],
    ['beautiful nature', 0.85], ['nature sounds', 0.75], ['pets', 0.7], ['pet care', 0.9], ['puppy', 0.6],
    ['puppies', 0.65], ['kitten', 0.65], ['kittens', 0.7], ['cats', 0.45], ['dogs', 0.45], ['birds', 0.65],
    ['birdwatching', 0.92], ['bird watching', 0.92], ['safari', 0.75], ['zoo', 0.65], ['aquarium', 0.7],
    ['ocean life', 0.9], ['sea creatures', 0.9], ['marine life', 0.9], ['rainforest', 0.8], ['jungle', 0.5],
    ['forest', 0.45], ['farm animals', 0.9], ['animal rescue', 0.85], ['dog training', 0.85], ['reptiles', 0.75],
    ['insects', 0.5], ['butterfly', 0.5], ['elephant', 0.5], ['elephants', 0.55], ['lion', 0.45], ['lions', 0.5],
    ['tiger', 0.45], ['tigers', 0.5], ['waterfall', 0.55],
    ['প্রকৃতি', 0.8], ['পশুপাখি', 0.85], ['পাখি', 0.7], ['जानवर', 0.75], ['प्रकृति', 0.8], ['حيوانات', 0.8],
  ],
  channels: [
    'bbc earth', 'nat geo wild', 'national geographic', 'brave wilderness', 'the dodo', 'animalogic',
    'smithsonian channel', 'free documentary - nature', 'our planet', 'robert e fuller', 'kruger sightings',
    'latest sightings', 'the pet collective',
  ],
  exclude: [
    'party animal', 'animal crossing', 'human nature', 'second nature', 'nature of', 'hot dog', 'hot dogs',
    'animal mating', 'animals mating',
  ],
};

const CRAFTS: ApprovableDefinition<'crafts'> = {
  id: 'crafts',
  label: 'Arts & crafts',
  description: 'Drawing, painting, calligraphy, origami, sewing and DIY projects.',
  group: 'lifestyle',
  defaultEnabled: false,
  related: ['kids', 'education', 'home'],
  terms: [
    ['drawing', 0.75], ['how to draw', 0.92], ['drawing tutorial', 0.95], ['painting', 0.7], ['watercolor', 0.85],
    ['watercolour', 0.85], ['acrylic painting', 0.92], ['oil painting', 0.9], ['sketching', 0.8],
    ['sketchbook', 0.85], ['pencil sketch', 0.9], ['art tutorial', 0.95], ['art', 0.4], ['artist', 0.45],
    ['calligraphy', 0.9], ['arabic calligraphy', 0.95], ['origami', 0.95], ['paper craft', 0.92],
    ['papercraft', 0.92], ['crafts', 0.8], ['craft', 0.6], ['diy', 0.75], ['handmade', 0.7], ['knitting', 0.9],
    ['crochet', 0.92], ['sewing', 0.85], ['embroidery', 0.9], ['woodworking', 0.92], ['pottery', 0.9],
    ['clay', 0.45], ['scrapbook', 0.85], ['ছবি আঁকা', 0.92], ['আঁকা', 0.75], ['চিত্রাঙ্কন', 0.9], ['ড্রয়িং', 0.85],
    ['ड्राइंग', 0.85],
  ],
  channels: [
    'art for kids hub', 'bob ross', 'proko', 'jazza', 'marc brunet', 'paper kawaii', 'draw so cute',
    'peter draws', 'tokyo origami', 'jonny skinner',
  ],
  exclude: ['martial art', 'martial arts', 'state of the art', 'nail art', 'body art', 'art of the deal'],
};

const HOME: ApprovableDefinition<'home'> = {
  id: 'home',
  label: 'Home & garden',
  description: 'Gardening, plants, home improvement, decorating and cleaning tips.',
  group: 'lifestyle',
  defaultEnabled: false,
  related: ['crafts', 'nature'],
  terms: [
    ['gardening', 0.92], ['garden', 0.6], ['garden tour', 0.9], ['plants', 0.55], ['houseplants', 0.9],
    ['house plants', 0.9], ['how to grow', 0.85], ['vegetable garden', 0.95], ['balcony garden', 0.95],
    ['rooftop garden', 0.95], ['home improvement', 0.92], ['home renovation', 0.92], ['renovation', 0.75],
    ['interior design', 0.9], ['home decor', 0.88], ['room makeover', 0.88], ['organizing', 0.7],
    ['organization tips', 0.8], ['cleaning', 0.6], ['cleaning tips', 0.88], ['cleaning motivation', 0.9],
    ['plumbing', 0.85], ['tiny house', 0.85], ['home tour', 0.8], ['house tour', 0.75], ['diy home', 0.9],
    ['বাগান', 0.85], ['ছাদ বাগান', 0.95], ['बागवानी', 0.9],
  ],
  channels: [
    'this old house', 'ask this old house', 'epic gardening', 'gardener scott', 'home repair tutor',
    'architectural digest', 'the sorry girls', 'garden answer',
  ],
  exclude: ['house music', 'house party'],
};

const CARS: ApprovableDefinition<'cars'> = {
  id: 'cars',
  label: 'Cars & vehicles',
  description: 'Car and bike reviews, repairs, trucks, trains and aircraft.',
  group: 'lifestyle',
  defaultEnabled: false,
  related: ['technology', 'sports', 'kids'],
  terms: [
    ['car review', 0.95], ['car', 0.45], ['cars', 0.55], ['automotive', 0.85], ['electric car', 0.9], ['ev', 0.45],
    ['test drive', 0.88], ['engine', 0.45], ['supercar', 0.85], ['supercars', 0.85], ['motorcycle', 0.8],
    ['motorbike', 0.8], ['bike review', 0.85], ['truck', 0.55], ['trucks', 0.6], ['tractor', 0.65],
    ['tractors', 0.7], ['excavator', 0.75], ['fire truck', 0.85], ['construction vehicles', 0.92], ['trains', 0.6],
    ['railway', 0.7], ['steam train', 0.9], ['airplane', 0.6], ['airplanes', 0.65], ['aircraft', 0.7],
    ['aviation', 0.85], ['plane spotting', 0.92], ['car restoration', 0.95], ['car repair', 0.92],
    ['car detailing', 0.9], ['mechanic', 0.7], ['top gear', 0.85], ['tesla', 0.55], ['motorsport', 0.7],
    ['গাড়ি', 0.8], ['বাইক রিভিউ', 0.92], ['गाड़ी', 0.8],
  ],
  channels: [
    'top gear', 'carwow', 'doug demuro', 'donut', 'chrisfix', 'the straight pipes', 'savagegeese', 'mighty car mods',
    "jay leno's garage", 'engineering explained', 'mentour pilot',
  ],
  exclude: ['car crash', 'car crashes', 'cars movie'],
};

const FASHION: ApprovableDefinition<'fashion'> = {
  id: 'fashion',
  label: 'Fashion & beauty',
  description: 'Makeup, hairstyles, outfits and modest fashion. Revealing try-ons stay hidden.',
  group: 'lifestyle',
  defaultEnabled: false,
  related: [],
  terms: [
    ['makeup', 0.85], ['make up', 0.6], ['makeup tutorial', 0.95], ['haul', 0.75], ['try on', 0.8],
    ['outfit', 0.7], ['outfits', 0.7], ['ootd', 0.9], ['fashion', 0.75], ['lookbook', 0.9], ['skincare', 0.8],
    ['beauty', 0.55], ['nails', 0.5], ['hairstyle', 0.65], ['hair tutorial', 0.88], ['grwm', 0.9],
    ['get ready with me', 0.9], ['runway', 0.6], ['fashion show', 0.85], ['model', 0.3], ['hijab tutorial', 0.92],
    ['modest fashion', 0.92], ['perfume', 0.6], ['fragrance', 0.6],
  ],
  channels: [],
  exclude: [],
};

// ---------------------------------------------------------------- entertainment

const MOVIES: ApprovableDefinition<'movies'> = {
  id: 'movies',
  label: 'Movies & TV',
  description: 'Trailers, film reviews and analysis, TV series and dramas. Mature scenes stay hidden.',
  group: 'entertainment',
  defaultEnabled: false,
  related: ['animation', 'documentaries', 'comedy'],
  terms: [
    ['movie', 0.7], ['movies', 0.7], ['film', 0.45], ['films', 0.45], ['full movie', 0.85], ['movie trailer', 0.95],
    ['trailer', 0.75], ['official trailer', 0.92], ['teaser trailer', 0.9], ['teaser', 0.55], ['movie review', 0.92],
    ['film review', 0.92], ['movie clip', 0.88], ['movie scene', 0.8], ['box office', 0.85],
    ['behind the scenes', 0.5], ['film analysis', 0.92], ['movie explained', 0.92], ['film explained', 0.92],
    ['ending explained', 0.88], ['cinema', 0.65], ['filmmaking', 0.85], ['cinematography', 0.85],
    ['screenplay', 0.8], ['hollywood', 0.6], ['bollywood', 0.7], ['tollywood', 0.7], ['dhallywood', 0.75],
    ['blockbuster', 0.7], ['sequel', 0.5], ['oscars', 0.75], ['imax', 0.75], ['netflix', 0.6], ['disney plus', 0.6],
    ['prime video', 0.6], ['tv series', 0.75], ['tv show', 0.75], ['tv shows', 0.75], ['web series', 0.75],
    ['sitcom', 0.8], ['episode', 0.35], ['full episode', 0.6], ['drama series', 0.85], ['natok', 0.8],
    ['bangla natok', 0.92], ['telefilm', 0.85], ['science fiction', 0.6], ['sci fi', 0.6], ['marvel', 0.5],
    ['star wars', 0.75],
    ['নাটক', 0.8], ['সিনেমা', 0.85], ['চলচ্চিত্র', 0.9], ['फिल्म', 0.75], ['सिनेमा', 0.85], ['فيلم', 0.8],
  ],
  channels: [
    'movieclips', 'rotten tomatoes trailers', 'imdb', 'warner bros. pictures', 'universal pictures',
    'sony pictures entertainment', 'paramount pictures', 'marvel entertainment', 'netflix', 'a24',
    'every frame a painting', 'lessons from the screenplay', 'nerdwriter1', 'corridor crew', 'screen rant',
  ],
  exclude: [
    'movie reaction', 'trailer reaction', 'film camera', 'plastic film', 'cling film', 'thin film', 'trailer park',
    'travel trailer', 'camper trailer', 'truck trailer', 'adult movie', 'adult movies', 'adult film', 'blue film',
  ],
};

const MUSIC: ApprovableDefinition<'music'> = {
  id: 'music',
  label: 'Music',
  description:
    'Songs, music videos, covers, concerts and instruments. Turning this on also turns off the music-video filter; dance and suggestive videos stay hidden.',
  group: 'entertainment',
  defaultEnabled: false,
  related: [],
  terms: [
    ['official music video', 0.97], ['music video', 0.92], ['official video', 0.6], ['official audio', 0.92],
    ['lyric video', 0.92], ['lyrics', 0.75], ['song', 0.55], ['songs', 0.5], ['album', 0.65], ['remix', 0.85],
    ['ft', 0.45], ['feat', 0.55], ['featuring', 0.4], ['acoustic', 0.5], ['live performance', 0.6],
    ['concert', 0.65], ['live concert', 0.9], ['dj', 0.7], ['rap', 0.7], ['hip hop', 0.65], ['kpop', 0.75],
    ['k pop', 0.75], ['edm', 0.8], ['lofi', 0.75], ['lo fi', 0.75], ['karaoke', 0.8], ['singing', 0.5],
    ['singer', 0.55], ['bass boosted', 0.92], ['slowed reverb', 0.92], ['slowed and reverb', 0.92],
    ['nightcore', 0.92], ['mv', 0.7], ['tech house', 0.85], ['beats', 0.4], ['playlist', 0.3],
    ['instrumental', 0.55], ['piano', 0.5], ['guitar', 0.5], ['violin', 0.6], ['drums', 0.5], ['cover song', 0.88],
    ['song cover', 0.88], ['piano cover', 0.92], ['guitar cover', 0.92], ['guitar lesson', 0.9],
    ['piano tutorial', 0.92], ['music theory', 0.92], ['orchestra', 0.85], ['symphony', 0.8],
    ['classical music', 0.92], ['qawwali', 0.85], ['rabindra sangeet', 0.95], ['nazrul geeti', 0.95],
    ['folk song', 0.88], ['coke studio', 0.85], ['tiny desk', 0.9], ['unplugged', 0.75], ['jam session', 0.75],
    ['গান', 0.75], ['বাংলা গান', 0.92], ['गाना', 0.75], ['गीत', 0.7], ['أغنية', 0.8], ['گانا', 0.75],
  ],
  channels: [
    'vevo', 't-series', 'hybe labels', 'sony music india', 'zee music company', 'spinnin records', 'coke studio',
    'coke studio bangla', 'npr music', 'lofi girl',
  ],
  exclude: [],
};

const COMEDY: ApprovableDefinition<'comedy'> = {
  id: 'comedy',
  label: 'Comedy',
  description: 'Stand-up, sketches, sitcom clips and funny videos.',
  group: 'entertainment',
  defaultEnabled: false,
  related: ['movies'],
  terms: [
    ['comedy', 0.88], ['stand up', 0.6], ['standup', 0.7], ['stand up comedy', 0.95], ['comedian', 0.85],
    ['funny', 0.6], ['funniest', 0.7], ['funny videos', 0.75], ['hilarious', 0.65], ['sketch', 0.4],
    ['sketch comedy', 0.95], ['skit', 0.75], ['skits', 0.8], ['parody', 0.7], ['try not to laugh', 0.95],
    ['roast', 0.7], ['jokes', 0.75], ['joke', 0.6], ['improv', 0.8], ['satire', 0.75], ['bloopers', 0.7],
    ['mockumentary', 0.8], ['mr bean', 0.85], ['কমেডি', 0.88], ['হাসির', 0.75], ['कॉमेडी', 0.88],
  ],
  channels: [
    'mr bean', 'key & peele', 'saturday night live', 'dry bar comedy', 'netflix is a joke', 'comedy central stand-up',
  ],
  exclude: ['roast chicken', 'roast beef', 'coffee roast'],
};

const GAMING: ApprovableDefinition<'gaming'> = {
  id: 'gaming',
  label: 'Gaming',
  description: 'Video games, gameplay, walkthroughs, streamers and esports.',
  group: 'entertainment',
  defaultEnabled: false,
  related: [],
  terms: [
    ['gameplay', 0.95], ['gaming', 0.85], ['gamer', 0.8], ['lets play', 0.95], ['walkthrough', 0.85],
    ['playthrough', 0.92], ['speedrun', 0.9], ['minecraft', 0.9], ['fortnite', 0.92], ['roblox', 0.9],
    ['gta', 0.85], ['gta 5', 0.92], ['call of duty', 0.92], ['warzone', 0.85], ['valorant', 0.92],
    ['league of legends', 0.92], ['pubg', 0.92], ['free fire', 0.85], ['apex legends', 0.92], ['among us', 0.85],
    ['fifa 23', 0.92], ['fifa 24', 0.92], ['fifa 25', 0.92], ['ea fc', 0.92], ['ea sports fc', 0.92],
    ['nba 2k', 0.92], ['madden', 0.8], ['efootball', 0.92], ['rocket league', 0.95], ['esports', 0.9],
    ['twitch', 0.6], ['streamer', 0.6], ['xbox', 0.6], ['playstation', 0.6], ['ps5', 0.55],
    ['nintendo switch', 0.6], ['boss fight', 0.85], ['elden ring', 0.92], ['kerbal space program', 0.92],
    ['space engineers', 0.92], ['video game', 0.85], ['video games', 0.85], ['game review', 0.75],
    ['football manager', 0.9], ['kid gamer', 0.9], ['pokemon', 0.5], ['mods', 0.45], ['speedrunning', 0.9],
    ['animal crossing', 0.92], ['nintendo', 0.6], ['zelda', 0.85], ['mario kart', 0.92],
  ],
  channels: ['ign', 'gamespot', 'markiplier', 'pewdiepie', 'jacksepticeye', 'dream', 'technoblade', 'ninja'],
  exclude: [],
};

const ENTERTAINMENT: ApprovableDefinition<'entertainment'> = {
  id: 'entertainment',
  label: 'Vlogs & pop culture',
  description: 'Vlogs, reactions, pranks, challenges, memes, celebrities and reality TV.',
  group: 'entertainment',
  defaultEnabled: false,
  related: [],
  terms: [
    ['prank', 0.9], ['pranks', 0.9], ['challenge', 0.45], ['24 hour challenge', 0.92], ['last to leave', 0.9],
    ['reaction', 0.75], ['reacts', 0.8], ['react to', 0.75], ['reacting to', 0.8], ['vlog', 0.4],
    ['daily vlog', 0.75], ['family vlog', 0.75], ['storytime', 0.6], ['drama', 0.6], ['gossip', 0.85],
    ['celebrity', 0.75], ['celebrities', 0.75], ['tiktok', 0.75], ['tiktoks', 0.85], ['compilation', 0.55],
    ['fails', 0.75], ['meme', 0.8], ['memes', 0.85], ['mukbang', 0.9], ['asmr', 0.7], ['viral', 0.45],
    ['influencer', 0.55], ['reality show', 0.85], ['love island', 0.9], ['talk show', 0.75],
    ['late night show', 0.8], ['magic trick', 0.6], ['celebrity news', 0.9], ['entertainment news', 0.9],
    ['kids react', 0.8], ['documentary reaction', 0.8],
  ],
  channels: ['mrbeast', 'dude perfect', 'smosh', 'jubilee', 'the try guys', 'sidemen', 'ksi', 'logan paul'],
  exclude: [],
};

// ---------------------------------------------------------------- restricted (never approvable)

const ROMANCE: CategoryDefinition<'romance'> = {
  id: 'romance',
  label: 'Romance & dating',
  description: 'Dating, flirting, relationships and romantic content.',
  terms: [
    ['dating', 0.85], ['date night', 0.7], ['boyfriend', 0.75], ['girlfriend', 0.75], ['crush', 0.6],
    ['romance', 0.8], ['romantic', 0.75], ['kiss', 0.6], ['kissing', 0.75], ['love story', 0.6],
    ['relationship advice', 0.85], ['flirt', 0.85], ['flirting', 0.85], ['pickup lines', 0.9], ['couple', 0.5],
    ['couples', 0.55], ['honeymoon', 0.75], ['first date', 0.85], ['tinder', 0.85], ['breakup', 0.6],
    ['how to flirt', 0.95],
  ],
  channels: [],
  exclude: [],
};

/**
 * Adds the Bengali and Banglish terms from bangla.ts to a definition. A term the definition
 * already lists keeps its English-file weight.
 */
function withBangla<T extends CategoryDefinition>(def: T): T {
  const local: LocalTerms | undefined = (BANGLA_TERMS as Readonly<Record<string, LocalTerms>>)[def.id];
  if (!local) return def;
  const known = new Set(def.terms.map(([term]) => term));
  return {
    ...def,
    terms: [...def.terms, ...(local.terms ?? []).filter(([term]) => !known.has(term))],
    channels: [...def.channels, ...(local.channels ?? []).filter((c) => !def.channels.includes(c))],
    exclude: [...def.exclude, ...(local.exclude ?? []).filter((x) => !def.exclude.includes(x))],
  };
}

// Order is the settings order. The dashboard and popup show categories by CATEGORY_GROUPS.
export const APPROVABLE_CATEGORIES = [
  withBangla(KIDS), withBangla(ISLAMIC), withBangla(NEWS), withBangla(TRAVEL), withBangla(TECHNOLOGY),
  withBangla(EDUCATION), withBangla(SCIENCE), withBangla(DOCUMENTARIES), withBangla(SPORTS),
  withBangla(PROGRAMMING), withBangla(HISTORY), withBangla(CARTOONS), withBangla(ANIMATION), withBangla(MOVIES),
  withBangla(MUSIC), withBangla(COMEDY), withBangla(GAMING), withBangla(ENTERTAINMENT), withBangla(FITNESS),
  withBangla(HEALTH), withBangla(COOKING), withBangla(NATURE), withBangla(CRAFTS), withBangla(HOME),
  withBangla(CARS), withBangla(FINANCE), withBangla(FASHION),
] as const satisfies readonly ApprovableDefinition[];

export const RESTRICTED_CATEGORIES = [withBangla(ROMANCE)] as const satisfies readonly CategoryDefinition[];

// Ids are derived from the definitions, so adding a category is a single edit above.
export type ApprovableCategoryId = (typeof APPROVABLE_CATEGORIES)[number]['id'];
export const APPROVABLE_CATEGORY_IDS: readonly ApprovableCategoryId[] = APPROVABLE_CATEGORIES.map((c) => c.id);

export type RestrictedCategoryId = (typeof RESTRICTED_CATEGORIES)[number]['id'];
export const RESTRICTED_CATEGORY_IDS: readonly RestrictedCategoryId[] = RESTRICTED_CATEGORIES.map((c) => c.id);

export type CategoryId = ApprovableCategoryId | RestrictedCategoryId;
export const ALL_CATEGORY_IDS: readonly CategoryId[] = [...APPROVABLE_CATEGORY_IDS, ...RESTRICTED_CATEGORY_IDS];

const ALL_DEFINITIONS: readonly CategoryDefinition[] = [...APPROVABLE_CATEGORIES, ...RESTRICTED_CATEGORIES];

/** Symmetric closure of every `related` list. */
const RELATED = new Map<string, Set<string>>();
function link(a: string, b: string): void {
  const set = RELATED.get(a) ?? new Set<string>();
  set.add(b);
  RELATED.set(a, set);
}
for (const def of APPROVABLE_CATEGORIES) {
  for (const other of def.related) {
    if (other === def.id) continue;
    link(def.id, other);
    link(other, def.id);
  }
}

/** True when two categories overlap enough that one must not compete with the other. */
export function areRelated(a: string, b: string): boolean {
  return RELATED.get(a)?.has(b) ?? false;
}

/** Related approvable categories of `id`, in settings order. */
export function relatedCategories(id: string): ApprovableCategoryId[] {
  return APPROVABLE_CATEGORY_IDS.filter((other) => areRelated(id, other));
}

export function categoriesInGroup(group: CategoryGroupId): ApprovableDefinition<ApprovableCategoryId>[] {
  return APPROVABLE_CATEGORIES.filter((c) => c.group === group);
}

export function getCategoryDefinition(id: CategoryId): CategoryDefinition {
  const def = ALL_DEFINITIONS.find((d) => d.id === id);
  if (!def) throw new Error(`Unknown category: ${id}`);
  return def;
}

export function categoryLabel(id: string): string {
  return ALL_DEFINITIONS.find((d) => d.id === id)?.label ?? 'Uncategorized';
}

export function isApprovableCategory(id: string): id is ApprovableCategoryId {
  return (APPROVABLE_CATEGORY_IDS as readonly string[]).includes(id);
}

export function isCategoryId(id: string): id is CategoryId {
  return (ALL_CATEGORY_IDS as readonly string[]).includes(id);
}
