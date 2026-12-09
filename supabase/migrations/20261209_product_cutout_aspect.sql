-- Each cutout's width / height, so the planner and the size review can size pieces
-- without downloading every image first. Filled by sync-catalog (job "aspects").
alter table public.products add column if not exists cutout_aspect real;
comment on column public.products.cutout_aspect is 'Cutout image width / height, filled by sync-catalog.';
grant select (cutout_aspect) on public.products to anon, authenticated;
grant update (cutout_aspect) on public.products to authenticated;
