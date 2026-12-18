import type { JSX } from 'react';
import { categoryName, t } from '../../i18n';
import {
  APPROVABLE_CATEGORIES,
  CATEGORY_GROUPS,
  RESTRICTED_CATEGORIES,
  categoriesInGroup,
  relatedCategories,
  type ApprovableCategoryId,
  type ApprovableDefinition,
} from '../../rules/categories';
import { LIMITS } from '../../shared/constants';
import { sanitizeKeyword } from '../../shared/settings';
import type { Settings } from '../../shared/types';
import { TagInput, ToggleRow } from '../../ui/components';
import { formatCount } from '../../ui/format';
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
  const related = relatedCategories(cat.id).map(categoryName);
  return (
    <div className="category-row">
      <ToggleRow
        label={t(cat.label)}
        description={
          <>
            {t(cat.description)}
            {related.length > 0 ? <span className="muted"> {t('Overlaps with {list}.', { list: related.join(', ') })}</span> : null}
          </>
        }
        checked={settings.categories[cat.id]}
        onChange={(next) => void update((s) => setCategories(s, [cat.id], next))}
      />
      <details className="details">
        <summary>
          {t('Custom keywords')} {keywords.length > 0 ? <span className="muted">({formatCount(keywords.length)})</span> : null}
        </summary>
        <TagInput
          label={t('Extra words that point to {category}', { category: t(cat.label) })}
          values={keywords}
          max={LIMITS.keywordsPerList}
          normalize={sanitizeKeyword}
          placeholder={t('e.g. a channel series name or topic')}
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
        title={t('Categories')}
        description={t(
          '{on} of {all} categories approved. A video is shown only if it clearly belongs to an approved category and passes every safety check. Overlapping categories do not hide each other: with Technology on and Programming off, a clear Technology video still shows.',
          { on: enabledCount, all: APPROVABLE_CATEGORIES.length },
        )}
      />
      <div className="stack">
        {CATEGORY_GROUPS.map((group) => {
          const cats = categoriesInGroup(group.id);
          const ids = cats.map((c) => c.id);
          const on = cats.filter((c) => settings.categories[c.id]).length;
          return (
            <Section
              key={group.id}
              title={t(group.label)}
              description={`${t(group.description)} ${t('{on} of {all} approved.', { on, all: cats.length })}`}
              actions={
                cats.length > 1 ? (
                  <>
                    <button
                      type="button"
                      className="btn small"
                      disabled={on === cats.length}
                      onClick={() => void update((s) => setCategories(s, ids, true))}
                    >
                      {t('Approve all')}
                    </button>
                    <button
                      type="button"
                      className="btn small"
                      disabled={on === 0}
                      onClick={() => void update((s) => setCategories(s, ids, false))}
                    >
                      {t('Turn all off')}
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
          title={t('Never approvable')}
          description={t(
            'These are recognised so they can be hidden. They cannot be approved, and a video that mostly belongs to one of them is hidden even if it also mentions an approved topic.',
          )}
        >
          <ul className="plain-list">
            {RESTRICTED_CATEGORIES.map((cat) => (
              <li key={cat.id}>
                <strong>{t(cat.label)}</strong> <span className="muted">— {t(cat.description)}</span>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </>
  );
}
