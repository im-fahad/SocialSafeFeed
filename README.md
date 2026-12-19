# Social Safe Feed

(First called YouTube Safe Feed.) A Chrome extension (Manifest V3) that turns YouTube into a strict allowlist. It shows a video only after the extension has checked it and placed it in a category you approved. Anything it cannot classify confidently is hidden.

You can also turn it on for Facebook (Watch, reels and videos in the feed), Instagram (Reels and posts), TikTok (the website, not the app) and other websites you add. See [Facebook, Instagram, TikTok and other websites](#facebook-instagram-tiktok-and-other-websites).

A parent PIN locks the settings, and a parent can let one hidden video play without changing any rule. See [Parent PIN and protection](#parent-pin-and-protection).

| Result of the check                                                    | What you see |
| ---------------------------------------------------------------------- | ------------ |
| Approved category, no safety risk                                      | Shown        |
| Not approved, unknown, ambiguous, risky, check failed, check timed out | Hidden       |

The extension filters:

- Home
- Search
- Subscriptions
- Watch-page recommendations
- Channel pages
- Playlists
- Notifications
- Shorts (in the feed and in the Shorts player)
- End screens and pause overlays

Ads are hidden while filtering is on.

YouTube's own **Restricted Mode** is also forced on (Strict by default), as an extra layer under the allowlist. See [YouTube Restricted Mode](#youtube-restricted-mode).

The interface is in English or Bangla (বাংলা), and the word lists cover Bangla and Banglish titles. See [Bangla](#bangla).

## Install

You need Node.js 22.12 or newer and Chrome 120 or newer.

```sh
npm install
npm run build
```

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the `dist/` folder.
4. The setup wizard opens. Choose who uses this browser and which channel packs to add, then reload any open YouTube tabs. See [Quick setup](#quick-setup).

`npm run package` runs every check and writes `release/social-safe-feed-<version>.zip`. You can upload that file to the Chrome Web Store, or keep it as a backup.

After you change the code, run `npm run build` (or keep `npm run dev` running). Then click the reload icon on the extension's card in `chrome://extensions`. Open YouTube tabs show a "reload this page" notice until you reload them.

## Using it

**Popup** (toolbar icon):

- Turn filtering on or off.
- Unlock with the parent PIN, when one is set. While locked, the controls are greyed out.
- See the strictness level.
- Switch categories (grouped by section) and the Shorts mode. With all 27 categories listed, the popup scrolls.
- See shown, hidden and checking counts for this tab, plus today's totals.
- Open the settings page.

**Settings page:**

| Page              | What it does                                                                                                                                                            |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Overview          | Totals, items hidden today, the last 7 days (chart and table), category distribution, recent activity. Also opens [Quick setup](#quick-setup)                           |
| Weekly report     | The last 7 days for a parent: time, Shorts and reels, shown and hidden, topics, hidden reasons and channels. Printable. See [Weekly report](#weekly-report)              |
| Categories        | 27 categories in seven sections, with "Approve all" and "Turn all off" per section, plus extra words per category. See [Categories](#categories)                     |
| Approved channels | Channels that count towards a chosen category, plus ready-made channel packs. **Approval never skips the safety checks**. See [Channel packs](#channel-packs)          |
| Blocked channels  | Channels that are always hidden                                                                                                                                         |
| Keyword rules     | Blocked words and phrases, allowed words, and extra words per category                                                                                                  |
| History           | Each checked video with its decision and reason. You can approve or block the channel from here                                                                         |
| Filtering         | Strictness (standard, strict, maximum); music and dance filters; thumbnail check and image model; Shorts mode; YouTube Restricted Mode; re-check all videos; reset                      |
| Time limits       | Daily time limit, bedtime, and a daily cap on Shorts and reels, with today's usage. See [Time limits](#time-limits)                                                    |
| Profiles          | One set of rules and time limits per child, switched with the parent PIN. See [Profiles](#profiles)                                                                     |
| Websites          | Turn Facebook, Instagram and TikTok filtering on or off; add or remove other websites to filter. See [Facebook, Instagram, TikTok and other websites](#facebook-instagram-tiktok-and-other-websites) |
| Lock & protection | Set, change or remove the parent PIN; how long it stays unlocked; Chrome policy files. See [Parent PIN and protection](#parent-pin-and-protection)                      |
| Privacy & AI      | History retention, export and import settings, delete data, optional AI review                                                                                          |

**Shorts:** the choices are "Allow approved Shorts only" (the default) or "Block all Shorts". Shorts go through the same checks as ordinary videos. In the Shorts player, a Short that is not approved is skipped: the extension presses YouTube's "Next video" button for you, and the skipped Short is never shown. If 20 Shorts in a row are not approved, or the next Short cannot be reached, it stops and shows a message instead.

## Quick setup

The setup wizard opens when the extension is installed. Run it again from the Overview page with **Quick setup**. Until it is finished or dismissed, the Overview page offers it at the top. Like every settings page, it needs the parent PIN when one is set.

1. **Who uses this browser?** Pick a profile:

   | Profile             | Categories                                                                                         | Strictness | Shorts        | Restricted Mode | Suggested packs                         |
   | ------------------- | -------------------------------------------------------------------------------------------------- | ---------- | ------------- | --------------- | --------------------------------------- |
   | Young child (under 8) | Kids, Cartoons, Education, Science, Nature                                                       | Maximum    | Block all     | Strict          | Young children                          |
   | Child (8–12)        | Kids, Cartoons, Animation, Education, Science, Technology, Programming, History, Nature, Documentaries, Sports, Arts & crafts, Cooking | Strict | Block all | Strict | Science & curiosity, Nature & documentaries |
   | Teenager (13–17)    | Learning, News, Documentaries, Sports, Fitness, Health, Nature, Travel, Cooking, Arts & crafts, Cars, Animation | Strict | Approved only | Strict   | Science & curiosity, Programming, Nature & documentaries |
   | Adult, halal focus  | Islamic, Learning, News, Documentaries, Nature, Travel, Cooking, Health, Fitness, Sports, Home & garden, Cars, Arts & crafts | Strict | Approved only | Moderate | Islamic learning, Science & curiosity, Nature & documentaries |

   In the table, "Learning" means all six Learning categories: Education, Science, Technology, Programming, History, and Business & finance.

   For the first three profiles you can also **include Islamic learning**, which adds the Islamic category and the Islamic learning pack. When the interface is in Bangla, Bangla learning is suggested too, and Bangla news for the adult profile.
2. **Channel packs.** The suggested packs are ticked. Tick or untick any of them. See [Channel packs](#channel-packs).
3. **Review.** The wizard lists the categories that will be shown, the strictness, Shorts mode, Restricted Mode and the new approved channels. Nothing is saved until you press **Apply**.

What a profile changes and keeps:

- **Every profile turns on** the music and dance filters, the thumbnail check and the image model, and turns filtering on. No profile turns on Music, Movies & TV, Comedy, Gaming, Vlogs & pop culture or Fashion & beauty; turn those on yourself if you want them.
- **Categories not in the profile are turned off.**
- **Kept as they are:** blocked channels, channels you approved before, keyword rules, websites, the PIN, AI settings and history.
- After applying, the wizard suggests setting a parent PIN if there is none.

### When a page is empty

When every video on a YouTube page was hidden, the page could look broken. After the page settles, a small notice at the bottom says why: "Nothing to show here yet". It has two buttons:

- **Open settings** opens the setup wizard until setup is done, and the Categories page after that. The PIN still applies.
- **Dismiss** hides the notice on that page.

The notice appears only when nothing is shown, nothing is still being checked, and at least 6 videos were hidden. It is not shown on the watch page or in the Shorts player, which have their own messages.

## YouTube Restricted Mode

The extension adds the `YouTube-Restrict` header to requests to YouTube, the method Google documents for schools and networks. YouTube then leaves out videos it has marked as mature, and hides comments, whether or not anyone is signed in. YouTube's own Restricted Mode menu cannot turn it off.

- Choose Strict (the default), Moderate or Off under **Settings → Filtering**. It applies only while filtering is on.
- It never decides what is shown: a video must still pass the allowlist. It only means YouTube offers fewer unsuitable videos in the first place.
- The header is added only on hosts the extension already has access to: `www.youtube.com`, and `www.youtube-nocookie.com` once you add a website.
- Check what YouTube applies at `https://www.youtube.com/check_content_restrictions` ("Strict restricted for www").
- The Chrome policy file on the Lock & protection page also sets `ForceYouTubeRestrict`, which keeps Restricted Mode on even if the extension is turned off.

## Facebook, Instagram, TikTok and other websites

**Settings → Websites** lists every site the extension filters. YouTube comes first and is always filtered: its switch there only shows that, and the **Filtering** switch at the top of the settings menu (or in the popup) turns filtering off on every site at once. Other sites are off until you turn them on. Chrome asks for access to each site when you turn it on, and the extension gets no access to a site you have not turned on. Reload tabs that were already open.

**Facebook** (switch "Filter Facebook videos and reels"; Chrome asks for access to `facebook.com` and to `fbcdn.net`, the server Facebook loads images from):

- Filtered: Watch, the video tiles under a video, reels, and posts with a video in your feed. The same rules and categories apply as on YouTube.
- A video page that is not approved is paused and covered by a "This video is not on your approved list" card.
- In the reel viewer, a reel that is not approved is skipped: the extension presses Facebook's "Next card" button, as it does for YouTube Shorts.
- Facebook shows less about a video than YouTube does: usually a caption and the page name, sometimes only the page name. More Facebook videos therefore stay hidden. Approving a page you trust is the most effective fix. Page approval is by name, and it still never skips the safety checks.
- Captions and thumbnails are checked on your computer. Facebook items are **never sent to Claude**, even with Claude turned on. Chrome's on-device AI is used if you turned it on.
- Facebook items cannot be looked up the way YouTube videos can. A video opened directly is decided from the text on its page; the extension waits up to 2 seconds for it.

**Instagram** (switch "Filter Instagram Reels and posts"; Chrome asks for access to `instagram.com` and to `cdninstagram.com` and `fbcdn.net`, the servers Instagram loads images from):

- Filtered: the Reels tab, reel and post pages, posts in your feed, and the post grids on profiles. The same rules and categories apply as on YouTube.
- Posts are filtered whether they hold a video or photos, because a link to a post does not say which. A photo post that is not approved is hidden like a video.
- In the Reels tab, a reel that is not approved is skipped: the extension presses Instagram's "Navigate to next Reel" button, and the next reel stays hidden and paused until it is checked. While a reel is hidden, the page around it is made fully transparent rather than `visibility: hidden`: under `visibility: hidden` Instagram stops moving its address to the reel in view, and skipping would stall.
- Reels count as Shorts: if Shorts are turned off, no reels are shown, and the daily Shorts limit counts them. Posts do not count as Shorts.
- Instagram shows little about a post besides its caption and account name, so many posts stay hidden. Approving an account you trust helps; approval is by account name and never skips the safety checks.

**TikTok** (switch "Filter TikTok videos"; Chrome asks for access to `tiktok.com` and to `tiktokcdn.com` and `tiktokcdn-us.com`, the servers TikTok loads images from):

- Filtered: the For You feed, Explore, profile grids and video pages.
- In the For You feed, a video that is not approved stays hidden, and while it is the one in view the extension presses TikTok's "next" button, as it does for YouTube Shorts. After 20 in a row it stops and asks ("No approved videos nearby"). A video still being checked stays hidden until it is decided. Hidden videos keep their place in the feed, because TikTok only loads more videos as you scroll past them.
- TikTok reuses a playing video for the next item. A video that keeps playing in an item that is not allowed is paused within a quarter of a second, so its sound does not carry on.
- TikTok draws the caption, account name and buttons in one layer over whichever video is in view. That layer is hidden unless the video in view is approved, and its text is used for a video only when it shows that video's caption.
- On a video page, a video that is not approved is skipped with TikTok's "Next video" button, or covered if there is no next video.
- Every TikTok video counts as a Short: if Shorts are turned off, no TikTok videos are shown, and the daily Shorts limit counts them. Photo posts are filtered too, but do not count as Shorts.
- TikTok shows little about a video besides its caption and hashtags, so many videos stay hidden.

**For all three sites:**

- Captions and thumbnails are checked on your computer. Items from these sites are **never sent to Claude**, even with Claude turned on. Chrome's on-device AI is used if you turned it on.
- Turning a site off removes the extension's access to it. An image server that another site you have on still uses (Instagram and Facebook share `fbcdn.net`) is kept until that site is turned off too.

**Other websites** (type an address such as `example.com`; its subdomains are included; up to 50 sites):

- Embedded YouTube videos (`youtube.com/embed`, `youtube-nocookie.com`, and YouTube thumbnails used as click-to-play placeholders) are checked with your rules and shown only if approved. End screens and "more videos" inside the embed are hidden.
- An embedded YouTube video does not start by itself: autoplay is held until you click it.
- Every other video on the site is always hidden: `<video>` elements and players from other services (Vimeo, Dailymotion, TikTok, Facebook, Twitch and others). Their contents cannot be checked.
- Removing a site also removes the extension's access to it.

## Parent PIN and protection

Set a PIN under **Settings → Lock & protection** (4 to 8 digits; easy ones such as 1234 or 1111 are refused).

- **What it locks:** every settings page, the popup's switches, and the actions that delete data (clear history, reset statistics, delete all data, the API key). The background worker refuses those actions while locked, so they cannot be sent from elsewhere.
- **Unlocking:** the PIN opens the settings for 5, 15 or 60 minutes (you choose). The lock also closes when Chrome closes, and **Lock now** closes it at once.
- **Wrong PINs:** after 5 wrong tries there is a wait of 30 seconds, doubling with each further wrong try, up to 15 minutes.
- **Forgot the PIN:** remove the extension in `chrome://extensions` and add it again. That clears every setting.
- The PIN itself is never stored, only a salted PBKDF2-SHA-256 hash (150,000 rounds). It is not included in exported settings.

**Show once.** When a video is hidden only because its category is not approved, or the filter could not tell what it is, its "not approved" card has a **Show once (parent)** button.

1. The button opens a page that names the video and the reason, and asks for the PIN.
2. With the right PIN, the page closes and the video plays in its tab.
3. It stays allowed for 3 hours, or until Chrome closes. No rule changes, and the history keeps the real decision.

Videos hidden for a safety reason (blocked words, blocked channels, risk, restricted categories, an AI objection) have no such button, and the background worker refuses a request to show one. Show once works on YouTube video pages and on Facebook, Instagram and TikTok video pages. Shorts and reels that are not approved are skipped instead, so the button appears there only when skipping stops. Videos in a feed stay hidden.

**Chrome policies.** A PIN cannot stop someone opening an Incognito or Guest window, adding a Chrome profile, or turning the extension off in `chrome://extensions`. Chrome's own policies can. The Lock & protection page writes a policy file for macOS (a configuration profile) or Windows (a `.reg` file). It sets:

| Policy                                                    | Effect                                                                    |
| --------------------------------------------------------- | ------------------------------------------------------------------------- |
| `IncognitoModeAvailability` = 1                           | No Incognito windows                                                      |
| `BrowserGuestModeEnabled` = false                         | No Guest windows                                                          |
| `BrowserAddPersonEnabled` = false                         | No new Chrome profiles                                                    |
| `ForceYouTubeRestrict` = 2 (or 1)                         | YouTube Restricted Mode at the level you chose, even with the extension off. Left out when Restricted Mode is off |
| `URLBlocklist` = `chrome://extensions` (optional)         | The extensions page cannot be opened, so the extension cannot be turned off there |
| `ExtensionInstallForcelist`, `DeveloperToolsAvailability` = 2 | Only for a copy from the Chrome Web Store: always installed, no developer tools |

The last row is left out for a copy loaded with "Load unpacked", because Chrome can only force-install Web Store extensions, and turning off developer tools would also disable an unpacked extension. Install the file yourself: on macOS, open it and approve it in System Settings → Privacy & Security → Profiles; on Windows, double-click it (administrator account needed). `chrome://policy` shows what Chrome applied. These files have been checked by the tests for their content, but not installed on a real Mac or PC.

## Bangla

**Interface.** The popup, the settings pages and the cards shown on YouTube and Facebook are available in Bangla. Choose the language at the bottom of the dashboard's sidebar:

- **Same as the browser** (the default): Bangla when Chrome's language is Bangla, English otherwise.
- **English**
- **বাংলা**

Numbers and dates are written with Bengali digits. In Bangla, the reason a video was hidden is a short translated summary; the History page also shows the engine's detailed English reason.

**Word lists.** Every category also has Bangla and Banglish (Bangla in Latin letters) terms, for example:

- নামাজ শিক্ষা, তাফসীর and ওয়াজ মাহফিল for Islamic
- ছড়া and শিশুদের কার্টুন for Kids
- এসএসসি and গণিত for Education
- রান্নার রেসিপি and পিঠা for Cooking & food
- well-known Bangla news channels for News, such as Somoy TV and Jamuna TV

The safety lists cover Bangla and Banglish too: adult and sexual words are always blocked, and Bangla music, dance and suggestive terms (গান, নাচ, ডিজে গান, হট দৃশ্য, item songs) count as risk.

- Children's rhymes (ছড়া গান), hamd, naat and gojol are judged more leniently by the music filter, as English nursery rhymes and nasheeds are.
- চটি on its own also means a slipper, so only phrases such as চটি গল্প are blocked.

**Matching Bangla text:**

- A Bangla word matches with its case or plural ending: নামাজ also matches নামাজের and নামাজগুলো. This applies to the last word of a phrase, in the built-in lists and in your own keywords.
- Invisible joiners (ZWJ, ZWNJ) are ignored, so a blocked word cannot be hidden by inserting one.
- Bengali, Devanagari and Arabic-Indic digits are read as ordinary digits, so ১৮+ is the same as 18+.
- Both spellings of য় and ড় (one character, or a letter plus a dot) match.

## Categories

| Section              | Categories                                                                                         |
| -------------------- | -------------------------------------------------------------------------------------------------- |
| Kids & family        | **Kids**, Cartoons, Animation                                                                      |
| Learning             | **Technology**, **Education**, **Science**, **Programming**, **History**, Business & finance       |
| Faith                | **Islamic**                                                                                        |
| News & documentaries | **News**, **Documentaries**                                                                        |
| Sports & health      | **Sports**, Fitness, Health                                                                        |
| Lifestyle & hobbies  | **Travel**, Cooking & food, Nature & animals, Arts & crafts, Home & garden, Cars & vehicles, Fashion & beauty |
| Entertainment        | Movies & TV, Music, Comedy, Gaming, Vlogs & pop culture                                            |

- **Bold** categories are on for a new install. If you already had the extension, your existing choices are kept and every newly added category starts off, Programming and History included. Turn on what you want on the Categories page or in the popup.
- **Safety checks apply to every category.** Approving Music, Movies & TV or Cartoons never lets through adult, sexual or suggestive content, or dance videos while the dance filter is on. Adult animation (for example Family Guy or "adult cartoon") counts as adult content.
- **Music:** turning the Music category on also turns off the "Hide music videos" filter, because the two would contradict each other. Turn Music off to hide music videos again.
- **Overlapping categories do not hide each other.** Some categories are marked as related, for example Technology and Programming, or Kids and Cartoons. With Technology on and Programming off, a clear Technology video is still shown. It must still reach the confidence limit through Technology alone.
- **Unrelated categories still compete.** With Gaming off, a video that looks as much like Gaming as like Technology stays hidden.
- **Romance & dating** can never be approved.

## Channel packs

A channel pack is a ready-made set of well-known channels. On the Approved channels page, choose **Add pack** to approve the whole set in one step.

| Pack                   | Channels                                                                                                                                                               |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Young children         | Sesame Street, Ms Rachel, Numberblocks, Alphablocks, Super Simple Songs, PBS KIDS, Blippi, Bluey, Nat Geo Kids, SciShow Kids, Peekaboo Kidz                            |
| Science & curiosity    | Kurzgesagt, Veritasium, SciShow, Mark Rober, SmarterEveryDay, minutephysics, Vsauce, Science Max, TED-Ed, CrashCourse, Khan Academy                                    |
| Islamic learning       | Yaqeen Institute, Nouman Ali Khan (Bayyinah), OnePath Network, Mufti Menk, Omar & Hana, One4kids                                                                       |
| Bangla learning        | 10 Minute School, Shikho, Anisul Islam, Stack Learner                                                                                                                  |
| Bangla news            | Jamuna TV, BBC News বাংলা, Prothom Alo, Channel 24, Ekattor TV. News can show distressing events, so this pack suits teenagers and adults                              |
| Programming            | freeCodeCamp.org, CS50, The Coding Train, Fireship, Traversy Media, Computerphile                                                                                      |
| Nature & documentaries | National Geographic, Nat Geo Animals, BBC Earth, Free Documentary, DW Documentary                                                                                      |

- **How the channels were checked.** Every channel was looked up on youtube.com on 19 December 2026. Each one shows YouTube's verified badge, and its @handle leads to the channel id stored in the pack. Some channels were left out because no official, verified handle could be confirmed, for example Somoy TV.
- **Matched by @handle and channel id.** A look-alike channel with the same display name but a different handle or id does not count as approved.
- **The safety checks still run.** A pack channel only adds its category, like any approved channel. An unsuitable video from a pack channel is still hidden.
- **Adding a pack also turns on its categories**, because an approved channel only helps in a category that is on. Adding the Young children pack, for example, turns on Cartoons for Bluey. The page lists the categories it turned on.
- **Your own choices win.**
  - A channel you blocked stays blocked.
  - A channel you already approved keeps the category you gave it.
  - The approved list's limit of 2,000 channels still applies.
- **Remove pack** removes only the channels that pack added. Channels you approved yourself stay, and so do the categories.
- To add or change a pack, edit `src/rules/channel-packs.ts`. Give each channel its @handle and its `UC…` id, both checked on youtube.com, and add the Bangla label and description to `src/i18n/bn.ts`.

## How a video is decided

The rules are applied in this order. The first rule that matches decides the result:

1. Shorts are turned off → **hidden**
2. The channel is blocked → **hidden**
3. A blocked term or phrase matches → **hidden**. This covers both the built-in safety terms and your own. Allowed keywords and approved channels cannot override it.
4. A risk score (adult, sexual, suggestive, dance, music) is at or above the limit for the strictness level → **hidden**. This also applies to approved channels. The dance score counts only while the dance filter is on. The music score counts only while the music filter is on and the Music category is off.
5. The video looks like Romance & dating (never approvable), or like a category you turned off, more than an approved one → **hidden**. A turned-off category that is related to the approved one does not count (see [Categories](#categories)).
6. An enabled category matches with enough confidence → **shown**, unless the thumbnail check (if on) finds a risky thumbnail or fails. If the thumbnail check fails, the result is ERROR and the video stays hidden. With the [image model](#image-model) on, that includes a model that cannot run.
7. Everything else → **UNKNOWN (hidden)**.

**Signals used:**

- The title, the channel (name and handle) and the description snippet, each weighted differently.
- Any accessible label on the item.
- Optionally, the thumbnail.

**Matching:**

- Text is normalised before matching: accents removed, Unicode lookalikes folded.
- Obfuscated spellings are caught, such as `s3xy`, `s e x y` and `seeexy`.
- Words are matched as whole words or phrases, never as substrings.
- Some phrases cancel a category. For example, "Islamic State" is not religious content, "science fiction" is not science, and "Rocket League" is not sports.

**A channel never makes a video safe on its own.** An approved or well-known channel adds weight towards its category, but rules 1–5 still apply to every one of its videos.

**Item states:** every video tile on the page is in one of these states:

- `pending`
- `allowed`
- `blocked`
- `unknown`
- `error`

A stylesheet injected before YouTube draws anything keeps each tile invisible unless it is marked `allowed`. A tile therefore cannot appear while it is waiting, and a crashed check leaves it hidden. The watch page works the same way: the player, title, description and comments stay hidden, and playback is paused, until the exact video in the URL is allowed.

## Image model

The thumbnail check can use a picture-recognition model as well as the skin-tone check. It is on by default, and you can turn it off under **Filtering → Use the image model**.

- **What it is:** the MobileNetV2 model from [NSFWJS](https://github.com/infinitered/nsfwjs) 4.4.0 (Infinite Red, MIT licence), about 2.6 MB. For each thumbnail it gives five probabilities: drawing, hentai, neutral, porn and sexy.
- **Where it runs:** in the extension's background worker, with TensorFlow.js (Apache 2.0). It uses the graphics processor through WebGL, or the main processor if WebGL is not available.
  - The model files come with the extension (`models/nsfw-mobilenet-v2/`). Nothing is downloaded, and no picture leaves the computer.
  - Only the five numbers are kept with the video's history entry, never the picture.
- **How the numbers become risk:**
  - porn + hentai → adult and sexual risk
  - porn + hentai + sexy → suggestive risk
  - drawing and neutral add nothing

  The usual limits for the strictness level then apply. With Strict, for example, a thumbnail is hidden once porn + hentai reach 40 %, or porn + hentai + sexy reach 50 %.
- **It only adds risk.** For each kind of risk, the higher of the model and the skin-tone check counts. Turning the model on never shows a video the skin-tone check would hide.
- **It fails closed.** If the model cannot load or run, a video that needs the check is hidden (ERROR) and checked again later. The Filtering page shows whether the model is ready and on which processor, and **Test the image model** loads it and times one run.
- **Speed:** the model loads when the first video needs it. In a test on 31 YouTube thumbnails with WebGL, each one took about 15 ms. On the main processor it can take a few seconds per thumbnail, so pages fill in slowly.
- **Videos already checked are checked again** when you turn the model on, because the setting is part of the rules.

To update the model, see `scripts/extract-image-model.mjs`. The build checks the model files against the SHA-256 hashes recorded in `scripts/build.mjs`, and fails if they differ.

## Optional AI review

AI review is off by default. You can turn it on under **Privacy & AI**. The AI can do two things:

- Approve a video the rules marked as unknown, but only into an enabled category and only with high confidence.
- In "verify" mode, also hide videos the rules allowed.

It can never show a video that the rules or safety checks hid.

- **Chrome built-in AI** runs on your device. Nothing leaves your computer. It depends on Chrome's Prompt API, which is not available on every Chrome version or device. The page tells you when it is unavailable.
- **Claude (Anthropic API)** runs in the cloud and requires your explicit consent:
  1. Choose Claude. Read what is sent, then agree. Chrome then asks for permission to contact `api.anthropic.com`.
  2. Create an API key at https://console.anthropic.com/settings/keys. Paste it into the API key field. The key is stored in this extension's local database and is never shown again. It is never part of the source code or of settings exports.
  3. Choose a model and a daily limit (default 300 videos per day).

  **What is sent for each reviewed video:**
  - title
  - channel name
  - whether it is a Short
  - up to 600 characters of the description

  **What is never sent:**
  - anything from Facebook, Instagram or TikTok (their items are checked only on your device)
  - the video ID or URL
  - thumbnails
  - your watch or browsing history
  - anything about your Google or YouTube account

  **Cost:** you pay Anthropic directly. These are rough estimates per 1,000 reviewed videos:

  | Model             | Approx. cost per 1,000 videos |
  | ----------------- | ----------------------------- |
  | Claude Opus 5.5   | $9                            |
  | Claude Sonnet 5.5 | $4.50                         |
  | Claude Haiku 5.5  | $0.25                         |

  **Server-side fallback is on.** If the model you chose declines a request, Anthropic's API may answer it with a different Claude model.

  **Withdraw consent** to switch it off. Withdrawing deletes the key and removes the `api.anthropic.com` permission.

## Time limits

Set under **Settings → Time limits**. Every limit is off by default.

| Limit             | Choices                                  | What happens                                                                                                  |
| ----------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Daily time limit  | No limit, 15 min to 4 h                  | When the day's time is used up, YouTube closes until midnight                                                  |
| Bedtime           | Off, or a start and end time (21:00–07:00 by default; may cross midnight) | YouTube closes between those times                                           |
| Shorts and reels  | No limit, 5 to 50 a day                  | After that many, new Shorts and reels stay hidden. Ones already watched today can be watched again; other videos are not affected |

**What counts as time:** on YouTube, time counts while the tab is in front and focused, or while anything plays (music in a background tab counts). On Facebook, Instagram and TikTok only video counts: a reel or video page while it plays, or a feed video playing with sound. Muted feed autoplay does not count. Two tabs open at once do not count double. Nothing counts while filtering is off.

**When a limit is reached:**

- **YouTube:** a full-page screen covers the site, and anything playing is paused. Playback that starts anyway (a keyboard shortcut, autoplay) is paused at once.
- **Facebook, Instagram and TikTok:** only videos stop, so the rest of the site still works. Videos and video thumbnails are hidden and paused. The screen appears on reel and video pages, and whenever a video tries to play. Elsewhere it can be closed.
- **Shorts cap:** Shorts shelves and links go away from YouTube's feeds. In the Shorts player, Facebook's reel viewer, Instagram's Reels tab or TikTok, a new approved Short, reel or TikTok video shows a "That's all the Shorts for today" card instead.

**More time.** The screen has an **Ask a parent for more time** button. It opens a page where a parent enters the PIN and gives 15, 30 or 60 minutes. The background worker checks the PIN, with the same wrong-guess waits as the lock. Extra time pauses every limit until it runs out, and stacks if given again. It is shown on the Time limits page, which can also end it early. Without a parent PIN, anyone can give extra time, and both pages say so.

**How it is enforced:** the background worker keeps one usage record: today's seconds, the ids of the Shorts and reels watched today, and any extra time. It is the only writer, and it queues writes so tabs never overwrite each other. Each tab reads the settings and the usage record from storage and decides for itself, so a tab stays closed even while the background worker sleeps. Tabs report counted time every 15 seconds, at most 30 seconds at a time.

## Profiles

For children who share one Chrome profile. Set under **Settings → Profiles**.

- Each profile has its own categories, channels, keyword rules, filters, Shorts mode, Restricted Mode and time limits. Time used and Shorts watched are counted per profile.
- The parent PIN, the interface language, the history and its retention, the AI review settings and the websites list are the same in every profile.
- A new profile starts as a copy of the current one, or from the strict defaults. A fresh profile asks for [Quick setup](#quick-setup) when you switch to it.
- Adding, renaming, deleting and switching need the parent PIN. The profile in use cannot be deleted. There can be up to 6 profiles.
- When there are two or more, the profile in use is shown in the settings sidebar and in the toolbar popup. After unlocking, the popup can switch profiles.

**How it works:** the profile in use is stored as the normal settings and usage record, so the filter, the time-limit guard and the content scripts work exactly as before. The other profiles are stored in one more local key. A switch moves the live settings and usage into the profile being left and loads the other one, in a single storage write, queued with the usage tracker so no counted time lands in the wrong profile. Open tabs pick up the new rules at once.

## Weekly report

**Settings → Weekly report** (also linked from the Overview) shows the last 7 days:

- Time on videos, the daily average, Shorts and reels, and videos shown and hidden, each compared with the week before.
- A table and a chart per day.
- Time per profile, when there is more than one.
- The topics of the videos shown, why videos were hidden, and the channels shown and hidden most.

**Print or save as PDF** prints the report without the sidebar, always in light colours.

The report is built in the settings page from what is already stored on this computer. Nothing is sent anywhere, and nothing new is kept for it. Time comes from each profile's usage record (14 days kept). Shown and hidden counts come from the statistics, which count every profile together. Topics, reasons and channels come from the filtering history, so they cover only what the history keeps: with history set to 1 day or none, the page says so. These are videos that appeared in feeds and searches, not videos that were watched.

## Privacy and permissions

The full privacy policy is in [docs/privacy.md](docs/privacy.md). The Chrome Web Store listing text, permission reasons and images are in [store/](store/).

**Permissions:**

| Permission                                              | Why                                                                                                                                  |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `storage`                                               | Settings and statistics, stored locally                                                                                              |
| `declarativeNetRequestWithHostAccess`                   | To add the `YouTube-Restrict` header. It works only on sites the extension already has access to, and shows no warning of its own     |
| `scripting`                                             | To start filtering Facebook, Instagram, TikTok and your added websites only after you turn them on. It gives no access to any site by itself |
| `https://www.youtube.com/*`                             | To filter the page, and to look up the title of a video opened directly (YouTube's public oEmbed endpoint)                           |
| `https://i.ytimg.com/*`                                 | To check thumbnails. These are the same images YouTube already shows                                                                 |
| `https://api.anthropic.com/*`                           | Optional. Requested only after you consent to Claude, and removed when you withdraw                                                  |
| `facebook.com` (`www.`, `web.`) and `https://*.fbcdn.net/*` | Optional. Requested when you turn Facebook on, and removed when you turn it off. `fbcdn.net` is for checking thumbnails          |
| `www.instagram.com`, `https://*.cdninstagram.com/*` and `https://*.fbcdn.net/*` | Optional. Requested when you turn Instagram on, and removed when you turn it off. The image servers are for checking thumbnails |
| `www.tiktok.com`, `https://*.tiktokcdn.com/*` and `https://*.tiktokcdn-us.com/*` | Optional. Requested when you turn TikTok on, and removed when you turn it off. The image servers are for checking thumbnails |
| Each website you add, and `www.youtube-nocookie.com`    | Optional. Requested when you add the site, and removed when you remove it (the YouTube no-cookie host when you remove the last site) |

The manifest lists `https://*/*` as an optional permission only so that you can add any website. The extension asks for one site at a time, never for all of them.

**Data and privacy:**

- No Google sign-in. The extension never reads cookies or your account.
- No analytics and no tracking.
- Thumbnails are checked on this computer. Only a few numbers about each one are kept with its history entry, never the picture.
- History is kept for 7 days by default. You can set it to none, 1, 7 or 30 days.
  - History stores the video ID, title, channel and the decision with its reason. It never stores descriptions.
  - With "none", decisions are kept only in memory.
- Exported settings never include your API key, your cloud consent, or the parent PIN.
- "Show once" grants are kept in session storage, so they disappear when Chrome closes.
- Time limits keep only today's watching time, the ids of today's Shorts and reels, and one total per day for the last 14 days, all in local storage. They are not sent anywhere, and "Delete all data" clears them.
- Profiles keep a name and a copy of the settings and usage per profile, in local storage. "Delete all data" clears their usage too.
- The weekly report is computed in the settings page from data already stored. It keeps and sends nothing.
- The extension never runs remote code, never inserts page HTML, and uses a strict content security policy. The build fails if a bundle contains `eval`, `new Function`, or remote scripts.

## Development

| Command                                              | What it does                                                                  |
| ---------------------------------------------------- | ----------------------------------------------------------------------------- |
| `npm run build`                                      | Bundle into `dist/` (esbuild); generates the icons and the content stylesheet |
| `npm run dev`                                        | Rebuild on change                                                             |
| `npm run typecheck`, `npm run lint`, `npm test`      | Strict TypeScript; ESLint with type-aware rules; Vitest                       |
| `npm run check`                                      | All of the above, then the build                                              |
| `npm run package`                                    | `check`, then the release ZIP                                                 |

### Tests

`tests/unit`:

- Text normalisation and obfuscated spellings.
- The keyword, risk and category classifiers.
- The decision rules.
- Settings import and sanitising.
- Message validation.
- Storage, including failures.
- The parent PIN: format rules, hashing, wrong-guess waits, auto-lock, and failing closed when storage cannot be read.
- Show once: which decisions qualify, grant expiry, and the Chrome policy files.
- The Restricted Mode header rule and setting.
- Setup profiles: known categories and packs only, no entertainment or music categories, every safety filter on after applying, the Islamic option, Bangla suggestions, and nothing else changed.
- Channel packs: well-formed handles and ids, no duplicates, adding (tags, categories, blocked channels, existing approvals, the list limit), removing, and stored pack tags. A pack channel's unsafe video is still hidden, and a look-alike channel is not approved.
- Translations: every interface string in the source has a Bangla entry with the same placeholders, there are no leftover entries, and language choice, Bengali digits and reason summaries work.
- Manifest permissions.
- Content-stylesheet coverage.
- AI output parsing and the daily cap.
- The image model: input conversion, rejecting malformed output, scores from an older model, the risk mapping against the strictness limits, combining with the skin-tone check, which sizes the analyzer fetches, the setting and its requests.
- Time limits:
  - bedtime windows, including ones that cross midnight;
  - the daily limit and when it ends;
  - extra time pausing every limit, stacking and ending;
  - the Shorts cap, letting Shorts already watched today play again;
  - a new day moving into the 14-day history;
  - ticks from two tabs counted once, with each tick capped;
  - the usage tracker queueing writes and recovering after a failed one;
  - checking the messages and keeping them to YouTube and the sites that are turned on;
  - only 15, 30 or 60 extra minutes accepted.
- Profiles:
  - cleaning names, unique names (the main profile's label included) and at most 6 profiles;
  - reading stored profiles that are broken, duplicated or too many;
  - a fresh profile with the defaults and Quick setup pending, and a copy that shares no objects with the original;
  - the shared settings following the live ones in every profile;
  - switching back and forth with each profile's settings and time kept;
  - never deleting the profile in use;
  - the background store: one write per switch, a tick queued during a switch counted in exactly one profile, errors leaving storage as it was, and clearing usage;
  - checking the profile messages.
- The weekly report: the 7 days and the 7 before (across month ends), time and Shorts added up from every profile, a profile last used yesterday, topics, hidden reasons and top channels from this week's history only, and empty storage.

`tests/integration`:

- The full engine: allowlist, precedence of the rules, Shorts, thumbnail failures and timeouts, the AI stage.
- The image model in the engine: an explicit thumbnail hidden even on an approved channel, racy thumbnails by strictness, cached features checked again when they have no scores from the current model, and failing closed when the model cannot run or returns nothing.
- Bangla titles: categories, safety terms beating categories, word endings, invisible joiners and Bengali digits.
- The service worker's caching, statistics and retention.
- Show once: a grant lets one video play without changing its stored decision, the statistics or the feed, and never overrides a safety block.

`tests/dom` (jsdom):

- Reading YouTube item markup.
- The feed filter failing closed: errors, timeouts, missing answers, rule changes, recycled elements.
- The watch-page guard, including the Show once button and re-checking after a grant.
- Facebook: finding and reading tiles, reels and feed posts; the stylesheet; tiles that Facebook reuses; which video the player check is tied to; skipping reels.
- Instagram: grid tiles and feed posts as cards, their captions and accounts, showing only allowed ones, the stylesheet, tying the Reels tab player to the reel in the address, and muting (not pausing) a reel that may not play yet, with its sound given back once it is allowed.
- TikTok: For You items as cards from their player ids, the shared caption layer used only for the video it describes, items that TikTok reuses for another video, Explore tiles, the video in view, tying a video page's player to the video in the address, skipping items that are not allowed in the For You feed (pressing again once, stopping after 20 in a row, starting again on another page), pausing a playing video that TikTok hands on to an item that is not allowed, and the stylesheet.
- Other websites: recognising YouTube embeds and placeholders, hiding everything else, and finding the page an embed sits in.
- The empty-page notice: it waits for the page to settle, leaves the watch page and Shorts player alone, goes away when a video is shown, and stays dismissed on that page.
- The time-limit guard:
  - closing YouTube at bedtime and pausing playback;
  - doing nothing while filtering is off;
  - counting time and reporting it;
  - closing when the time runs out, without waiting for the background worker;
  - asking a parent once, and opening again with extra time;
  - Facebook's closable screen;
  - the Shorts cap in the watch guard: counting a shown Short, holding a new one at the cap and playing it after extra time, and replaying a Short already watched today.

`tests/unit` also covers which site scripts are registered for which settings and permissions, reading Instagram and TikTok addresses and image servers, and which permissions are released when a site is turned off.

To confirm that the tests protect the safety rules, six deliberate breaks were introduced one at a time and the suite was run after each. Every break made tests fail:

- Risk no longer blocks.
- Low confidence is shown.
- Unknown items are shown.
- An item missing from an answer is shown.
- Pending items are visible.
- A failed watch-page check shows the player.

### Project layout

```
src/
  rules/        categories (terms, known channels, exclusions), Bangla terms (bangla.ts), channel packs (channel-packs.ts), setup profiles (presets.ts), built-in blocked terms
  i18n/         interface language: t() and msg(), and the Bangla dictionary (bn.ts)
  classifier/   keyword, risk, category, thumbnail and AI classifiers; policy.ts (the decision rules); the engine
  background/   service worker: message handling, caching, statistics, oEmbed, thumbnails, the image model runtime (TensorFlow.js), AI setup, usage tracker, profile store
  content/      content script: stylesheet, selectors, metadata extraction, feed filter, watch guard, observer, empty-page notice, time-limit guard (limit-guard.ts)
    social/     the filter shared by Facebook, Instagram and TikTok: cards, stylesheet, observer, player check, the content script
    facebook/   Facebook: selectors and how to read its tiles
    instagram/  Instagram: selectors and how to read its posts and reels
    tiktok/     TikTok: selectors, player ids and the shared caption layer
    web/        websites you add: YouTube embed detection, stylesheet
    embed/      inside a YouTube embed on a website you add: hides end screens, holds autoplay
  shared/       types, settings, message validation, time-limit rules (limits.ts), profiles (profiles.ts), the weekly report (report.ts)
  storage/      settings and usage (chrome.storage), history and API key (IndexedDB), statistics
  popup/, dashboard/, ui/   React pages and shared components
models/         the on-device image model (NSFWJS MobileNetV2) and its licence
scripts/        build, icon generation, packaging, image-model extraction
docs/           the privacy policy and a short home page, for GitHub Pages
store/          Chrome Web Store listing text, screenshots and promo tile
```

### Adding a category

1. In `src/rules/categories.ts`, write an `ApprovableDefinition<'your-id'>` with:
   - a label and a description
   - `group`: the section it is listed under (`CATEGORY_GROUPS`)
   - `defaultEnabled`: whether a new install starts with it on
   - `related`: categories it overlaps with, which then do not hide each other. The relation works both ways
   - weighted terms
   - known channels
   - exclusion phrases
2. Append it to `APPROVABLE_CATEGORIES`. The IDs, settings, popup and settings page all pick it up from there. A new category starts off for people who already have saved settings.
3. Add tests in `tests/unit/classifiers.test.ts`: a typical title that matches, and a look-alike that must not.
4. Add Bangla terms for it in `src/rules/bangla.ts`, and Bangla translations of its label and description in `src/i18n/bn.ts`. `tests/unit/i18n.test.ts` fails until the translations are there.

### Adding interface text

Write English text in `t('…')`, or in `msg('…')` for text kept in a constant and shown later with `t(constant)`. Put values in `{name}` placeholders instead of joining strings, so the translation can order them. Then add the Bangla translation to `src/i18n/bn.ts`. `tests/unit/i18n.test.ts` lists any string that has no translation.

Cached decisions are keyed by the settings, `ENGINE_VERSION` and a hash of the built-in word lists (`src/rules/fingerprint.ts`). Editing terms, channels or exclusions therefore re-checks videos automatically. If you change scoring or threshold code, bump `ENGINE_VERSION` in `src/shared/constants.ts`.

### When YouTube changes its markup

All the YouTube element names are in `src/content/selectors.ts`, and the field lookups are in `src/content/video-extractor.ts`. Unknown markup fails closed:

- An unrecognised item stays hidden.
- An unrecognised child of the main feed containers is hidden.

So a YouTube redesign shows up as missing videos, never as unfiltered ones. The fix is to add the new element names there.

## Known limitations

- **YouTube markup changes often.** The selectors were checked against live YouTube in December 2026 and are covered by fixture tests. After a YouTube redesign, check:
  - Home, Search and a watch page
  - Shorts and a channel page
  - the miniplayer
- **Non-English titles are often UNKNOWN.** The Bangla word lists are much smaller than the English ones, and Hindi, Urdu and Arabic have only a few terms. Approve channels you trust, or add your own words per category.
- **Bangla word endings:** only noun case and plural endings are recognised, on the last word of a phrase. Verb forms (নাচছে, নাচতে) need their own entries.
- **Text signals can be wrong.**
  - Titles and descriptions can be misleading. Strict mode and the built-in safety terms favour hiding (for example, any title containing "sex" is hidden, even educational ones).
  - The skin-tone part of the thumbnail check is a weak signal: sand, wood and warm lighting can look like skin.
  - The image model is better, but not perfect. In a test on beach volleyball highlights, it hid one men's action shot as "hentai" (a false alarm). It sees only the thumbnail, never the video itself, so a harmless thumbnail on an unsuitable video is not caught by it.
  - Expect some good videos to be hidden. Approve their channel or add allowed words.
- **Approving a channel by name only can be spoofed** by a channel with the same display name. Approve by @handle where possible. Even then, approval never skips the safety checks.
- **Name-only feed cards:** when a YouTube card shows only a channel's display name, with no link, the name is compared instead of the @handle and id. This applies to channel packs too.
- **Channel packs can go stale.** A channel can change its name, handle or content after it was checked. The channel id does not change, so matching keeps working. Review a pack's channels from time to time.
- **Shorts player:** while a Short is being checked or skipped, it stays hidden behind a small notice. Each skip takes about half a second. A very fast swipe may still show the first frame of the next Short for an instant.
- **Not filtered:**
  - comments under allowed videos
  - search suggestions as you type
  - the audio of ads that play inside the player
  - the YouTube, Facebook, Instagram and TikTok apps, and YouTube embeds on websites you have not added
  - Facebook comments, Stories, Messenger and Marketplace
  - Instagram Stories, direct messages and comments; TikTok LIVE, comments and messages
- **Facebook markup changes often**, and Facebook gives tiles no stable names. The extension finds videos by their links (`/reel/`, `/videos/`, `/watch/?v=`), and anything it cannot tie to one video stays hidden. Its rules are in `src/content/facebook/selectors.ts`. They were checked against logged-out Facebook Watch and video pages in December 2026; the reel viewer needs a signed-in account, so check it after you sign in.
- **Instagram and TikTok markup changes often.** The extension finds Instagram posts by their links (`/p/`, `/reel/`, `/reels/`) and TikTok videos by their links and player ids, and anything it cannot tie to one item stays hidden. The rules are in `src/content/instagram/selectors.ts` and `src/content/tiktok/selectors.ts`. They were checked in December 2026 against logged-out Instagram profiles and the Reels tab, and logged-out TikTok For You and Explore. Not checked live: the signed-in Instagram feed, and TikTok video pages, where TikTok showed a captcha to the test browser.
- **TikTok's caption layer** is shared by every video. While a new video is being checked, the layer stays hidden, and it shows again once the video in view is approved.
- **Facebook tiles without an image:** when a tile has no image the extension can read, the thumbnail check is skipped and the tile is decided on its text alone.
- **The PIN alone is not a full parental lock.** Without the Chrome policies on the Lock & protection page, anyone at the computer can still turn the extension off, use an Incognito or Guest window, or add a Chrome profile. With them, an unpacked copy can still be removed from its toolbar menu, and no policy covers other browsers. For a child's computer, also give the child a standard (not administrator) account, and use a supervised Chrome profile or OS-level controls.
- **The PIN hash is readable** by someone who opens developer tools on an extension page, and a 4-digit PIN can then be guessed offline. The Web Store policy file turns developer tools off; for an unpacked copy, use a longer PIN.
- **Time limits are per browser.** Time on the YouTube, Facebook, Instagram or TikTok apps, other browsers, or other Chrome profiles is not counted, and YouTube embeds on websites you added are not limited. Use the Chrome policies to block other profiles and Guest windows.
- **Time is sampled every 5 seconds** and reported every 15, so a tab closed right after a report can lose up to 15 seconds. Changing the computer's clock can shift bedtime and the start of a new day.
- **Time limits on Facebook, Instagram and TikTok** were tested in jsdom, not on the live sites.
- **Profiles are not accounts.** Switching needs the PIN, but nothing tells which child is at the computer. The profile in use stays until a parent switches. Statistics and history are shared by all profiles, so the report's shown and hidden counts, topics and channels cover every profile together; only time and Shorts are per profile.
- **The weekly report** covers this browser only, and its topics and channels are limited to what the filtering history keeps (7 days by default).
- **Statistics with history set to "none":** a video may be counted again on the same day after Chrome restarts the background worker.
- **Chrome built-in AI** may not be available from an extension's background worker on every Chrome version. The page then shows it as unavailable, and the rules work alone.
