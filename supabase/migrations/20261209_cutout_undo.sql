-- Keeps the cutout before the newest one, so admin can go back if a new cutout looks worse.
alter table public.products add column if not exists cutout_prev_url text;

create or replace function public.admin_undo_cutout(p_id text)
returns void language plpgsql security definer set search_path to '' as $$
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  update public.products
     set cutout_url = cutout_prev_url, cutout_prev_url = cutout_url,
         cutout_aspect = null, cutout_status = 'ready'
   where id = p_id and cutout_prev_url is not null;
end $$;
revoke all on function public.admin_undo_cutout(text) from public, anon;
grant execute on function public.admin_undo_cutout(text) to authenticated;
