-- Filters and sort in the planner's list of pieces, matching the shop page.
-- categories: the shop's categories under All Products (Ceramics, Wall Art, Made to Order, NYC Pickup...), from Wix.
-- price_num: lowest price as a number, for sorting and the price range. listed_at: when the piece was listed, for Newest.
alter table public.products add column if not exists categories text[];
alter table public.products add column if not exists price_num numeric;
alter table public.products add column if not exists listed_at timestamptz;
comment on column public.products.categories is 'Shop categories under All Products (category, availability, fulfillment), from Wix by sync-catalog.';
comment on column public.products.price_num is 'Lowest price as a number, from Wix by sync-catalog. For sorting and the price filter.';
comment on column public.products.listed_at is 'When the piece was listed on the store, from Wix by sync-catalog. For sorting by newest.';

-- Planner settings Kiramika changes in admin. Anyone can read them; only admins change them.
create table if not exists public.settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.settings enable row level security;
create policy "anyone can read settings" on public.settings for select using (true);
create policy "admins insert settings" on public.settings for insert with check (public.is_admin());
create policy "admins update settings" on public.settings for update using (public.is_admin()) with check (public.is_admin());
grant select on public.settings to anon, authenticated;
grant insert, update on public.settings to authenticated;
-- Filters hidden from the planner: any of 'price', 'category', 'availability', 'fulfillment', 'artist'.
insert into public.settings (key, value) values ('hidden_filters', '[]'::jsonb) on conflict (key) do nothing;
