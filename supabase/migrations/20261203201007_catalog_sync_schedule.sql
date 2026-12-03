create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Private settings, not reachable from the website.
create schema if not exists private;
revoke all on schema private from anon, authenticated;
create table private.app_settings (key text primary key, value text not null);
insert into private.app_settings values ('sync_secret', encode(gen_random_bytes(24), 'hex'));

-- The sync function checks its caller with this; only the server role can run it.
create function public.check_sync_secret(s text) returns boolean
language sql security definer set search_path = '' as $$
  select exists (select 1 from private.app_settings where key = 'sync_secret' and value = s)
$$;
revoke all on function public.check_sync_secret(text) from public, anon, authenticated;
grant execute on function public.check_sync_secret(text) to service_role;

-- Calls the sync function from the database (used by the schedule).
create function private.run_catalog_sync(job text default 'all', lim int default 25) returns bigint
language sql security definer set search_path = '' as $$
  select net.http_post(
    url := 'https://vqaxbuixddlqwwaubsif.supabase.co/functions/v1/sync-catalog?job=' || job || '&limit=' || lim,
    headers := jsonb_build_object('Content-Type','application/json',
      'x-sync-secret', (select value from private.app_settings where key = 'sync_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 140000)
$$;

-- Every hour at :17, sync the catalog and make up to 25 new cutouts.
select cron.schedule('envision-catalog-sync', '17 * * * *', $$select private.run_catalog_sync('all', 25)$$);
