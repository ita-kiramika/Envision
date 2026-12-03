-- Catalog now mirrors the store. Store-owned fields are overwritten on every sync;
-- planner fields (kind, sizes once confirmed, cutouts) are kept.
alter table public.products
  add column source text not null default 'manual',
  add column source_id text,
  add column image_url text,
  add column available boolean not null default true,
  add column kind text not null default 'object' check (kind in ('object','wall')),
  add column kind_status text not null default 'guess' check (kind_status in ('guess','confirmed')),
  add column dims_text text,
  add column dims_status text not null default 'missing' check (dims_status in ('labeled','guess','confirmed','missing')),
  add column cutout_status text not null default 'pending' check (cutout_status in ('pending','ready','failed','manual')),
  add column cutout_image_source text,
  add column synced_at timestamptz;
alter table public.products alter column height_in drop not null;
alter table public.products alter column cutout_url drop not null;
create unique index products_source_id_idx on public.products (source, source_id) where source_id is not null;

-- Customers only see pieces that are for sale and ready to place.
drop policy "anyone can read active products" on public.products;
create policy "anyone can read placeable products" on public.products
  for select to anon, authenticated
  using (active and available and height_in is not null and cutout_url is not null);

-- Kiramika's to-check list (dashboard only; not exposed to customers).
create view public.products_to_review with (security_invoker = true) as
  select id, name, artist, kind, kind_status, height_in, width_in, dims_text, dims_status, cutout_status, product_url
  from public.products
  where available and active and (dims_status in ('guess','missing') or kind_status = 'guess' or cutout_status in ('pending','failed'))
  order by artist, name;
revoke all on public.products_to_review from anon, authenticated;

-- Wall art photos are stored as JPEG.
update storage.buckets set allowed_mime_types = array['image/webp','image/png','image/jpeg'] where id = 'product-cutouts';
