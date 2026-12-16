-- Kiramika marks each cutout Good or Needs work in admin, to see what to recut next.
alter table public.products add column if not exists cutout_review text check (cutout_review in ('good', 'bad'));
alter table public.products add column if not exists cutout_reviewed_at timestamptz;
comment on column public.products.cutout_review is 'Kiramika''s check of the cutout in admin: good or bad (needs work). Cleared when the cutout changes.';

-- A new cutout hasn't been checked yet.
create or replace function private.clear_cutout_review() returns trigger language plpgsql as $$
begin
  if new.cutout_url is distinct from old.cutout_url then
    new.cutout_review := null;
    new.cutout_reviewed_at := null;
  end if;
  return new;
end $$;
drop trigger if exists clear_cutout_review on public.products;
create trigger clear_cutout_review before update of cutout_url on public.products
  for each row execute function private.clear_cutout_review();
