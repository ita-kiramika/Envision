alter table public.products add column if not exists kind_note text, add column if not exists kind_auto_at timestamptz;
comment on column public.products.kind_note is 'Why the sync set this type on its own (kind_status = auto).';
comment on column public.products.kind_auto_at is 'When the sync first set this type on its own.';

create or replace function public.admin_set_kind(p_id text, p_kind text)
returns void language plpgsql security definer set search_path to '' as $$
declare r record;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if p_kind not in ('wall', 'object') then raise exception 'kind must be wall or object'; end if;
  select kind, cutout_status, cutout_url into r from public.products where id = p_id;
  if not found then raise exception 'no such piece'; end if;
  update public.products set kind = p_kind, kind_status = 'confirmed' where id = p_id;
  -- A new type needs a new cutout, and a piece still waiting gets its first one now.
  -- A picture Kiramika uploaded is never replaced.
  if r.cutout_status <> 'manual' and (r.kind is distinct from p_kind or r.cutout_url is null) then
    update public.products set cutout_status = 'pending' where id = p_id;
    perform private.run_cutout(p_id);
  end if;
end $$;
revoke all on function public.admin_set_kind(text, text) from public, anon;
grant execute on function public.admin_set_kind(text, text) to authenticated;

-- "auto": the sync set the type because the listing made it clear.
alter table public.products drop constraint if exists products_kind_status_check;
alter table public.products add constraint products_kind_status_check
  check (kind_status = any (array['guess', 'auto', 'confirmed']));
