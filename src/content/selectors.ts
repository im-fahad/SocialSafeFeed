/**
 * YouTube DOM vocabulary in one place. YouTube changes its markup often; when it does, this
 * file (and video-extractor.ts) is what needs updating. Unknown markup fails closed: the
 * stylesheet hides every listed item until it is explicitly marked allowed, and hides
 * unrecognised children of the main feed containers.
 */

/** Renderers that represent one video (or one Short). Outermost match is the unit we filter. */
export const VIDEO_ITEM_TAGS = [
  'ytd-rich-item-renderer', // home, subscriptions, channel grids (wraps the lockups below)
  'ytd-video-renderer', // search results, channel lists
  'ytd-grid-video-renderer', // older channel grids
  'ytd-compact-video-renderer', // watch-page sidebar (older layout)
  'yt-lockup-view-model', // newer lockup used in sidebar, home and search
  'ytd-playlist-video-renderer', // playlist page rows
  'ytd-playlist-panel-video-renderer', // playlist panel on the watch page
  'ytd-reel-item-renderer', // Shorts shelves (older)
  'ytm-shorts-lockup-view-model', // Shorts shelves (newer)
  'ytm-shorts-lockup-view-model-v2',
  'ytd-notification-renderer', // notifications menu
] as const;

/** Renderers that are not a single video (playlists, mixes, channels, posts). Always hidden. */
export const UNSUPPORTED_ITEM_TAGS = [
  'ytd-playlist-renderer',
  'ytd-compact-playlist-renderer',
  'ytd-grid-playlist-renderer',
  'ytd-radio-renderer',
  'ytd-compact-radio-renderer',
  'ytd-channel-renderer',
  'ytd-grid-channel-renderer',
  'ytd-movie-renderer',
  'ytd-compact-movie-renderer',
  'ytd-post-renderer',
  'ytd-backstage-post-thread-renderer',
  'ytd-universal-watch-card-renderer',
  'ytd-promoted-video-renderer',
] as const;

export const ITEM_TAGS = [...VIDEO_ITEM_TAGS, ...UNSUPPORTED_ITEM_TAGS] as const;

/** Advertising slots. Hidden whenever filtering is on. */
export const AD_SELECTORS = [
  'ytd-ad-slot-renderer',
  'ytd-in-feed-ad-layout-renderer',
  'ytd-display-ad-renderer',
  'ytd-promoted-sparkles-web-renderer',
  'ytd-promoted-sparkles-text-search-renderer',
  'ytd-search-pyv-renderer',
  'ytd-banner-promo-renderer',
  'ytd-statement-banner-renderer',
  'ytd-player-legacy-desktop-watch-ads-renderer',
  'ytd-companion-slot-renderer',
  'ytd-action-companion-ad-renderer',
  'ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-ads"]',
  '#masthead-ad',
  '#player-ads',
] as const;

/** Containers that should disappear when none of their items is allowed. */
export const SHELF_SELECTORS = [
  'ytd-rich-shelf-renderer',
  'ytd-rich-section-renderer',
  'ytd-reel-shelf-renderer',
  'ytd-shelf-renderer',
  'ytd-horizontal-card-list-renderer',
  'ytd-vertical-list-renderer',
  'grid-shelf-view-model',
  'yt-horizontal-list-renderer',
] as const;

/**
 * Feed containers whose children must be one of the known item kinds. Any other child (a new
 * renderer YouTube introduces later) is hidden rather than shown unchecked.
 */
export const STRICT_CONTAINERS: readonly { container: string; allowedChildren: readonly string[] }[] = [
  {
    container: 'ytd-rich-grid-renderer > #contents',
    allowedChildren: ['ytd-rich-item-renderer', 'ytd-rich-section-renderer', 'ytd-continuation-item-renderer'],
  },
  {
    container: 'ytd-search ytd-item-section-renderer > #contents',
    allowedChildren: [
      ...ITEM_TAGS,
      ...SHELF_SELECTORS,
      'ytd-continuation-item-renderer',
      'ytd-message-renderer',
      'ytd-background-promo-renderer',
      'ytd-showing-results-for-renderer',
      'ytd-did-you-mean-renderer',
    ],
  },
  {
    container: 'ytd-watch-next-secondary-results-renderer ytd-item-section-renderer > #contents',
    allowedChildren: [...ITEM_TAGS, 'ytd-continuation-item-renderer'],
  },
];

/** Player overlays that show other videos (end screens, pause suggestions, autoplay card). */
export const PLAYER_SUGGESTION_SELECTORS = [
  '.ytp-ce-element',
  '.ytp-endscreen-content',
  '.html5-endscreen',
  '.ytp-pause-overlay',
  '.ytp-autonav-endscreen-countdown-overlay',
  '.ytp-autonav-endscreen-upnext-container',
  '.ytp-suggestion-set',
  '.ytp-videowall-still',
  '.ytp-fullscreen-grid',
  '.ytp-fullscreen-grid-stills-container',
  '.ytp-modern-videowall-still',
] as const;

/** What the watch guard hides until the current video is allowed. */
export const WATCH_GUARDED_SELECTORS = [
  'ytd-watch-flexy #player',
  'ytd-watch-flexy #player-full-bleed-container',
  'ytd-watch-flexy #full-bleed-container',
  'ytd-watch-flexy ytd-watch-metadata',
  'ytd-watch-flexy #below ytd-comments',
  'ytd-watch-flexy #description',
  'ytd-shorts ytd-reel-video-renderer',
  'ytd-shorts .reel-video-in-sequence-new',
] as const;

/**
 * Shorts player (2026 layout): one slot per Short in the scroller. YouTube moves the single
 * ytd-reel-video-renderer into the active slot; the other slots show thumbnails of Shorts that
 * have not been checked yet, so they stay hidden.
 */
export const SHORTS_SLOT_SELECTOR = 'ytd-shorts .reel-video-in-sequence-new';
export const SHORTS_ACTIVE_MARKER = 'ytd-reel-video-renderer';

/** YouTube's own "Next video" button in the Shorts player. */
export const SHORTS_NEXT_BUTTON_SELECTOR = 'ytd-shorts #navigation-button-down button';

/** The main player's video element, which the guard resumes once the video is allowed. */
export const MAIN_VIDEO_SELECTORS = {
  shorts: 'ytd-shorts video.html5-main-video',
  watch: 'ytd-watch-flexy video.html5-main-video',
} as const;

/** Shorts entry points hidden when Shorts are blocked entirely. */
export const SHORTS_SELECTORS = [
  'ytd-reel-shelf-renderer',
  'ytd-rich-shelf-renderer[is-shorts]',
  'ytd-rich-section-renderer:has(ytd-rich-shelf-renderer[is-shorts])',
  'ytd-rich-section-renderer:has(ytm-shorts-lockup-view-model, ytm-shorts-lockup-view-model-v2)',
  'grid-shelf-view-model:has(ytm-shorts-lockup-view-model, ytm-shorts-lockup-view-model-v2)',
  'ytd-guide-entry-renderer:has(a[title="Shorts"])',
  'ytd-mini-guide-entry-renderer[aria-label="Shorts"]',
  'yt-tab-shape[tab-title="Shorts"]',
  'ytd-shorts',
] as const;

export const SHORTS_ITEM_TAGS = new Set<string>([
  'ytd-reel-item-renderer',
  'ytm-shorts-lockup-view-model',
  'ytm-shorts-lockup-view-model-v2',
]);

/** Item tags whose links legitimately carry a playlist (list=) parameter for a single video. */
export const PLAYLIST_CONTEXT_TAGS = new Set<string>(['ytd-playlist-video-renderer', 'ytd-playlist-panel-video-renderer']);

export const ITEM_SELECTOR = ITEM_TAGS.join(',');
export const UNSUPPORTED_SELECTOR = UNSUPPORTED_ITEM_TAGS.join(',');
export const VIDEO_LINK_SELECTOR = 'a[href*="/watch?"], a[href^="/shorts/"], a[href*="youtube.com/shorts/"]';
