-- MFA is required for the existing verified Studio Manager identity once a factor is enrolled.
-- Until enrollment, leave the current password login recoverable; never affect guest/client users.
create or replace function public.tt_admin_mfa_allowed()
returns boolean language sql stable security definer set search_path = ''
as $$
  select case
    when auth.uid() is null or coalesce(auth.role(),'') <> 'authenticated' then true
    when coalesce(auth.jwt()->>'aal','') = 'aal2' then true
    when lower(coalesce(auth.jwt()->>'email','')) <> 'valerkasvetlicenco@icloud.com'
         and not exists(select 1 from auth.users u where u.id=auth.uid() and lower(u.email)='valerkasvetlicenco@icloud.com') then true
    else not exists(select 1 from auth.mfa_factors f where f.user_id=auth.uid() and f.status='verified')
  end
$$;
revoke all on function public.tt_admin_mfa_allowed() from public;
grant execute on function public.tt_admin_mfa_allowed() to anon, authenticated, service_role;
create or replace function public.tt_admin_mfa_pre_request()
returns void language plpgsql stable security invoker set search_path = ''
as $$
begin
  if not public.tt_admin_mfa_allowed() then
    raise insufficient_privilege using message = 'Studio Manager: second authentication factor required';
  end if;
end
$$;
revoke all on function public.tt_admin_mfa_pre_request() from public;
grant execute on function public.tt_admin_mfa_pre_request() to anon, authenticated, service_role;
-- Do not overwrite another project pre-request hook.
do $$
begin
 if exists(select 1 from pg_roles where rolname='authenticator' and exists(
   select 1 from unnest(rolconfig) c where c like 'pgrst.db_pre_request=%' and c <> 'pgrst.db_pre_request=public.tt_admin_mfa_pre_request'))
 or exists(select 1 from pg_db_role_setting s join pg_roles r on r.oid=s.setrole where r.rolname='authenticator' and exists(select 1 from unnest(s.setconfig) c where c like 'pgrst.db_pre_request=%' and c <> 'pgrst.db_pre_request=public.tt_admin_mfa_pre_request'))
 then raise exception 'Unexpected existing request hook'; end if;
end $$;
alter role authenticator set pgrst.db_pre_request = 'public.tt_admin_mfa_pre_request';
notify pgrst, 'reload config';
-- Restrictive policies cover Realtime and Storage in addition to the Data API;
-- no permissive grants are created. Service key and guest policies are untouched.
do $$
declare x record;
begin
 for x in select schemaname,tablename from pg_tables where (schemaname='public' and rowsecurity) or (schemaname='storage' and tablename='objects')
 loop
  execute format('drop policy if exists tt_admin_mfa_required on %I.%I',x.schemaname,x.tablename);
  execute format('create policy tt_admin_mfa_required on %I.%I as restrictive for all to authenticated using ((select public.tt_admin_mfa_allowed())) with check ((select public.tt_admin_mfa_allowed()))',x.schemaname,x.tablename);
 end loop;
end $$;
