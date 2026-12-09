-- Small copies of the cutouts for the planner's list of pieces (made by sync-catalog?job=thumbs).
alter table public.products add column if not exists thumb_url text;
alter table public.products add column if not exists thumb_src text;
grant select (thumb_url) on public.products to anon, authenticated;
