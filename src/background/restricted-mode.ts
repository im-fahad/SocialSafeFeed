/**
 * YouTube Restricted Mode, forced with the `YouTube-Restrict` request header (the mechanism
 * Google documents for schools and networks). YouTube then leaves out videos it has marked as
 * mature, on top of everything this extension filters. It is one extra layer, never a reason to
 * show something: the allowlist still decides.
 *
 * Uses declarativeNetRequest with host access, so the header is only added on hosts the
 * extension already has access to (www.youtube.com, and youtube-nocookie.com when granted).
 * A dynamic rule persists across browser restarts, so it is in force before the service
 * worker starts.
 */
import type { RestrictedMode, Settings } from '../shared/types';

export const RESTRICT_RULE_ID = 1;
export const RESTRICT_HEADER = 'YouTube-Restrict';

/** Hosts Google lists for the header. Requests to hosts without extension access are untouched. */
export const RESTRICT_DOMAINS: readonly string[] = ['www.youtube.com', 'm.youtube.com', 'youtube.com', 'youtubei.googleapis.com', 'www.youtube-nocookie.com'];

const RESOURCE_TYPES: readonly `${chrome.declarativeNetRequest.ResourceType}`[] = ['main_frame', 'sub_frame', 'xmlhttprequest', 'other'];

const HEADER_VALUE: Readonly<Record<Exclude<RestrictedMode, 'off'>, string>> = { strict: 'Strict', moderate: 'Moderate' };

/** The mode in force: none while filtering is off. */
export function effectiveRestrictedMode(settings: Pick<Settings, 'enabled' | 'restrictedMode'>): RestrictedMode {
  return settings.enabled ? settings.restrictedMode : 'off';
}

export function restrictRules(mode: RestrictedMode): chrome.declarativeNetRequest.Rule[] {
  if (mode === 'off') return [];
  return [
    {
      id: RESTRICT_RULE_ID,
      priority: 1,
      action: {
        type: 'modifyHeaders',
        requestHeaders: [{ header: RESTRICT_HEADER, operation: 'set', value: HEADER_VALUE[mode] }],
      },
      condition: {
        requestDomains: [...RESTRICT_DOMAINS],
        resourceTypes: [...RESOURCE_TYPES],
      },
    },
  ];
}

export interface DynamicRulesApi {
  updateDynamicRules(options: chrome.declarativeNetRequest.UpdateRuleOptions): Promise<void>;
  getDynamicRules(): Promise<chrome.declarativeNetRequest.Rule[]>;
}

/** Replaces the header rule to match `mode`. Throws if Chrome refuses the change. */
export async function syncRestrictedMode(api: DynamicRulesApi, mode: RestrictedMode): Promise<void> {
  await api.updateDynamicRules({ removeRuleIds: [RESTRICT_RULE_ID], addRules: restrictRules(mode) });
}

/** The header value the installed rule sends, or null when there is none. */
export async function installedRestriction(api: DynamicRulesApi): Promise<string | null> {
  const rules = await api.getDynamicRules();
  const rule = rules.find((r) => r.id === RESTRICT_RULE_ID);
  return rule?.action.requestHeaders?.find((h) => h.header === RESTRICT_HEADER)?.value ?? null;
}
