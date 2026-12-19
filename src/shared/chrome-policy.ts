/**
 * Chrome policy files a parent can install so the filter is harder to get around: no Incognito,
 * no Guest window, no new Chrome profile, and (for a Web Store install) the extension cannot be
 * removed. A PIN alone cannot stop someone turning the extension off at chrome://extensions or
 * opening a window the extension does not run in; Chrome policies can.
 *
 * Generated as plain text; nothing here runs or installs anything. The parent downloads the file
 * and installs it themselves (System Settings on macOS, a double-click on Windows).
 */
import { msg } from '../i18n';

/** Chrome's Web Store update URL, used in ExtensionInstallForcelist. */
export const WEB_STORE_UPDATE_URL = 'https://clients2.google.com/service/update2/crx';

export interface PolicyOptions {
  /** Also block chrome://extensions, so the extension cannot be switched off there. */
  blockExtensionsPage: boolean;
  /** YouTube Restricted Mode for every profile and every YouTube request, also with the extension off. */
  youtubeRestrict: 'off' | 'moderate' | 'strict';
  /**
   * The extension's id when it was installed from the Chrome Web Store, else null. Only then can
   * Chrome force-install it; for a copy loaded with "Load unpacked", turning off developer tools
   * would also disable the extension itself, so those two policies are left out.
   */
  storeExtensionId: string | null;
}

export type PolicyValue = number | boolean | readonly string[];

export interface PolicyEntry {
  name: string;
  value: PolicyValue;
  /** What it does, in words a parent can check. */
  effect: string;
}

const EXTENSION_ID = /^[a-p]{32}$/;

export function isExtensionId(value: unknown): value is string {
  return typeof value === 'string' && EXTENSION_ID.test(value);
}

/** True when this copy came from the Chrome Web Store (its manifest gets a Web Store update_url). */
export function isWebStoreInstall(url: string | undefined): boolean {
  if (typeof url !== 'string') return false;
  try {
    return new URL(url).hostname === 'clients2.google.com';
  } catch {
    return false;
  }
}

export function chromePolicies(options: PolicyOptions): PolicyEntry[] {
  const policies: PolicyEntry[] = [
    { name: 'IncognitoModeAvailability', value: 1, effect: msg('Incognito windows cannot be opened.') },
    { name: 'BrowserGuestModeEnabled', value: false, effect: msg('Guest windows cannot be opened.') },
    { name: 'BrowserAddPersonEnabled', value: false, effect: msg('New Chrome profiles cannot be added.') },
  ];
  if (options.youtubeRestrict !== 'off') {
    policies.push({
      name: 'ForceYouTubeRestrict',
      value: options.youtubeRestrict === 'strict' ? 2 : 1,
      effect:
        options.youtubeRestrict === 'strict'
          ? msg('YouTube Restricted Mode is always Strict, even with the extension off.')
          : msg('YouTube Restricted Mode is always Moderate, even with the extension off.'),
    });
  }
  const blocked: string[] = [];
  if (options.blockExtensionsPage) blocked.push('chrome://extensions');
  if (options.storeExtensionId && isExtensionId(options.storeExtensionId)) {
    policies.push(
      {
        name: 'ExtensionInstallForcelist',
        value: [`${options.storeExtensionId};${WEB_STORE_UPDATE_URL}`],
        effect: msg('Social Safe Feed is always installed and cannot be turned off or removed.'),
      },
      { name: 'DeveloperToolsAvailability', value: 2, effect: msg('Developer tools are turned off.') },
    );
  }
  if (blocked.length > 0) {
    policies.push({ name: 'URLBlocklist', value: blocked, effect: msg('The Chrome extensions page cannot be opened.') });
  }
  return policies;
}

// ---------------------------------------------------------------- macOS configuration profile

function xmlEscape(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function plistValue(value: PolicyValue, indent: string): string {
  if (typeof value === 'boolean') return `${indent}<${value ? 'true' : 'false'}/>`;
  if (typeof value === 'number') return `${indent}<integer>${String(Math.trunc(value))}</integer>`;
  const items = value.map((item) => `${indent}  <string>${xmlEscape(item)}</string>`).join('\n');
  return `${indent}<array>\n${items}\n${indent}</array>`;
}

export interface ProfileIds {
  /** Two UUIDs: one for the profile, one for its Chrome payload. */
  profileUuid: string;
  payloadUuid: string;
}

const UUID = /^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$/;

/**
 * A .mobileconfig profile with the Chrome policies, for System Settings → Privacy & Security → Profiles.
 * Its identifiers keep the extension's first name, so a new download replaces a profile that is
 * already installed instead of being added next to it.
 */
export function macProfile(options: PolicyOptions, ids: ProfileIds): string {
  if (!UUID.test(ids.profileUuid) || !UUID.test(ids.payloadUuid)) throw new Error('Invalid profile UUID.');
  const keys = chromePolicies(options)
    .map((p) => `      <key>${xmlEscape(p.name)}</key>\n${plistValue(p.value, '      ')}`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadContent</key>
  <array>
    <dict>
      <key>PayloadType</key>
      <string>com.google.Chrome</string>
      <key>PayloadVersion</key>
      <integer>1</integer>
      <key>PayloadIdentifier</key>
      <string>app.youtubesafefeed.policy.chrome</string>
      <key>PayloadUUID</key>
      <string>${ids.payloadUuid.toUpperCase()}</string>
      <key>PayloadDisplayName</key>
      <string>Google Chrome</string>
${keys}
    </dict>
  </array>
  <key>PayloadDisplayName</key>
  <string>Social Safe Feed – Chrome protection</string>
  <key>PayloadDescription</key>
  <string>Chrome settings that keep Social Safe Feed from being bypassed.</string>
  <key>PayloadIdentifier</key>
  <string>app.youtubesafefeed.policy</string>
  <key>PayloadType</key>
  <string>Configuration</string>
  <key>PayloadUUID</key>
  <string>${ids.profileUuid.toUpperCase()}</string>
  <key>PayloadVersion</key>
  <integer>1</integer>
  <key>PayloadScope</key>
  <string>System</string>
</dict>
</plist>
`;
}

// ---------------------------------------------------------------- Windows registry file

const WINDOWS_KEY = 'HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\Google\\Chrome';

function regString(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function dword(value: number): string {
  return `dword:${Math.trunc(value).toString(16).padStart(8, '0')}`;
}

/** A .reg file for Windows. Lists are written as numbered values under their own sub-key. */
export function windowsReg(options: PolicyOptions): string {
  const policies = chromePolicies(options);
  const lines = ['Windows Registry Editor Version 5.00', '', `[${WINDOWS_KEY}]`];
  const lists: string[] = [];
  for (const p of policies) {
    if (typeof p.value === 'boolean') lines.push(`${regString(p.name)}=${dword(p.value ? 1 : 0)}`);
    else if (typeof p.value === 'number') lines.push(`${regString(p.name)}=${dword(p.value)}`);
    else {
      lists.push('', `[${WINDOWS_KEY}\\${p.name}]`);
      p.value.forEach((item, i) => lists.push(`${regString(String(i + 1))}=${regString(item)}`));
    }
  }
  // .reg files are read as CRLF text.
  return `${[...lines, ...lists].join('\r\n')}\r\n`;
}
