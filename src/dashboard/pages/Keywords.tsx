import type { JSX } from 'react';
import { HARD_BLOCK_TERMS } from '../../rules/blocked-terms';
import { LIMITS } from '../../shared/constants';
import { sanitizeKeyword } from '../../shared/settings';
import type { KeywordRules } from '../../shared/types';
import { Notice, TagInput } from '../../ui/components';
import { PageHeader, Section, type PageProps } from './shared';

export function Keywords({ settings, update }: PageProps): JSX.Element {
  const setList = (list: 'blocked' | 'blockedPhrases' | 'allowed', next: string[]): void =>
    void update((s) => ({ ...s, keywords: { ...s.keywords, [list]: next } satisfies KeywordRules }));

  return (
    <>
      <PageHeader
        title="Keyword rules"
        description="Words are matched as whole words, ignoring case, accents and common spelling tricks (such as s3xy or s.e.x.y)."
      />
      <div className="stack">
        <Notice>
          Order of precedence: blocked channels and blocked words always win. Then the safety checks. Allowed words come last
          and can only let through a video that has already passed every safety check.
        </Notice>

        <Section
          title="Blocked words"
          description={`Any video whose title, channel or description contains one of these is hidden. ${HARD_BLOCK_TERMS.length} built-in safety terms are always active as well.`}
        >
          <TagInput
            label="Blocked words"
            values={settings.keywords.blocked}
            max={LIMITS.keywordsPerList}
            normalize={sanitizeKeyword}
            placeholder="Type a word and press Enter (commas add several)"
            onChange={(next) => setList('blocked', next)}
          />
        </Section>

        <Section title="Blocked phrases" description="Hidden when the words appear together in this order, e.g. “prank gone wrong”.">
          <TagInput
            label="Blocked phrases"
            values={settings.keywords.blockedPhrases}
            max={LIMITS.keywordsPerList}
            normalize={sanitizeKeyword}
            placeholder="Type a phrase and press Enter"
            onChange={(next) => setList('blockedPhrases', next)}
          />
        </Section>

        <Section
          title="Allowed words"
          description="A video containing one of these is shown even if no category matched, but only if it passes every safety check. Matched in title and description, not channel names."
        >
          <TagInput
            label="Allowed words"
            values={settings.keywords.allowed}
            max={LIMITS.keywordsPerList}
            normalize={sanitizeKeyword}
            placeholder="e.g. a school subject or a trusted series name"
            onChange={(next) => setList('allowed', next)}
          />
        </Section>
      </div>
    </>
  );
}
