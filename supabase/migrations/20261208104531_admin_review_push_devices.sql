create extension if not exists pg_net with schema extensions;

create table private.admin_review_push_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text unique not null,
  p256dh text not null,
  auth_secret text not null,
  enabled_at timestamptz not null default now(),
  last_test_at timestamptz
);
create index admin_review_push_devices_user_idx on private.admin_review_push_devices(user_id);
alter table private.admin_review_push_devices enable row level security;
revoke all on private.admin_review_push_devices from public, anon, authenticated, service_role;

create table private.admin_review_push_events (
  capability uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
);
alter table private.admin_review_push_events enable row level security;
revoke all on private.admin_review_push_events from public, anon, authenticated, service_role;

-- The same authenticated administrator as in the existing Reviews policy.
create function public.admin_review_push_device(
  p_action text, p_endpoint text, p_p256dh text default null, p_auth text default null
) returns boolean language plpgsql security definer set search_path='' as $$
declare uid uuid := auth.uid();
begin
  if not exists(select 1 from auth.users u where u.id=uid and lower(u.email)='valerkasvetlicenco@icloud.com') then
    raise insufficient_privilege;
  end if;
  if p_endpoint is null or pg_catalog.length(p_endpoint)>1600 or
     p_endpoint !~ '^https://(web[.]push[.]apple[.]com|fcm[.]googleapis[.]com|web[.]push[.]services[.]mozilla[.]com|updates[.]push[.]services[.]mozilla[.]com)/[A-Za-z0-9_.~!$&()*+,;=:@%/?#-]+$'
  then raise invalid_parameter_value; end if;
  if p_action='check' then
    return exists(select 1 from private.admin_review_push_devices where user_id=uid and endpoint=p_endpoint);
  elsif p_action='disable' then
    delete from private.admin_review_push_devices where user_id=uid and endpoint=p_endpoint;
    return true;
  elsif p_action='enable' then
    if coalesce(p_p256dh,'') !~ '^B[A-Za-z0-9_-]{86}$' or coalesce(p_auth,'') !~ '^[A-Za-z0-9_-]{22}$' then
      raise invalid_parameter_value;
    end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text,6092101));
    insert into private.admin_review_push_devices(user_id,endpoint,p256dh,auth_secret)
      values(uid,p_endpoint,p_p256dh,p_auth)
    on conflict(endpoint) do update set user_id=excluded.user_id,p256dh=excluded.p256dh,
      auth_secret=excluded.auth_secret,enabled_at=now();
    delete from private.admin_review_push_devices where id in
      (select id from private.admin_review_push_devices where user_id=uid order by enabled_at desc limit all offset 12);
    return true;
  end if;
  raise invalid_parameter_value;
end;
$$;
revoke all on function public.admin_review_push_device(text,text,text,text) from public, anon, authenticated, service_role;
grant execute on function public.admin_review_push_device(text,text,text,text) to authenticated;

create function public.admin_review_push_server(
  p_action text, p_capability uuid default null, p_user uuid default null,
  p_endpoint text default null, p_id uuid default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare recipients jsonb; keys jsonb;
begin
  if p_action='prune' then
    delete from private.admin_review_push_devices where id=p_id;
    return '{}'::jsonb;
  elsif p_action='dispatch' then
    delete from private.admin_review_push_events where capability=p_capability and created_at > now()-interval '10 minutes';
    if not found then return null; end if;
    select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id',d.id,'endpoint',d.endpoint,'p256dh',d.p256dh,'auth',d.auth_secret)), '[]'::jsonb) into recipients
    from private.admin_review_push_devices d join auth.users u on u.id=d.user_id
    where lower(u.email)='valerkasvetlicenco@icloud.com';
  elsif p_action='test' then
    update private.admin_review_push_devices d set last_test_at=now()
      from auth.users u where u.id=p_user and lower(u.email)='valerkasvetlicenco@icloud.com'
        and d.user_id=u.id and d.endpoint=p_endpoint
        and (d.last_test_at is null or d.last_test_at<now()-interval '20 seconds')
      returning pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
        'id',d.id,'endpoint',d.endpoint,'p256dh',d.p256dh,'auth',d.auth_secret)) into recipients;
    if not found then return null; end if;
  else
    raise invalid_parameter_value;
  end if;
  select decrypted_secret::jsonb into keys from vault.decrypted_secrets where name='tt_admin_review_vapid';
  return pg_catalog.jsonb_build_object('recipients',recipients,'keys',keys);
end;
$$;
revoke all on function public.admin_review_push_server(text,uuid,uuid,text,uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_review_push_server(text,uuid,uuid,text,uuid) to service_role;
