-- Customers who sign in with Google keep their saved rooms and request list on every device.
-- Each customer can only see and change their own rows and their own folder of photos.

create table public.customer_rooms (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null check (char_length(id) between 1 and 80),
  name text not null default '' check (char_length(name) <= 120),
  -- Size, measurements, placed pieces and room setup (no photo; that is in storage).
  data jsonb not null default '{}'::jsonb,
  -- The browser's own "last changed" time in milliseconds, so devices can tell which copy is newer.
  updated_ms bigint not null,
  -- Kept as a marker when a room is deleted, so other devices delete it too.
  deleted boolean not null default false,
  primary key (user_id, id)
);
alter table public.customer_rooms enable row level security;
create policy "customers read own rooms" on public.customer_rooms for select to authenticated using (user_id = auth.uid());
create policy "customers add own rooms" on public.customer_rooms for insert to authenticated with check (user_id = auth.uid());
create policy "customers change own rooms" on public.customer_rooms for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "customers delete own rooms" on public.customer_rooms for delete to authenticated using (user_id = auth.uid());

create table public.customer_request_refs (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  request_id uuid not null,
  kind text not null check (kind in ('consult', 'frame')),
  sent_ms bigint not null,
  primary key (user_id, request_id)
);
alter table public.customer_request_refs enable row level security;
create policy "customers read own request refs" on public.customer_request_refs for select to authenticated using (user_id = auth.uid());
create policy "customers add own request refs" on public.customer_request_refs for insert to authenticated with check (user_id = auth.uid());
create policy "customers change own request refs" on public.customer_request_refs for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('customer-rooms', 'customer-rooms', false, 20971520, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "customers read own room photos" on storage.objects for select to authenticated
  using (bucket_id = 'customer-rooms' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "customers add own room photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'customer-rooms' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "customers replace own room photos" on storage.objects for update to authenticated
  using (bucket_id = 'customer-rooms' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'customer-rooms' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "customers delete own room photos" on storage.objects for delete to authenticated
  using (bucket_id = 'customer-rooms' and (storage.foldername(name))[1] = auth.uid()::text);
