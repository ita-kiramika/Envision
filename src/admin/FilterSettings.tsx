import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { catalogChoices, FILTER_GROUPS, optionKey, type FilterGroup } from '../lib/pieceFilters';

const NOTES: Record<string, string> = {
  price: 'Lowest and highest price.',
  frame: 'Envision with a Thames floating frame, Envision framed.',
  category: 'Your shop categories.',
  availability: 'Made to Order, Available Now.',
  fulfillment: 'Domestic Shipping, NYC Pickup.',
  artist: 'Every artist with a piece in the planner.',
};

type ListGroup = Exclude<FilterGroup, 'price'>;
type Choices = Record<ListGroup, { value: string; count: number }[]>;

/**
 * Filters: choose which of the shop's filters customers see in the planner's Filter menu, and
 * which choices inside each one. Both are kept in settings.hidden_filters: a group ("category")
 * or a single choice ("category:Judaica"). New choices from the shop show until they're unticked.
 */
export function FilterSettings({ db }: { db: SupabaseClient }) {
  const [hidden, setHidden] = useState<string[] | null>(null);
  const [choices, setChoices] = useState<Choices | null>(null);
  const [open, setOpen] = useState<string | null>('category');
  const [msg, setMsg] = useState('');

  useEffect(() => {
    db.from('settings').select('value').eq('key', 'hidden_filters').maybeSingle().then(({ data, error }) => {
      if (error) setMsg(error.message);
      else setHidden(Array.isArray(data?.value) ? (data!.value as string[]) : []);
    });
    db.from('products').select('categories, artist').eq('available', true).eq('active', true).then(({ data }) => {
      setChoices(catalogChoices((data ?? []) as { categories: string[] | null; artist: string | null }[]));
    });
  }, [db]);

  const save = async (next: string[]) => {
    if (!hidden) return;
    const before = hidden;
    setMsg('');
    setHidden(next);
    const { error } = await db.from('settings').upsert({ key: 'hidden_filters', value: next, updated_at: new Date().toISOString() });
    if (error) {
      setHidden(before);
      setMsg(`Couldn't save: ${error.message}`);
    } else setMsg('Saved. Customers see the change the next time they open the planner.');
  };
  const toggle = (key: string, show: boolean) => hidden && save(show ? hidden.filter((k) => k !== key) : [...hidden, key]);

  return (
    <section className="panel">
      <h2>Filters customers see</h2>
      <p className="note">
        These match the filters on your shop page. Turn a filter off to hide it from the planner's Filter menu, or open it
        to pick which choices it offers. New categories from your shop show until you untick them. Sort is always there.
      </p>
      {!hidden ? (
        <p className="note">{msg || 'Loading…'}</p>
      ) : (
        <ul className="filter-switches">
          {FILTER_GROUPS.map((g) => {
            const on = !hidden.includes(g.key);
            const list = g.key === 'price' ? null : choices?.[g.key as ListGroup] ?? null;
            const offCount = list ? list.filter((c) => hidden.includes(optionKey(g.key as ListGroup, c.value))).length : 0;
            const expanded = open === g.key && on && !!list;
            return (
              <li key={g.key}>
                <label className="switch-row">
                  <input type="checkbox" role="switch" checked={on} onChange={(e) => toggle(g.key, e.target.checked)} />
                  <span>
                    <b>{g.label}</b>
                    <small>
                      {NOTES[g.key]}
                      {offCount ? ` ${offCount} hidden.` : ''}
                    </small>
                  </span>
                  <em>{on ? 'Shown' : 'Hidden'}</em>
                </label>
                {on && list && list.length > 0 && (
                  <button className="link small choose-toggle" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : g.key)}>
                    {expanded ? 'Hide choices' : `Pick ${g.label.toLowerCase()} choices`}
                  </button>
                )}
                {expanded && (
                  <div className="filter-choices" role="group" aria-label={`${g.label} choices`}>
                    {list!.map((c) => {
                      const key = optionKey(g.key as ListGroup, c.value);
                      const shown = !hidden.includes(key);
                      return (
                        <label key={c.value} className={`choice-chip${shown ? ' on' : ''}`}>
                          <input type="checkbox" checked={shown} onChange={(e) => toggle(key, e.target.checked)} />
                          {c.value}
                          {c.count ? <small>{c.count}</small> : null}
                        </label>
                      );
                    })}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {hidden && msg && <p className="note small">{msg}</p>}
    </section>
  );
}
