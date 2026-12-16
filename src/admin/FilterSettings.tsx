import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { FILTER_GROUPS } from '../lib/pieceFilters';

const NOTES: Record<string, string> = {
  price: 'Lowest and highest price.',
  frame: 'Envision with a Thames floating frame, Envision framed.',
  category: 'Functional Art, Decorative Art, Ceramics, Wall Art, Prints, Judaica, Photography.',
  availability: 'Made to Order, Available Now.',
  fulfillment: 'Domestic Shipping, NYC Pickup.',
  artist: 'Every artist with a piece in the planner.',
};

/** Filters: choose which of the shop's filters customers see in the planner's Filter menu. */
export function FilterSettings({ db }: { db: SupabaseClient }) {
  const [hidden, setHidden] = useState<string[] | null>(null);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    db.from('settings').select('value').eq('key', 'hidden_filters').maybeSingle().then(({ data, error }) => {
      if (error) setMsg(error.message);
      else setHidden(Array.isArray(data?.value) ? (data!.value as string[]) : []);
    });
  }, [db]);

  const set = async (key: string, show: boolean) => {
    if (!hidden) return;
    const next = show ? hidden.filter((k) => k !== key) : [...hidden, key];
    setMsg('');
    setHidden(next);
    const { error } = await db.from('settings').upsert({ key: 'hidden_filters', value: next, updated_at: new Date().toISOString() });
    if (error) {
      setHidden(hidden);
      setMsg(`Couldn't save: ${error.message}`);
    } else setMsg('Saved. Customers see the change the next time they open the planner.');
  };

  return (
    <section className="panel">
      <h2>Filters customers see</h2>
      <p className="note">
        These match the filters on your shop page. Turn one off to hide it from the planner's Filter menu. Sort is always there.
      </p>
      {!hidden ? (
        <p className="note">{msg || 'Loading…'}</p>
      ) : (
        <ul className="filter-switches">
          {FILTER_GROUPS.map((g) => {
            const on = !hidden.includes(g.key);
            return (
              <li key={g.key}>
                <label className="switch-row">
                  <input type="checkbox" role="switch" checked={on} onChange={(e) => set(g.key, e.target.checked)} />
                  <span>
                    <b>{g.label}</b>
                    <small>{NOTES[g.key]}</small>
                  </span>
                  <em>{on ? 'Shown' : 'Hidden'}</em>
                </label>
              </li>
            );
          })}
        </ul>
      )}
      {hidden && msg && <p className="note small">{msg}</p>}
    </section>
  );
}
