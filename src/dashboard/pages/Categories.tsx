import type { JSX } from 'react';
import {
  APPROVABLE_CATEGORIES,
  CATEGORY_GROUPS,
  RESTRICTED_CATEGORIES,
  categoriesInGroup,
  categoryLabel,
  relatedCategories,
  type ApprovableCategoryId,
  type ApprovableDefinition,
} from '../../rules/categories';
import { LIMITS } from '../../shared/constants';
import { sanitizeKeyword } from '../../shared/settings';
import type { Settings } from '../../shared/types';
import { TagInput, ToggleRow } from '../../ui/components';
import { PageHeader, Section, type PageProps } from './shared';

function setCategories(settings: Settings, ids: readonly ApprovableCategoryId[], value: boolean): Settings {
  const next = { ...settings.categories };
  for (const id of ids) next[id] = value;
  return { ...settings, categories: next };
}

function CategoryRow({
  cat,
  settings,
  update,
}: { cat: ApprovableDefinition<ApprovableCategoryId> } & Pick<PageProps, 'settings' | 'update'>): JSX.Element {
  const keywords = settings.keywords.category[cat.id];
  const related = relatedCategories(cat.id).map(categoryLabel);
  return (
    <div className="category-row">
      <ToggleRow
        label={cat.label}
        description={
          <>
            {cat.description}
            {related.length > 0 ? <span className="muted"> Overlaps with {related.join(', ')}.</span> : null}
          </>
        }
        checked={settings.categories[cat.id]}
        onChange={(next) => void update((s) => setCategories(s, [cat.id], next))}
      />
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
    </div>
  );
}

export function Categories({ settings, update }: PageProps): JSX.Element {
  const enabledCount = APPROVABLE_CATEGORIES.filter((c) => settings.categories[c.id]).length;
  return (
    <>
      <PageHeader
        title="Categories"
        description={`${enabledCount} of ${APPROVABLE_CATEGORIES.length} categories approved. A video is shown only if it clearly belongs to an approved category and passes every safety check. Overlapping categories do not hide each other: with Technology on and Programming off, a clear Technology video still shows.`}
      />
      <div className="stack">
        {CATEGORY_GROUPS.map((group) => {
          const cats = categoriesInGroup(group.id);
          const ids = cats.map((c) => c.id);
          const on = cats.filter((c) => settings.categories[c.id]).length;
          return (
            <Section
              key={group.id}
              title={group.label}
              description={`${group.description} ${on} of ${cats.length} approved.`}
              actions={
                cats.length > 1 ? (
                  <>
                    <button
                      type="button"
                      className="btn small"
                      disabled={on === cats.length}
                      onClick={() => void update((s) => setCategories(s, ids, true))}
                    >
                      Approve all
                    </button>
                    <button
                      type="button"
                      className="btn small"
                      disabled={on === 0}
                      onClick={() => void update((s) => setCategories(s, ids, false))}
                    >
                      Turn all off
                    </button>
                  </>
                ) : undefined
              }
            >
              <div className="category-list">
                {cats.map((cat) => (
                  <CategoryRow key={cat.id} cat={cat} settings={settings} update={update} />
                ))}
              </div>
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
