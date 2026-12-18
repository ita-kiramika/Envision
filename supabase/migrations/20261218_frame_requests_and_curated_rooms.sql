-- Frame purchase requests share the consult table (kind = 'frame'); consults now carry the customer's
-- room photo and layout so Kiramika can arrange pieces live, and send back a "Curated by Kiramika" room.
alter table public.consult_requests
  add column kind text not null default 'consult' check (kind in ('consult','frame')),
  add column room_path text check (room_path is null or room_path ~ '^consults/[0-9a-f-]{36}-room\.jpg$'),
  add column room_name text check (char_length(room_name) <= 120),
  add column scene jsonb check (scene is null or (jsonb_typeof(scene) = 'object' and pg_column_size(scene) < 300000)),
  add column frames jsonb not null default '[]'::jsonb check (jsonb_typeof(frames) = 'array' and jsonb_array_length(frames) <= 20),
  add column delivery text check (delivery is null or delivery in ('delivery','pickup')),
  add column address text check (char_length(address) <= 500),
  add column estimated_total numeric(10,2) check (estimated_total is null or estimated_total between 0 and 1000000);

drop policy "customers can upload consult photos" on storage.objects;
create policy "customers can upload consult photos" on storage.objects
  for insert to anon, authenticated
  with check (bucket_id = 'consult-images' and name ~ '^consults/[0-9a-f-]{36}(-room)?\.jpg$');

create table public.curated_rooms (
  id uuid primary key default gen_random_uuid(),
  consult_id uuid not null references public.consult_requests(id) on delete cascade,
  name text not null default 'Curated by Kiramika' check (char_length(name) between 1 and 120),
  scene jsonb not null check (jsonb_typeof(scene) = 'object' and pg_column_size(scene) < 300000),
  image_path text check (image_path is null or image_path ~ '^curated/[0-9a-f-]{36}\.jpg$'),
  status text not null default 'draft' check (status in ('draft','sent')),
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index curated_rooms_one_per_consult on public.curated_rooms (consult_id);
alter table public.curated_rooms enable row level security;
create policy "admins manage curated rooms" on public.curated_rooms
  for all to authenticated using (is_admin()) with check (is_admin());

create policy "admins upload curated pictures" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'consult-images' and name ~ '^curated/[0-9a-f-]{36}\.jpg$' and is_admin());
create policy "admins replace curated pictures" on storage.objects
  for update to authenticated
  using (bucket_id = 'consult-images' and name ~ '^curated/' and is_admin())
  with check (bucket_id = 'consult-images' and name ~ '^curated/[0-9a-f-]{36}\.jpg$' and is_admin());

-- Frame request events in usage stats.
alter table public.analytics_events drop constraint analytics_events_name_check;
alter table public.analytics_events add constraint analytics_events_name_check check (name = any (array[
  'visit', 'photo_added', 'tidy_preview', 'tidy_kept', 'measured', 'piece_added', 'details_opened', 'shop_clicked',
  'picture_saved', 'consult_opened', 'consult_sent', 'room_reopened', 'sample_room', 'drawing_view', 'ar_open',
  'tidy_up', 'room_ready', 'frame_chosen', 'filter_used', 'sort_used', 'frame_request_opened', 'frame_request_sent'
]));
