-- Lets Kiramika choose which store photo a cutout is made from, and mark the piece in it.
--   gallery:       every photo on the store listing (kept by the sync)
--   cutout_photo:  the photo to cut from, when it isn't the main one
--   cutout_boxes:  boxes around the piece in that photo, as fractions of its width/height,
--                  e.g. [[0.28,0.38,0.49,0.77]]. The photo tool cuts out only what's inside.
alter table public.products
  add column if not exists gallery text[],
  add column if not exists cutout_photo text,
  add column if not exists cutout_boxes jsonb;

-- Admins ask for a new cutout of one piece; the sync makes it within a minute.
create or replace function private.run_cutout(p_id text)
returns bigint language sql security definer set search_path to '' as $$
  select net.http_post(
    url := 'https://vqaxbuixddlqwwaubsif.supabase.co/functions/v1/sync-catalog?job=cutouts&limit=1',
    headers := jsonb_build_object('Content-Type','application/json',
      'x-sync-secret', (select value from private.app_settings where key = 'sync_secret')),
    body := jsonb_build_object('id', p_id),
    timeout_milliseconds := 140000)
$$;
revoke all on function private.run_cutout(text) from public, anon, authenticated;

create or replace function public.admin_remake_cutout(p_id text, p_photo text, p_boxes jsonb)
returns void language plpgsql security definer set search_path to '' as $$
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  update public.products
     set cutout_photo = nullif(p_photo, ''), cutout_boxes = p_boxes, cutout_status = 'pending'
   where id = p_id;
  perform private.run_cutout(p_id);
end $$;
revoke all on function public.admin_remake_cutout(text, text, jsonb) from public, anon;
grant execute on function public.admin_remake_cutout(text, text, jsonb) to authenticated;
