import { useId, useState } from 'react';
import type { Product } from '../lib/types';
import { activeCount, FILTER_GROUPS, filterOptions, NO_FILTERS, SORTS, type Filters, type SortKey } from '../lib/pieceFilters';
import { track } from '../lib/track';

interface Props {
  products: Product[];
  filters: Filters;
  onFilters: (f: Filters) => void;
  sort: SortKey;
  onSort: (s: SortKey) => void;
  /** Groups, and single choices ("category:Judaica"), Kiramika hid in admin. */
  hidden: string[];
}

type ListKey = 'frame' | 'category' | 'availability' | 'fulfillment' | 'artist';

/** A Filter menu and a Sort menu for the list of pieces, with the same choices as the shop page. */
export function PieceFilters({ products, filters, onFilters, sort, onSort, hidden }: Props) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const opts = filterOptions(products, hidden);
  const n = activeCount(filters, hidden);
  const groups = FILTER_GROUPS.filter((g) => !hidden.includes(g.key)).filter((g) =>
    g.key === 'price' ? opts.priceLow != null && opts.priceHigh != null && opts.priceLow < opts.priceHigh : opts[g.key as ListKey].length > 0,
  );

  const toggle = (g: ListKey, v: string) => {
    const on = filters[g].includes(v);
    onFilters({ ...filters, [g]: on ? filters[g].filter((x) => x !== v) : [...filters[g], v] });
    if (!on) track('filter_used', undefined, { group: g, value: v });
  };
  const setPrice = (which: 'priceMin' | 'priceMax', raw: string) => {
    const v = raw.trim() === '' ? undefined : Math.max(0, Math.round(Number(raw)));
    onFilters({ ...filters, [which]: v != null && Number.isFinite(v) ? v : undefined });
  };

  return (
    <div className="piece-tools">
      <div className="piece-tools-row">
        <label className="sort-pick">
          <span>Sort</span>
          <select
            value={sort}
            onChange={(e) => {
              onSort(e.target.value as SortKey);
              track('sort_used', undefined, { sort: e.target.value });
            }}
          >
            {SORTS.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        {groups.length > 0 && (
          <button className={`btn small filter-btn${n ? ' on' : ''}`} aria-expanded={open} aria-controls={`${id}-panel`} onClick={() => setOpen((v) => !v)}>
            <FilterMark />
            Filter{n ? ` (${n})` : ''}
            <span className="caret" aria-hidden="true">{open ? '▴' : '▾'}</span>
          </button>
        )}
      </div>
      {open && groups.length > 0 && (
        <div className="filter-panel" id={`${id}-panel`}>
          {groups.map((g) =>
            g.key === 'price' ? (
              <fieldset key="price" className="filter-group">
                <legend>Price</legend>
                <div className="price-range">
                  <label>
                    <span>Min $</span>
                    <input type="number" inputMode="numeric" min={0} placeholder={String(opts.priceLow)} value={filters.priceMin ?? ''} onChange={(e) => setPrice('priceMin', e.target.value)} />
                  </label>
                  <span aria-hidden="true">to</span>
                  <label>
                    <span>Max $</span>
                    <input type="number" inputMode="numeric" min={0} placeholder={String(opts.priceHigh)} value={filters.priceMax ?? ''} onChange={(e) => setPrice('priceMax', e.target.value)} />
                  </label>
                </div>
              </fieldset>
            ) : (
              <fieldset key={g.key} className={`filter-group${g.key === 'artist' ? ' long' : ''}`}>
                <legend>{g.label}</legend>
                <div className="filter-choices">
                  {opts[g.key as ListKey].map((o) => (
                    <label key={o.value} className="check">
                      <input type="checkbox" checked={filters[g.key as ListKey].includes(o.value)} onChange={() => toggle(g.key as ListKey, o.value)} />
                      <span>{o.value}</span>
                      <small>{o.count}</small>
                    </label>
                  ))}
                </div>
              </fieldset>
            ),
          )}
          <div className="row wrapgap">
            <button className="btn small primary" onClick={() => setOpen(false)}>
              Done
            </button>
            {n > 0 && (
              <button className="link" onClick={() => onFilters(NO_FILTERS)}>
                Clear all
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function FilterMark() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path d="M2 3.5h12M4.5 8h7M7 12.5h2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" fill="none" />
    </svg>
  );
}
