/**
 * Category taxonomy.
 *
 * - Approvable categories can be enabled by the user. To add one, append an entry to
 *   APPROVABLE_CATEGORIES (new categories start disabled for existing users).
 * - Restricted categories are never approvable. They exist so the engine can recognise
 *   "this is clearly gaming / entertainment / music" and compete against weak approvable
 *   matches instead of guessing.
 *
 * Term weights are 0..1. Roughly: 0.9 = decisive on its own, 0.6 = strong hint,
 * 0.3 = weak hint that needs corroboration. Matching is token-based (whole words and
 * phrases), case- and accent-insensitive.
 */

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

const KIDS: CategoryDefinition<'kids'> = {
  id: 'kids',
  label: 'Kids',
  description: 'Nursery rhymes, learning for young children, kids stories and cartoons for children.',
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

const ISLAMIC: CategoryDefinition<'islamic'> = {
  id: 'islamic',
  label: 'Islamic',
  description: 'Quran recitation, tafsir, hadith, lectures, nasheeds and Islamic reminders.',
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

const NEWS: CategoryDefinition<'news'> = {
  id: 'news',
  label: 'News',
  description: 'News bulletins, current affairs, press conferences and reporting.',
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

const TRAVEL: CategoryDefinition<'travel'> = {
  id: 'travel',
  label: 'Travel',
  description: 'Destinations, travel guides, walking tours, journeys and exploration.',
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

const TECHNOLOGY: CategoryDefinition<'technology'> = {
  id: 'technology',
  label: 'Technology',
  description: 'Gadgets, software, programming, computing and engineering.',
  terms: [
    ['technology', 0.85], ['tech', 0.6], ['unboxing', 0.6], ['smartphone', 0.8], ['iphone', 0.7],
    ['android', 0.65], ['laptop', 0.7], ['macbook', 0.75], ['ipad', 0.65], ['gadget', 0.75], ['gadgets', 0.75],
    ['hands on', 0.4], ['specs', 0.5], ['benchmark', 0.65], ['programming', 0.9], ['coding', 0.85],
    ['javascript', 0.92], ['typescript', 0.92], ['python tutorial', 0.92], ['software', 0.7], ['hardware', 0.65],
    ['developer', 0.6], ['web development', 0.92], ['artificial intelligence', 0.85], ['ai', 0.5],
    ['machine learning', 0.9], ['computer', 0.6], ['computers', 0.6], ['pc build', 0.75], ['cpu', 0.7],
    ['gpu', 0.65], ['nvidia', 0.6], ['linux', 0.85], ['windows 11', 0.75], ['macos', 0.8], ['ios', 0.55],
    ['electronics', 0.75], ['arduino', 0.92], ['raspberry pi', 0.92], ['robotics', 0.8], ['robot', 0.5],
    ['3d printing', 0.85], ['smart home', 0.7], ['cybersecurity', 0.9], ['cloud computing', 0.9],
    ['review', 0.25], ['tutorial', 0.25], ['engineering', 0.5], ['chip', 0.35], ['semiconductor', 0.85],
    ['data science', 0.85], ['algorithm', 0.7], ['algorithms', 0.7], ['react js', 0.9], ['open source', 0.75],
  ],
  channels: [
    'marques brownlee', '@mkbhd', 'linus tech tips', 'the verge', 'unbox therapy', 'mrwhosetheboss', 'dave2d',
    'fireship', 'freecodecamp.org', 'computerphile', 'two minute papers', 'jeff geerling', 'traversy media',
    'web dev simplified', 'cnet', 'engadget', 'jerryrigeverything', 'techlinked', 'gamers nexus', 'ibm technology',
    'google for developers', 'microsoft developer', 'apple', 'samsung', 'the coding train', 'ben eater',
  ],
  exclude: ['tech house', 'tech n9ne'],
};

const EDUCATION: CategoryDefinition<'education'> = {
  id: 'education',
  label: 'Education',
  description: 'Lessons, lectures, courses, tutorials and explainers.',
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

const SCIENCE: CategoryDefinition<'science'> = {
  id: 'science',
  label: 'Science',
  description: 'Physics, chemistry, biology, space, nature and research.',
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

const DOCUMENTARIES: CategoryDefinition<'documentaries'> = {
  id: 'documentaries',
  label: 'Documentaries',
  description: 'Documentary films and series about nature, history, people and places.',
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

const SPORTS: CategoryDefinition<'sports'> = {
  id: 'sports',
  label: 'Sports',
  description: 'Matches, highlights, athletes and competitions.',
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

// ---------------------------------------------------------------- restricted (never approvable)

const ENTERTAINMENT: CategoryDefinition<'entertainment'> = {
  id: 'entertainment',
  label: 'Entertainment',
  description: 'Pranks, reactions, memes, celebrity, movies and general entertainment.',
  terms: [
    ['prank', 0.9], ['pranks', 0.9], ['challenge', 0.45], ['reaction', 0.75], ['reacts', 0.8], ['react to', 0.75],
    ['reacting to', 0.8], ['funny', 0.6], ['funniest', 0.7], ['comedy', 0.85], ['stand up', 0.6], ['standup', 0.7],
    ['sketch', 0.4], ['meme', 0.8], ['memes', 0.85], ['try not to laugh', 0.95], ['vlog', 0.4], ['daily vlog', 0.75],
    ['family vlog', 0.75], ['storytime', 0.6], ['drama', 0.6], ['gossip', 0.85], ['celebrity', 0.75],
    ['celebrities', 0.75], ['hollywood', 0.6], ['bollywood', 0.75], ['movie', 0.55], ['movies', 0.55],
    ['trailer', 0.7], ['official trailer', 0.9], ['teaser', 0.6], ['episode', 0.45], ['season', 0.25],
    ['netflix', 0.7], ['tv show', 0.75], ['sitcom', 0.85], ['anime', 0.75], ['tiktok', 0.75], ['tiktoks', 0.85],
    ['compilation', 0.55], ['fails', 0.75], ['roast', 0.7], ['mukbang', 0.9], ['asmr', 0.7], ['viral', 0.45],
    ['influencer', 0.55], ['reality show', 0.85], ['love island', 0.9], ['skit', 0.75], ['skits', 0.8],
    ['parody', 0.7], ['magic trick', 0.6], ['celebrity news', 0.9], ['entertainment news', 0.9], ['kids react', 0.8],
    ['science fiction', 0.6], ['sci fi', 0.6], ['mockumentary', 0.8], ['documentary reaction', 0.8],
  ],
  channels: ['mrbeast', 'dude perfect', 'smosh', 'jubilee', 'the try guys', 'sidemen', 'ksi', 'logan paul'],
  exclude: [],
};

const GAMING: CategoryDefinition<'gaming'> = {
  id: 'gaming',
  label: 'Gaming',
  description: 'Video games, gameplay, streamers and esports.',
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
  ],
  channels: ['ign', 'gamespot', 'markiplier', 'pewdiepie', 'jacksepticeye', 'dream', 'technoblade', 'ninja'],
  exclude: [],
};

const MUSIC: CategoryDefinition<'music'> = {
  id: 'music',
  label: 'Music',
  description: 'Music videos, songs, concerts and audio tracks.',
  terms: [
    ['official music video', 0.97], ['music video', 0.92], ['official video', 0.6], ['official audio', 0.92],
    ['lyric video', 0.92], ['lyrics', 0.75], ['song', 0.55], ['songs', 0.5], ['album', 0.65], ['remix', 0.85],
    ['ft', 0.45], ['feat', 0.55], ['featuring', 0.4], ['acoustic', 0.5], ['live performance', 0.6],
    ['concert', 0.65], ['dj', 0.7], ['rap', 0.7], ['hip hop', 0.65], ['kpop', 0.75], ['k pop', 0.75],
    ['edm', 0.8], ['lofi', 0.75], ['lo fi', 0.75], ['karaoke', 0.8], ['singing', 0.5], ['singer', 0.55],
    ['bass boosted', 0.92], ['slowed reverb', 0.92], ['slowed and reverb', 0.92], ['nightcore', 0.92],
    ['mv', 0.7], ['tech house', 0.85], ['beats', 0.4], ['playlist', 0.3], ['instrumental', 0.55],
  ],
  channels: ['vevo', 't-series', 'hybe labels', 'sony music india', 'zee music company', 'spinnin records'],
  exclude: [],
};

const ROMANCE: CategoryDefinition<'romance'> = {
  id: 'romance',
  label: 'Romance & dating',
  description: 'Dating, relationships and romantic content.',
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

const FASHION: CategoryDefinition<'fashion'> = {
  id: 'fashion',
  label: 'Fashion & beauty',
  description: 'Makeup, hauls, outfits and fashion shows.',
  terms: [
    ['makeup', 0.85], ['make up', 0.6], ['makeup tutorial', 0.95], ['haul', 0.75], ['try on', 0.8],
    ['outfit', 0.7], ['outfits', 0.7], ['ootd', 0.9], ['fashion', 0.75], ['lookbook', 0.9], ['skincare', 0.8],
    ['beauty', 0.55], ['nails', 0.5], ['hairstyle', 0.65], ['grwm', 0.9], ['get ready with me', 0.9],
    ['runway', 0.6], ['fashion show', 0.85], ['model', 0.3],
  ],
  channels: [],
  exclude: [],
};

export const APPROVABLE_CATEGORIES = [
  KIDS, ISLAMIC, NEWS, TRAVEL, TECHNOLOGY, EDUCATION, SCIENCE, DOCUMENTARIES, SPORTS,
] as const satisfies readonly CategoryDefinition[];

export const RESTRICTED_CATEGORIES = [
  ENTERTAINMENT, GAMING, MUSIC, ROMANCE, FASHION,
] as const satisfies readonly CategoryDefinition[];

// Ids are derived from the definitions, so adding a category is a single edit above.
export type ApprovableCategoryId = (typeof APPROVABLE_CATEGORIES)[number]['id'];
export const APPROVABLE_CATEGORY_IDS: readonly ApprovableCategoryId[] = APPROVABLE_CATEGORIES.map((c) => c.id);

export type RestrictedCategoryId = (typeof RESTRICTED_CATEGORIES)[number]['id'];
export const RESTRICTED_CATEGORY_IDS: readonly RestrictedCategoryId[] = RESTRICTED_CATEGORIES.map((c) => c.id);

export type CategoryId = ApprovableCategoryId | RestrictedCategoryId;
export const ALL_CATEGORY_IDS: readonly CategoryId[] = [...APPROVABLE_CATEGORY_IDS, ...RESTRICTED_CATEGORY_IDS];

const ALL_DEFINITIONS: readonly CategoryDefinition[] = [...APPROVABLE_CATEGORIES, ...RESTRICTED_CATEGORIES];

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
