import type { JSX, ReactNode } from 'react';
import type { Settings } from '../../shared/types';

export interface PageProps {
  settings: Settings;
  update: (mutate: (current: Settings) => Settings) => Promise<boolean>;
  navigate: (route: string) => void;
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }): JSX.Element {
  return (
    <header className="page-header">
      <div>
        <h1>{title}</h1>
        {description ? <p className="muted">{description}</p> : null}
      </div>
      {actions ? <div className="page-actions">{actions}</div> : null}
    </header>
  );
}

export function Section({ title, description, children, actions }: { title: string; description?: ReactNode; children: ReactNode; actions?: ReactNode }): JSX.Element {
  return (
    <section className="card section">
      <div className="section-head">
        <div>
          <h2 className="card-title">{title}</h2>
          {description ? <p className="card-subtitle">{description}</p> : null}
        </div>
        {actions ? <div className="section-actions">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}
