alter table public.products add column if not exists cutout_inset real[];
comment on column public.products.cutout_inset is 'Store photo margin around the piece in the cutout, as fractions: left, top, right, bottom. The app trims it.';
grant select (cutout_inset) on public.products to anon, authenticated;
grant update (cutout_inset) on public.products to authenticated;
update public.products set cutout_inset = array[0.0957,0.1008,0.0937,0.1175] where id = 'afternoon-in-prospect-park-original-by-hannah-eve-rothbard';
update public.products set cutout_inset = array[0.0492,0.0338,0.0381,0.0462] where id = 'our-daily-bread-original-by-hannah-eve-rothbard';
update public.products set cutout_inset = array[0.0663,0.0477,0.0648,0.0633] where id = 'pretty-in-pink-original-by-hannah-eve-rothbard';
update public.products set cutout_inset = array[0.0593,0.1006,0.0677,0.0997] where id = 'teamwork-original-by-hannah-eve-rothbard';
-- Language, 2025 already comes in its own wood frame.
update public.products set float_frame = false where id = 'language-2025-by-matthew-john-apol';
