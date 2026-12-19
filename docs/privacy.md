---
title: Privacy policy
description: How the Social Safe Feed Chrome extension handles data.
---

# Social Safe Feed privacy policy

**Effective date:** 19 December 2026

Social Safe Feed is a Chrome extension that shows only the videos you approve on YouTube, and on Facebook, Instagram, TikTok and other websites if you turn them on. This policy explains what the extension reads, what it keeps, and what leaves your computer. "We" means the developer of Social Safe Feed.

## The short version

- The extension works inside your Chrome browser. It has no servers and no accounts. **We receive no data from it.**
- Pages are checked on your computer. What you watch is not sent to us. It is never sold, never used for advertising, and never shared.
- There is one optional exception. If a parent turns on **Claude review** and agrees to it, the title, channel name, a short part of the description, and whether the video is a Short are sent to Anthropic for some YouTube videos. The parent's own API key is used.

## What the extension reads, and why

To decide whether to show a video, the extension reads details of each video on the pages it filters:

- its title, or the caption of a post
- the channel, page or account name
- the description, where the page shows one
- whether it is a Short or a reel
- the video's address or ID
- its thumbnail

It does this on YouTube, and on Facebook, Instagram, TikTok and other websites only after you turn them on under **Settings → Websites**. Chrome asks you to give access to each of those sites. When you turn a site off, the extension gives the access back.

All of this is checked on your computer. The thumbnail check also runs on your computer, using a picture-recognition model that comes with the extension.

The extension does not read your passwords, messages, cookies or account details. It does not use any Google, YouTube, Facebook, Instagram or TikTok account.

## What is kept on your computer

Everything below is kept in Chrome's storage for this extension, on this computer only. It is not synced to your Google account.

| What                                      | Details                                                                                                                                                                                                            | How long                                                |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------- |
| Settings                                  | Approved categories, approved and blocked channels, keyword rules, the websites to filter, time limits, and profiles (including the names a parent gives them)                                                     | Until you change them or remove the extension           |
| Parent PIN                                | Never stored. Only a salted, one-way hash is kept, so the PIN cannot be read back                                                                                                                                  | Until you remove the PIN                                |
| Filtering history                         | For each checked video: its ID, title (or caption), channel (or account), and the decision with its reason. It also keeps a few numbers from the thumbnail check, never the picture. Descriptions are never stored | 7 days by default. You can choose none, 1, 7 or 30 days |
| Statistics                                | Counts of shown and hidden videos, per category and per day                                                                                                                                                        | Daily counts for 30 days; totals until you reset them   |
| Time limits                               | Today's watching time, the IDs of today's Shorts and reels, and one total per day                                                                                                                                  | 14 days                                                 |
| "Show once" grants and the unlocked state | Which hidden video a parent let play once, and until when the settings are unlocked                                                                                                                                | Until Chrome is closed                                  |
| Claude API key                            | Only if a parent enters one. It is never shown again and is never included in exported settings                                                                                                                    | Until consent is withdrawn or the data is deleted       |

The weekly report is built from this data when you open it. Nothing new is kept for it.

## What leaves your computer

### Requests to the sites you are already using

The extension makes a few requests to the same sites you are browsing. None of them includes cookies, so none is linked to an account.

- **Thumbnails.** To check a thumbnail, the extension downloads the same image the page shows, from the site's own image server: `i.ytimg.com`, `fbcdn.net`, `cdninstagram.com`, `tiktokcdn.com` or `tiktokcdn-us.com`.
- **Video details.** Sometimes a YouTube video is opened directly, for example from a link, before the page shows its details. The extension then asks YouTube's public oEmbed service for the title and channel. The request carries only the video's address.
- **Restricted Mode.** If YouTube Restricted Mode is set (Strict by default), the extension adds a `YouTube-Restrict` header to your browser's requests to YouTube. The header contains only the level, Strict or Moderate. YouTube then hides videos it has marked as mature.

### Claude review: optional, off by default

A parent can turn on review by Claude, an AI model made by Anthropic, under **Privacy & AI**. It helps with YouTube videos the rules cannot decide on their own. It stays off until the parent:

1. reads what is sent and agrees in the extension;
2. allows Chrome to contact `api.anthropic.com`;
3. enters their own Anthropic API key.

**What is sent for each reviewed video:**

- the title
- the channel name
- whether it is a Short
- up to 600 characters of the description

The parent's API key is sent with each request, to identify their account to Anthropic. Each request also includes the extension's fixed instructions, which are the same for everyone.

**Which videos:** only YouTube videos, and only those the rules could not place in an approved category. In "verify" mode, videos the rules allowed are reviewed too. A daily limit set by the parent caps the number of reviews (300 by default).

**What is never sent:**

- anything from Facebook, Instagram, TikTok or websites you added
- the video's ID or address
- thumbnails
- your watch or browsing history
- anything about your accounts

Requests go directly from your browser to Anthropic, never through us. Anthropic handles them under its own terms and [privacy policy](https://www.anthropic.com/legal/privacy).

To stop, choose **Withdraw consent**. That deletes the API key and removes the extension's permission to contact Anthropic.

### Chrome built-in AI: optional, on your device

If you choose Chrome's built-in AI for review, it runs on your computer through Chrome. Nothing is sent by the extension.

### Nothing else

There are no analytics, no crash reports, no advertising and no tracking. The extension never loads code from the internet. The Chrome protection files on the Lock & protection page are made on your computer and downloaded straight to it.

## What we never do

- We do not sell or rent user data, or transfer it to anyone, except to Anthropic as described above when a parent turns Claude review on.
- We do not use data for advertising, profiling, or to decide creditworthiness or lending.
- We do not use data for anything except showing only approved videos, and the time limits, history and reports that support it.
- No person reads your data. We never receive it.

The use of information received from Chrome APIs follows the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq), including the Limited Use requirements.

## Children

Social Safe Feed is meant to be set up by a parent or guardian, to protect children while they browse. It has no accounts, and we do not collect personal information from anyone, including children. Profile names and everything else the extension keeps stay on the computer.

## Your choices

- **See what is kept:** history, statistics and time used are shown in the settings page.
- **Keep less:** set history to none, 1, 7 or 30 days under **Privacy & AI**.
- **Delete it:** under **Privacy & AI**, clear the history, reset the statistics, or choose **Delete all data**.
- **Turn sites off:** under **Websites**. The extension's access to that site is removed.
- **Stop Claude review:** choose **Withdraw consent**.
- **Remove everything:** uninstall the extension. Chrome deletes all of its stored data.

We hold no copy of your data, so there is nothing for us to give you or delete. Everything is on your computer, under your control.

## Security

The PIN is kept only as a salted hash. The API key is kept in the extension's own storage, which websites cannot read. The extension uses a strict content security policy, never runs code from the internet, and never inserts page HTML. Requests to sites are made without cookies.

## Changes to this policy

If this policy changes, the new version will be posted at this address with a new effective date. Earlier versions are in the project's [history on GitHub](https://github.com/im-fahad/SocialSafeFeed/commits/main/docs/privacy.md).

## Contact

Questions about this policy: open an issue at [github.com/im-fahad/SocialSafeFeed/issues](https://github.com/im-fahad/SocialSafeFeed/issues). Issues are public, so do not include personal information.
