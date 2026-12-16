-- More than one available (prints, editions, made to order): Envision offers "Add another" only for these.
-- Set by sync-catalog from Wix inventory: true when any variant has more than 1 in stock or doesn't track stock.
alter table public.products add column if not exists multiple boolean;
comment on column public.products.multiple is 'More than one available (prints, editions, made to order). Envision offers "Add another" only when true. Set from Wix inventory by sync-catalog.';
