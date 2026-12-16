-- Pieces that can be shown in a Thames Workshop floating frame (canvas or panel work up to 24 x 24). Set in admin.
alter table public.products add column if not exists float_frame boolean not null default false;
grant select (float_frame) on public.products to anon, authenticated;
grant update (float_frame) on public.products to authenticated;
update public.products set float_frame = true where id in (
  'afternoon-in-prospect-park-original-by-hannah-eve-rothbard',
  'our-daily-bread-original-by-hannah-eve-rothbard',
  'pretty-in-pink-original-by-hannah-eve-rothbard',
  'teamwork-original-by-hannah-eve-rothbard',
  'galapagos-i-by-harriet-finck',
  'galapagos-ii-by-harriet-finck',
  'language-2025-by-matthew-john-apol'
);
