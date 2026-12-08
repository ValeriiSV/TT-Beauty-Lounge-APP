-- A confirmation retry does not update last_submit_nonce, so it cannot enqueue a second push.
create function private.queue_admin_telegram_review_push() returns trigger
language plpgsql security definer set search_path='' as $$
declare cap uuid;
begin
  if not exists(select 1 from private.admin_review_push_devices) then return new; end if;
  delete from private.admin_review_push_events where created_at<now()-interval '10 minutes';
  insert into private.admin_review_push_events default values returning capability into cap;
  perform net.http_post(
    url:='https://azfacbrdujwadnsoasnz.supabase.co/functions/v1/admin-review-push',
    body:=pg_catalog.jsonb_build_object('action','dispatch','capability',cap),
    timeout_milliseconds:=12000);
  return new;
exception when others then
  raise warning 'Could not queue TT Beauty review push (%).', SQLSTATE;
  return new;
end;
$$;
revoke all on function private.queue_admin_telegram_review_push() from public, anon, authenticated, service_role;

create trigger telegram_review_admin_push after update of last_submit_nonce on private.telegram_review_state
  for each row when (new.last_submit_nonce is not null and new.last_submit_nonce is distinct from old.last_submit_nonce)
  execute function private.queue_admin_telegram_review_push();
