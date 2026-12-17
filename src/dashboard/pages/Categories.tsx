import type { JSX } from 'react';
import { APPROVABLE_CATEGORIES, RESTRICTED_CATEGORIES } from '../../rules/categories';
import { LIMITS } from '../../shared/constants';
import { sanitizeKeyword } from '../../shared/settings';
import { Switch, TagInput } from '../../ui/components';
import { PageHeader, Section, type PageProps } from './shared';

export function Categories({ settings, update }: PageProps): JSX.Element {
  const enabledCount = APPROVABLE_CATEGORIES.filter((c) => settings.categories[c.id]).length;
  return (
    <>
      <PageHeader
        title="Categories"
        description={`${enabledCount} of ${APPROVABLE_CATEGORIES.length} categories approved. A video is shown only if it clearly belongs to an approved category and passes every safety check.`}
      />
      <div className="stack">
        {APPROVABLE_CATEGORIES.map((cat) => {
          const keywords = settings.keywords.category[cat.id];
          return (
            <Section
              key={cat.id}
              title={cat.label}
              description={cat.description}
              actions={
                <Switch
                  checked={settings.categories[cat.id]}
                  label={`Approve ${cat.label}`}
                  onChange={(next) => void update((s) => ({ ...s, categories: { ...s.categories, [cat.id]: next } }))}
                />
              }
            >
              <details className="details">
                <summary>
                  Custom keywords {keywords.length > 0 ? <span className="muted">({keywords.length})</span> : null}
                </summary>
                <TagInput
                  label={`Extra words that point to ${cat.label}`}
                  values={keywords}
                  max={LIMITS.keywordsPerList}
                  normalize={sanitizeKeyword}
                  placeholder="e.g. a channel series name or topic"
                  onChange={(next) =>
                    void update((s) => ({
                      ...s,
                      keywords: { ...s.keywords, category: { ...s.keywords.category, [cat.id]: next } },
                    }))
                  }
                />
              </details>
            </Section>
          );
        })}
        <Section
          title="Never approvable"
          description="These are recognised so they can be hidden. They cannot be approved, and a video that mostly belongs to one of them is hidden even if it also mentions an approved topic."
        >
          <ul className="plain-list">
            {RESTRICTED_CATEGORIES.map((cat) => (
              <li key={cat.id}>
                <strong>{cat.label}</strong> <span className="muted">— {cat.description}</span>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </>
  );
}
