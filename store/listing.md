# Chrome Web Store listing

Text and answers for the Chrome Web Store Developer Dashboard, in the order the dashboard asks for them. Copy each block as it is. Everything here matches the [privacy policy](../docs/privacy.md); if the extension changes what it reads, stores or sends, update both.

Upload: `npm run package` writes `release/social-safe-feed-<version>.zip`.

Visibility for the first release: **Unlisted**. Share the link with a few parents, then make it public.

---

## Store listing tab

**Name** (from the manifest): Social Safe Feed

**Summary** (from the manifest description, 128 of 132 characters):

```
Strict allowlist video filter for YouTube, Facebook, Instagram, TikTok and sites you choose: only approved categories are shown.
```

**Category:** Well-being (under Lifestyle)

**Language:** English

**Description:**

```
Social Safe Feed shows only the videos you approve.

Most filters try to block bad videos one by one. Social Safe Feed works the other way round: you choose the kinds of videos that may be shown, and everything else stays hidden. Each video is checked before it appears, so nothing flashes on screen first.

HOW IT WORKS
• Choose from 27 categories, such as Kids, Cartoons, Education, Science, Programming, Islamic, News, Sports, Cooking and Nature.
• On YouTube, every video on the home page, in search, subscriptions, recommendations, channel pages, playlists and Shorts is checked. Only videos that clearly belong to an approved category are shown.
• Anything unknown or unclear stays hidden. If a check fails, the video stays hidden too.
• Safety checks always come first. Adult, sexual and suggestive titles and thumbnails are hidden even from channels you approved. You can also hide dance videos and music videos.
• Shorts that are not approved are skipped, so the next approved one plays.

MORE THAN YOUTUBE (each is off until you turn it on)
• Facebook: Watch, reels and videos in your feed.
• Instagram: Reels, the Reels tab and posts.
• TikTok (website): the For You feed, Explore, profiles and video pages.
• Other websites you add: their videos are hidden, and embedded YouTube videos are checked.
Chrome asks for access to each site only when you turn it on.

FOR PARENTS
• Quick setup with ready-made profiles: young child, child, teenager, and adult with a halal focus.
• Ready-made channel packs, such as science, nature, programming and Islamic learning.
• A parent PIN locks the settings. "Show once" lets one hidden video play without changing any rule.
• Time limits: a daily limit, bedtime, and a daily cap on Shorts and reels.
• One profile per child, and a weekly report.
• YouTube Restricted Mode is turned on as an extra layer.
• Optional Chrome policy files that stop Incognito and Guest windows from getting around the filter.

BANGLA
The interface is in English or Bangla (বাংলা), and the word lists understand Bangla and Banglish titles.

PRIVATE BY DESIGN
• Videos and thumbnails are checked on your computer. No sign-in, no analytics, no tracking.
• Nothing about what you watch is sent to the developer.
• Optional AI review: Chrome's built-in AI on your device, or Claude by Anthropic with your own API key. Claude is used only after you agree, and only receives the title, channel and part of the description of some YouTube videos.
Privacy policy: https://im-fahad.github.io/SocialSafeFeed/privacy.html

GOOD TO KNOW
• No filter is perfect. Social Safe Feed hides anything it is unsure about, so some good videos stay hidden too. Approving channels and adding words to a category helps.
• Facebook, Instagram and TikTok show little about each video, so more of their videos stay hidden.
• It works in Chrome on a computer. The Facebook, Instagram, TikTok and YouTube phone apps are not covered.

Social Safe Feed is not affiliated with, endorsed by or sponsored by YouTube, Google, Meta, Facebook, Instagram or TikTok.
```

**Graphic assets:**

| Field                      | File                                                                     |
| -------------------------- | ------------------------------------------------------------------------ |
| Store icon (128×128)       | `dist/icons/icon-128.png` (made by `npm run build`; also in the package) |
| Screenshot 1               | `store/screenshots/1-quick-setup.png` (1280×800)                         |
| Screenshot 2               | `store/screenshots/2-categories.png`                                     |
| Screenshot 3               | `store/screenshots/3-websites.png`                                       |
| Screenshot 4               | `store/screenshots/4-time-limits.png`                                    |
| Screenshot 5               | `store/screenshots/5-bangla.png`                                         |
| Small promo tile (440×280) | `store/promo-small-440x280.png`                                          |
| Marquee (1400×560)         | Not needed. It is only used if Google features the extension             |

The screenshots show only the extension's own pages, not YouTube or other sites, so no one else's videos or trademarks appear in them.

**Official URL / Homepage URL:** `https://im-fahad.github.io/SocialSafeFeed/`

**Support URL:** `https://github.com/im-fahad/SocialSafeFeed/issues`

---

## Privacy tab

### Single purpose

```
Social Safe Feed has one purpose: to show only the videos a parent approves, on the video sites the user chooses (YouTube, and optionally Facebook, Instagram, TikTok and other websites), and to hide every other video. Every feature serves that purpose: categories, channel rules and safety checks decide what may be shown; the parent PIN, time limits and profiles control who can change that and when; the history and weekly report show what was shown and hidden.
```

### Permission justifications

**storage**

```
Saves the user's settings (approved categories, approved and blocked channels, keyword rules, websites to filter, time limits, profiles), a salted hash of the parent PIN, statistics, time used, and the short filtering history, on this computer only. Nothing is synced or sent anywhere.
```

**scripting**

```
Registers the filtering scripts for Facebook, Instagram, TikTok and websites the user adds, only after the user turns that site on and Chrome grants access to it. The scripts are unregistered when the site is turned off. This permission gives no access to any site by itself.
```

**declarativeNetRequestWithHostAccess**

```
Adds the YouTube-Restrict header to requests to www.youtube.com (and www.youtube-nocookie.com once the user adds a website), so YouTube's own Restricted Mode applies as an extra layer under the allowlist. The header carries only the level (Strict or Moderate). No other request is changed, and it works only on hosts the extension already has access to.
```

**Host permissions**

```
Required:
- https://www.youtube.com/* : the core feature. Every video on YouTube is hidden until it is checked, and only videos in approved categories are shown. When a video is opened directly, its title is looked up through YouTube's public oEmbed endpoint, without cookies.
- https://i.ytimg.com/* : downloads the YouTube thumbnails the page already shows (without cookies), so they can be checked on the device for adult or suggestive images.

Optional, requested only when the user turns the feature on, and removed when it is turned off:
- www.facebook.com, web.facebook.com, www.instagram.com, www.tiktok.com and their image servers (*.fbcdn.net, *.cdninstagram.com, *.tiktokcdn.com, *.tiktokcdn-us.com): filter videos on those sites and check their thumbnails on the device.
- api.anthropic.com: optional AI review with Claude, only after the parent reads what is sent and agrees in the extension, using their own API key.
- https://*/* : listed only so the user can add any website to filter. The extension asks for one site at a time (the site the user typed, and its subdomains), never for all sites.
```

### Remote code

**Are you using remote code?** No.

```
All JavaScript is in the package, including TensorFlow.js. The image model (NSFWJS MobileNetV2, MIT licence) is also in the package (models/nsfw-mobilenet-v2): its weights are data, loaded from the package, and the build checks them against fixed SHA-256 hashes. The extension's content security policy is script-src 'self'.
```

### Data usage

Chrome requires data to be disclosed even when it never leaves the device. Tick these:

| Category                            | Tick | Why                                                                                                                                                                                                                    |
| ----------------------------------- | ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Personally identifiable information | Yes  | A parent can type a profile name, such as a child's first name. It stays on the device                                                                                                                                 |
| Health information                  | No   |                                                                                                                                                                                                                        |
| Financial and payment information   | No   |                                                                                                                                                                                                                        |
| Authentication information          | Yes  | The parent PIN (kept only as a salted hash, on the device) and, if Claude is turned on, the parent's Anthropic API key (sent only to Anthropic)                                                                        |
| Personal communications             | No   |                                                                                                                                                                                                                        |
| Location                            | No   |                                                                                                                                                                                                                        |
| Web history                         | Yes  | The filtering history keeps the IDs and titles of videos that appeared on filtered pages, for 7 days by default                                                                                                        |
| User activity                       | Yes  | Time limits count watching time and the number of Shorts and reels per day                                                                                                                                             |
| Website content                     | Yes  | Titles, captions, channel names, descriptions and thumbnails are read to decide what is shown. With Claude turned on, the title, channel name and part of the description of some YouTube videos are sent to Anthropic |

Tick all three statements:

- I do not sell or transfer user data to third parties, outside of the approved use cases.
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

Sending data to Anthropic is an approved use: the parent turns it on, after a clear explanation in the extension and their explicit consent, and it serves the single purpose.

**Privacy policy URL:** `https://im-fahad.github.io/SocialSafeFeed/privacy.html`

---

## Distribution tab

- **Visibility:** Unlisted for the first release.
- **Regions:** All regions.

## Test instructions for the reviewer (optional field)

```
No account or sign-in is needed.
1. After install, a Quick setup page opens. Pick a profile and press Apply (or Skip setup).
2. Open https://www.youtube.com. Videos appear only after they are checked; only videos in approved categories are shown. Unapproved Shorts are skipped.
3. Settings: click the toolbar icon, then "Open settings". No parent PIN is set by default.
4. Facebook, Instagram and TikTok are off by default. Turn them on under Settings → Websites; Chrome asks for access to each.
5. Claude review is optional, off by default, and needs your own Anthropic API key. It is not needed to test the extension.
```
