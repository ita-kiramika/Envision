-- Applied to project kiramika-envision (vqaxbuixddlqwwaubsif) on 2026-12-03.
create table public.products (
  id text primary key,
  name text not null,
  artist text not null,
  height_in numeric(6,2) not null check (height_in > 0),
  width_in numeric(6,2),
  depth_in numeric(6,2),
  price text,
  cutout_url text not null,
  product_url text not null,
  active boolean not null default true,
  sort integer not null default 0,
  created_at timestamptz not null default now()
);
alter table public.products enable row level security;
create policy "anyone can read active products" on public.products
  for select to anon, authenticated using (active);

create table public.consult_requests (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null check (char_length(name) between 1 and 120),
  email text not null check (char_length(email) <= 200 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone text check (char_length(phone) <= 40),
  preferred_times text check (char_length(preferred_times) <= 500),
  contact_method text not null default 'video' check (contact_method in ('video','phone','in-person')),
  message text check (char_length(message) <= 2000),
  edit_requests text check (char_length(edit_requests) <= 1000),
  pieces jsonb not null default '[]'::jsonb check (jsonb_typeof(pieces) = 'array' and jsonb_array_length(pieces) <= 30),
  image_path text check (image_path is null or image_path ~ '^consults/[0-9a-f-]{36}\.jpg$'),
  status text not null default 'new' check (status in ('new','contacted','scheduled','done','spam')),
  notified_at timestamptz
);
alter table public.consult_requests enable row level security;
create policy "anyone can submit a consult request" on public.consult_requests
  for insert to anon, authenticated
  with check (status = 'new' and notified_at is null);
create index consult_requests_created_at_idx on public.consult_requests (created_at desc);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('product-cutouts', 'product-cutouts', true, 5242880, array['image/webp','image/png']),
  ('consult-images', 'consult-images', false, 15728640, array['image/jpeg']);
create policy "customers can upload consult photos" on storage.objects
  for insert to anon, authenticated
  with check (bucket_id = 'consult-images' and name ~ '^consults/[0-9a-f-]{36}\.jpg$');
