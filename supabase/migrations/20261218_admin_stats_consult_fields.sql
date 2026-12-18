-- Admin consults list: frame requests, the customer's room photo, and whether a curated room was sent.
CREATE OR REPLACE FUNCTION public.admin_stats(since timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r jsonb;
begin
  if not public.is_admin() then raise exception 'ADMIN_ONLY'; end if;
  with e as (select * from public.analytics_events where created_at >= since)
  select jsonb_build_object(
    'visitors', (select count(distinct visitor_id) from e),
    'sessions', (select count(distinct session_id) from e),
    'daily', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'visitors', v, 'sessions', s) order by day) from (
        select to_char(date_trunc('day', created_at at time zone 'America/New_York'), 'YYYY-MM-DD') as day,
          count(distinct visitor_id) v, count(distinct session_id) s
        from e group by 1) x), '[]'),
    'funnel', jsonb_build_object(
      'visited', (select count(distinct session_id) from e where name = 'visit'),
      'photo', (select count(distinct session_id) from e where name in ('photo_added','room_reopened')),
      'measured', (select count(distinct session_id) from e where name = 'measured'),
      'placed', (select count(distinct session_id) from e where name = 'piece_added'),
      'shop', (select count(distinct session_id) from e where name = 'shop_clicked'),
      'consult', (select count(distinct session_id) from e where name = 'consult_sent')),
    'counts', coalesce((select jsonb_object_agg(name, n) from (select name, count(*) n from e group by name) c), '{}'),
    'pieces', coalesce((select jsonb_agg(jsonb_build_object('id', pid, 'name', coalesce(pname, pid), 'artist', partist,
          'placed', placed, 'details', details, 'shop', shop) order by placed desc, shop desc) from (
        select e.product_id pid, pr.name pname, pr.artist partist,
          count(*) filter (where e.name = 'piece_added') placed,
          count(*) filter (where e.name = 'details_opened') details,
          count(*) filter (where e.name = 'shop_clicked') shop
        from e left join public.products pr on pr.id = e.product_id
        where e.product_id is not null and e.name in ('piece_added','details_opened','shop_clicked')
        group by e.product_id, pr.name, pr.artist order by placed desc limit 50) x), '[]'),
    'sources', coalesce((select jsonb_agg(jsonb_build_object('source', src, 'sessions', n) order by n desc) from (
        select coalesce(nullif(props->>'source',''), 'direct') src, count(distinct session_id) n
        from e where name = 'visit' group by 1 order by 2 desc limit 20) x), '[]'),
    'devices', coalesce((select jsonb_object_agg(coalesce(device,'unknown'), n) from (
        select device, count(distinct session_id) n from e where name = 'visit' group by device) d), '{}'),
    'consults', coalesce((select jsonb_agg(c order by c->>'created_at' desc) from (
        select jsonb_build_object('id', cr.id, 'created_at', cr.created_at, 'name', cr.name, 'email', cr.email, 'phone', cr.phone,
          'contact_method', cr.contact_method, 'preferred_times', cr.preferred_times, 'message', cr.message,
          'edit_requests', cr.edit_requests, 'pieces', cr.pieces, 'image_path', cr.image_path, 'status', cr.status,
          'kind', cr.kind, 'room_path', cr.room_path, 'room_name', cr.room_name, 'frames', cr.frames,
          'delivery', cr.delivery, 'address', cr.address, 'estimated_total', cr.estimated_total,
          'curated', (select cu.status from public.curated_rooms cu where cu.consult_id = cr.id)) c
        from public.consult_requests cr where cr.created_at >= since order by cr.created_at desc limit 100) x), '[]')
  ) into r;
  return r;
end $function$;
