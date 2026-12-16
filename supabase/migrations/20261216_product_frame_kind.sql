-- Which frame Envision offers for a wall piece, set in admin:
-- 'float' = Thames Workshop floating frame (canvas and panel pieces), 'frame' = picture frame and mat (prints).
alter table public.products add column if not exists frame_kind text check (frame_kind in ('float', 'frame'));
update public.products set frame_kind = 'float' where float_frame is true and frame_kind is null;
comment on column public.products.frame_kind is 'Frame offered in Envision: float (Thames Workshop floating frame) or frame (picture frame and mat, arranged at a consult). Null = none. Set in admin.';
